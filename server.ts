import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import AdmZip from 'adm-zip';
import mime from 'mime-types';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type {
  BinaryArtifact,
  PlayableWebBuild,
  ProjectCategory,
  ProjectEntry,
  ProjectVersion,
  VaultCatalog,
  VideoAsset,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const CATALOG_KEY = 'catalog.json';
const ADMIN_AUTH_KEY = '_studio/admin.json';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const VERSION_RE = /^[a-z0-9][a-z0-9._-]{0,38}$/i;
const DEFAULT_TAG = 'default';

const SESSION_COOKIE_NAME = 'sv_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : (process.env.R2_SECRET_ACCESS_KEY || '').trim() || (process.env.ADMIN_PASSCODE || '').trim()
      ? crypto
          .createHmac('sha256', 'elijahs-projects-session-v1')
          .update(
            `${(process.env.R2_SECRET_ACCESS_KEY || '').trim()}:${(process.env.ADMIN_PASSCODE || '').trim()}`
          )
          .digest('hex')
      : crypto.randomBytes(32).toString('hex');

interface ClaimedAdminRecord {
  salt: string;
  hash: string;
  claimedAt: string;
}

let inMemoryClaimedAdmin: ClaimedAdminRecord | null = null;
let catalogWriteQueue: Promise<unknown> = Promise.resolve();

function enqueueCatalogWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = catalogWriteQueue.then(task, task);
  catalogWriteQueue = next.catch(() => undefined);
  return next;
}

function normalizeAccountId(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\.r2\.cloudflarestorage\.com.*$/i, '')
    .replace(/\/+$/, '');
}

function getR2Env() {
  const accountId = normalizeAccountId(process.env.R2_ACCOUNT_ID || '');
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();

  const missingKeys: string[] = [];
  if (!accountId) missingKeys.push('R2_ACCOUNT_ID');
  if (!accessKeyId) missingKeys.push('R2_ACCESS_KEY_ID');
  if (!secretAccessKey) missingKeys.push('R2_SECRET_ACCESS_KEY');
  if (!bucketName) missingKeys.push('R2_BUCKET_NAME');

  return {
    configured: missingKeys.length === 0,
    missingKeys,
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
  };
}

function createR2Client(): { client: S3Client; bucket: string } {
  const env = getR2Env();
  if (!env.configured) {
    throw new Error(`Cloudflare R2 is not configured. Missing: ${env.missingKeys.join(', ')}`);
  }
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${env.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: env.accessKeyId,
      secretAccessKey: env.secretAccessKey,
    },
  });
  return { client, bucket: env.bucketName };
}

function isNoSuchKeyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; Code?: string };
  if (e.name === 'NoSuchBucket' || e.Code === 'NoSuchBucket') return false;
  return e.name === 'NoSuchKey' || e.Code === 'NoSuchKey';
}

function formatR2Error(err: unknown, bucket: string): string {
  if (err && typeof err === 'object') {
    const e = err as { name?: string; Code?: string; message?: string };
    if (e.name === 'NoSuchBucket' || e.Code === 'NoSuchBucket') {
      return `Cloudflare R2 bucket "${bucket}" was not found. Double-check R2_BUCKET_NAME and R2_ACCOUNT_ID in Settings → Secrets.`;
    }
    if (e.name === 'InvalidAccessKeyId' || e.Code === 'InvalidAccessKeyId' || e.name === 'SignatureDoesNotMatch' || e.Code === 'SignatureDoesNotMatch') {
      return 'Cloudflare R2 credentials were rejected. Verify R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY in Settings → Secrets.';
    }
    if (e.message) return e.message;
  }
  return 'Cloudflare R2 request failed.';
}

async function streamToBuffer(body: unknown): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  const maybeStream = body as { transformToByteArray?: () => Promise<Uint8Array> };
  if (typeof maybeStream.transformToByteArray === 'function') {
    const bytes = await maybeStream.transformToByteArray();
    return Buffer.from(bytes);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function readClaimedAdmin(): Promise<ClaimedAdminRecord | null> {
  const env = getR2Env();
  if (!env.configured) {
    return inMemoryClaimedAdmin;
  }
  try {
    const { client, bucket } = createR2Client();
    const res = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: ADMIN_AUTH_KEY })
    );
    const buf = await streamToBuffer(res.Body);
    const parsed = JSON.parse(buf.toString('utf8')) as ClaimedAdminRecord;
    if (parsed && parsed.salt && parsed.hash) {
      return parsed;
    }
    return null;
  } catch (err) {
    if (isNoSuchKeyError(err)) return inMemoryClaimedAdmin;
    return inMemoryClaimedAdmin;
  }
}

async function writeClaimedAdmin(record: ClaimedAdminRecord): Promise<void> {
  inMemoryClaimedAdmin = record;
  const env = getR2Env();
  if (!env.configured) return;
  const { client, bucket } = createR2Client();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: ADMIN_AUTH_KEY,
      Body: JSON.stringify(record),
      ContentType: 'application/json',
    })
  );
}

function hashPasscode(passcode: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPasscodeConstantTime(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function verifyScryptPasscode(input: string, record: ClaimedAdminRecord): boolean {
  const candidate = crypto.scryptSync(input, record.salt, 64);
  const stored = Buffer.from(record.hash, 'hex');
  if (candidate.length !== stored.length) return false;
  return crypto.timingSafeEqual(candidate, stored);
}

function signSessionToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({ role: 'admin', exp: expiresAt, nonce: crypto.randomBytes(8).toString('hex') })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

function verifySessionToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwarded = req.header('x-forwarded-proto');
  if (!forwarded) return false;
  return forwarded.split(',')[0].trim().toLowerCase() === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function isSafeCookieMutationOrigin(req: Request): boolean {
  if (req.header('x-requested-with') === 'ElijahsProjects') {
    return true;
  }
  const host = (req.header('x-forwarded-host') || req.header('host') || '').split(',')[0].trim().toLowerCase();
  if (!host) return false;
  const origin = req.header('origin');
  const referer = req.header('referer');
  const sourceUrl = origin || referer;
  if (!sourceUrl) return false;
  try {
    return new URL(sourceUrl).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const header = req.header('authorization') || '';
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (bearerMatch && verifySessionToken(bearerMatch[1])) {
    next();
    return;
  }

  const cookies = parseCookies(req.header('cookie'));
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken && verifySessionToken(cookieToken)) {
    const method = req.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && !isSafeCookieMutationOrigin(req)) {
      res.status(403).json({ error: 'Cross-site request blocked.' });
      return;
    }
    next();
    return;
  }

  res.status(401).json({ error: 'Studio upload passcode required.' });
}

async function getAuthMode(): Promise<'env' | 'claimed' | 'unclaimed'> {
  if ((process.env.ADMIN_PASSCODE || '').trim().length > 0) return 'env';
  const claimed = await readClaimedAdmin();
  return claimed ? 'claimed' : 'unclaimed';
}

function normalizeVideoAsset(raw: unknown, fallbackDate: string): VideoAsset | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Partial<VideoAsset>;
  if (typeof v.key !== 'string' || !isValidR2ProjectKey(v.key)) return null;
  const filename = typeof v.filename === 'string' && v.filename ? v.filename : sanitizeFilename(v.key);
  return {
    id: typeof v.id === 'string' && v.id ? v.id : crypto.randomUUID(),
    title: typeof v.title === 'string' && v.title.trim() ? v.title.trim() : filename,
    key: v.key,
    filename,
    sizeBytes: typeof v.sizeBytes === 'number' ? v.sizeBytes : 0,
    contentType: typeof v.contentType === 'string' && v.contentType ? v.contentType : 'video/mp4',
    createdAt: typeof v.createdAt === 'string' && v.createdAt ? v.createdAt : fallbackDate,
  };
}

function sanitizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/[<>"'`\r\n\t]+/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 32);
}

function normalizeTagList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [DEFAULT_TAG];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = sanitizeTag(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key === DEFAULT_TAG ? DEFAULT_TAG : clean);
  }
  return out.length > 0 ? out : [DEFAULT_TAG];
}

function collectCatalogTags(projects: ProjectEntry[], savedTags?: unknown): string[] {
  const seen = new Set<string>([DEFAULT_TAG]);
  const out: string[] = [DEFAULT_TAG];
  const pushTag = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const clean = sanitizeTag(raw);
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) return;
    seen.add(lower);
    out.push(clean);
  };

  if (Array.isArray(savedTags)) {
    for (const t of savedTags) pushTag(t);
  }
  for (const proj of projects) {
    for (const t of proj.tags || []) pushTag(t);
    for (const ver of proj.versions || []) {
      for (const t of ver.tags || []) pushTag(t);
    }
  }
  return out;
}

function normalizeCatalog(parsed: VaultCatalog): VaultCatalog {
  const rawProjects = Array.isArray(parsed.projects) ? parsed.projects : [];
  const projects: ProjectEntry[] = rawProjects.map((proj) => ({
    ...proj,
    tags: normalizeTagList((proj as Partial<ProjectEntry>).tags),
    versions: Array.isArray(proj.versions)
      ? proj.versions.map((ver) => {
          const legacy = (ver as unknown as { video?: unknown }).video;
          const rawVideos = Array.isArray(ver.videos)
            ? ver.videos
            : legacy
              ? [legacy]
              : [];
          const videos = rawVideos
            .map((item) => normalizeVideoAsset(item, ver.createdAt || new Date().toISOString()))
            .filter((item): item is VideoAsset => Boolean(item));
          return {
            id: ver.id,
            version: ver.version,
            releaseNotes: ver.releaseNotes || '',
            createdAt: ver.createdAt || new Date().toISOString(),
            isFavorite: Boolean(ver.isFavorite),
            tags: normalizeTagList((ver as Partial<ProjectVersion>).tags),
            playableWeb: ver.playableWeb || null,
            videos,
            binaries: Array.isArray(ver.binaries) ? ver.binaries : [],
          };
        })
      : [],
  }));

  return {
    updatedAt: parsed.updatedAt || new Date().toISOString(),
    tags: collectCatalogTags(projects, (parsed as Partial<VaultCatalog>).tags),
    projects,
  };
}

async function readCatalogFromR2(): Promise<{ catalog: VaultCatalog; etag?: string }> {
  const { client, bucket } = createR2Client();
  try {
    const res = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: CATALOG_KEY })
    );
    const buf = await streamToBuffer(res.Body);
    const parsed = JSON.parse(buf.toString('utf8')) as VaultCatalog;
    return {
      catalog: normalizeCatalog(parsed),
      etag: res.ETag,
    };
  } catch (err) {
    if (isNoSuchKeyError(err)) {
      return { catalog: { updatedAt: new Date().toISOString(), tags: [DEFAULT_TAG], projects: [] } };
    }
    throw err;
  }
}

async function writeCatalogToR2(catalog: VaultCatalog): Promise<VaultCatalog> {
  const { client, bucket } = createR2Client();
  const nextCatalog: VaultCatalog = {
    updatedAt: new Date().toISOString(),
    tags: collectCatalogTags(catalog.projects, catalog.tags),
    projects: catalog.projects,
  };
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: CATALOG_KEY,
      Body: JSON.stringify(nextCatalog, null, 2),
      ContentType: 'application/json; charset=utf-8',
      CacheControl: 'no-cache',
    })
  );
  return nextCatalog;
}

function sanitizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 62);
}

function sanitizeVersion(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 38);
}

function sanitizeFilename(raw: string): string {
  const base = path.posix.basename(raw.replace(/\\/g, '/'));
  return base.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'artifact.bin';
}

function isValidR2ProjectKey(key: string): boolean {
  if (!key || !key.startsWith('projects/')) return false;
  if (key.includes('..') || key.includes('\\') || key.includes('\0')) return false;
  return true;
}

function resolveMimeAndEncoding(objectKey: string): {
  contentType: string;
  contentEncoding?: string;
} {
  let contentEncoding: string | undefined;
  let lookupPath = objectKey;

  if (objectKey.endsWith('.br')) {
    contentEncoding = 'br';
    lookupPath = objectKey.slice(0, -3);
  } else if (objectKey.endsWith('.gz')) {
    contentEncoding = 'gzip';
    lookupPath = objectKey.slice(0, -3);
  }

  const ext = path.posix.extname(lookupPath).toLowerCase();
  if (ext === '.wasm') return { contentType: 'application/wasm', contentEncoding };
  if (ext === '.js' || ext === '.mjs') {
    return { contentType: 'application/javascript; charset=utf-8', contentEncoding };
  }
  if (ext === '.json') return { contentType: 'application/json; charset=utf-8', contentEncoding };
  if (ext === '.glb') return { contentType: 'model/gltf-binary', contentEncoding };
  if (ext === '.gltf') return { contentType: 'model/gltf+json', contentEncoding };
  if (ext === '.data' || ext === '.unityweb') {
    return { contentType: 'application/octet-stream', contentEncoding };
  }

  const detected = mime.lookup(lookupPath);
  return {
    contentType: typeof detected === 'string' ? detected : 'application/octet-stream',
    contentEncoding,
  };
}

async function deleteR2Prefix(prefix: string): Promise<number> {
  const { client, bucket } = createR2Client();
  let deleted = 0;
  let continuationToken: string | undefined;

  do {
    const list = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      })
    );
    const objects = (list.Contents || [])
      .map((obj) => obj.Key)
      .filter((k): k is string => Boolean(k));

    if (objects.length > 0) {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: objects.map((Key) => ({ Key })) },
        })
      );
      deleted += objects.length;
    }
    continuationToken = list.IsTruncated ? list.NextContinuationToken : undefined;
  } while (continuationToken);

  return deleted;
}

const uploadZipMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 200 * 1024 * 1024, // 200 MB zip cap
  },
});

const uploadChunkMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 20 * 1024 * 1024, // 20 MB per chunk/single relay
  },
});

async function unpackZipBufferToR2(
  rawSlug: string,
  rawVersion: string,
  zipBuffer: Buffer
): Promise<PlayableWebBuild> {
  const zip = new AdmZip(zipBuffer);
  const entries = zip.getEntries();

  interface CleanEntry {
    relPath: string;
    data: Buffer;
  }

  const rawFiles: { parts: string[]; data: Buffer }[] = [];
  let totalUncompressed = 0;
  const MAX_FILES = 1500;
  const MAX_TOTAL_BYTES = 250 * 1024 * 1024;

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const rawName = entry.entryName.replace(/\\/g, '/');
    if (rawName.includes('\0')) {
      throw Object.assign(new Error('ZIP contains invalid null-byte file path.'), { statusCode: 400 });
    }
    if (rawName.startsWith('/') || rawName.startsWith('__MACOSX/')) continue;
    const normalized = path.posix.normalize(rawName);
    if (
      normalized === '.' ||
      normalized.startsWith('../') ||
      normalized.includes('/../') ||
      path.posix.isAbsolute(normalized)
    ) {
      throw Object.assign(new Error(`Unsafe path inside ZIP rejected: ${rawName}`), { statusCode: 400 });
    }

    const parts = normalized.split('/').filter(Boolean);
    if (parts.length === 0 || parts[0] === '__MACOSX' || parts[parts.length - 1] === '.DS_Store') {
      continue;
    }

    if (rawFiles.length >= MAX_FILES) {
      throw Object.assign(new Error(`ZIP exceeds ${MAX_FILES} file limit.`), { statusCode: 400 });
    }

    const data = entry.getData();
    totalUncompressed += data.length;
    if (totalUncompressed > MAX_TOTAL_BYTES) {
      throw Object.assign(new Error('ZIP uncompressed size exceeds 250 MB limit.'), { statusCode: 400 });
    }

    rawFiles.push({ parts, data });
  }

  if (rawFiles.length === 0) {
    throw Object.assign(new Error('The uploaded ZIP archive contains no playable files.'), {
      statusCode: 400,
    });
  }

  const hasRootIndex = rawFiles.some(
    (f) => f.parts.length === 1 && f.parts[0].toLowerCase() === 'index.html'
  );
  const firstSegment = rawFiles[0].parts[0];
  const allShareSingleRoot =
    !hasRootIndex &&
    rawFiles.every((f) => f.parts.length > 1 && f.parts[0] === firstSegment);

  const cleanEntries: CleanEntry[] = rawFiles.map((f) => ({
    relPath: (allShareSingleRoot ? f.parts.slice(1) : f.parts).join('/'),
    data: f.data,
  }));

  const indexCandidate =
    cleanEntries.find((e) => e.relPath.toLowerCase() === 'index.html') ||
    cleanEntries.find((e) => e.relPath.toLowerCase().endsWith('/index.html'));

  if (!indexCandidate) {
    throw Object.assign(
      new Error(
        'No index.html found in the ZIP archive. Ensure your web or Unity WebGL build includes index.html.'
      ),
      { statusCode: 400 }
    );
  }

  const webPrefix = `projects/${rawSlug}/${rawVersion}/web/`;
  await deleteR2Prefix(webPrefix);

  const { client, bucket } = createR2Client();
  const BATCH_SIZE = 10;
  for (let i = 0; i < cleanEntries.length; i += BATCH_SIZE) {
    const batch = cleanEntries.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map((item) => {
        const { contentType, contentEncoding } = resolveMimeAndEncoding(item.relPath);
        return client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: `${webPrefix}${item.relPath}`,
            Body: item.data,
            ContentType: contentType,
            ContentEncoding: contentEncoding,
          })
        );
      })
    );
  }

  return {
    entryFile: indexCandidate.relPath,
    fileCount: cleanEntries.length,
    totalBytes: totalUncompressed,
    playUrl: `/play/${rawSlug}/${rawVersion}/${indexCandidate.relPath}`,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/config/status', async (_req, res) => {
    const env = getR2Env();
    const authMode = await getAuthMode();
    res.json({
      r2Configured: env.configured,
      missingKeys: env.missingKeys,
      bucketName: env.configured ? env.bucketName : null,
      authMode,
    });
  });

  app.post('/api/config/test-r2', requireAdmin, async (_req, res) => {
    try {
      const { client, bucket } = createR2Client();
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
      res.json({ ok: true, bucket });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach Cloudflare R2 bucket.';
      res.status(400).json({ ok: false, error: message });
    }
  });

  app.post('/api/auth/claim', async (req, res) => {
    try {
      const envPass = (process.env.ADMIN_PASSCODE || '').trim();
      if (envPass.length > 0) {
        res.status(403).json({
          error: 'An admin passcode is already configured in environment secrets.',
        });
        return;
      }
      const existing = await readClaimedAdmin();
      if (existing) {
        res.status(409).json({ error: 'Studio passcode has already been claimed.' });
        return;
      }
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      if (passcode.length < 4 || passcode.length > 128) {
        res.status(400).json({ error: 'Choose a passcode between 4 and 128 characters.' });
        return;
      }
      const hashed = hashPasscode(passcode);
      await writeClaimedAdmin({
        salt: hashed.salt,
        hash: hashed.hash,
        claimedAt: new Date().toISOString(),
      });
      const session = signSessionToken();
      setSessionCookie(req, res, session.token);
      res.json({ token: session.token, expiresAt: session.expiresAt, authMode: 'claimed' });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save studio passcode.',
      });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      if (!passcode) {
        res.status(400).json({ error: 'Passcode is required.' });
        return;
      }
      const envPass = (process.env.ADMIN_PASSCODE || '').trim();
      if (envPass.length > 0) {
        if (!verifyPasscodeConstantTime(passcode, envPass)) {
          res.status(401).json({ error: 'Incorrect studio passcode.' });
          return;
        }
        const session = signSessionToken();
        setSessionCookie(req, res, session.token);
        res.json({ token: session.token, expiresAt: session.expiresAt, authMode: 'env' });
        return;
      }
      const claimed = await readClaimedAdmin();
      if (!claimed) {
        res.status(412).json({ error: 'No studio passcode configured yet.' });
        return;
      }
      if (!verifyScryptPasscode(passcode, claimed)) {
        res.status(401).json({ error: 'Incorrect studio passcode.' });
        return;
      }
      const session = signSessionToken();
      setSessionCookie(req, res, session.token);
      res.json({ token: session.token, expiresAt: session.expiresAt, authMode: 'claimed' });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Authentication check failed.',
      });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/verify', requireAdmin, (_req, res) => {
    res.json({ authenticated: true });
  });

  app.get('/api/catalog', async (_req, res) => {
    const env = getR2Env();
    if (!env.configured) {
      res.json({
        r2Configured: false,
        catalog: { updatedAt: new Date().toISOString(), projects: [] },
      });
      return;
    }
    try {
      const { catalog } = await readCatalogFromR2();
      res.json({ r2Configured: true, catalog });
    } catch (err) {
      res.status(500).json({
        error: formatR2Error(err, env.bucketName),
      });
    }
  });

  app.get('/api/media/url', async (req, res) => {
    try {
      const key = typeof req.query.key === 'string' ? req.query.key : '';
      const download = req.query.download === '1';
      const filename =
        typeof req.query.filename === 'string' ? sanitizeFilename(req.query.filename) : undefined;

      if (!isValidR2ProjectKey(key)) {
        res.status(400).json({ error: 'Invalid object key.' });
        return;
      }
      const { client, bucket } = createR2Client();
      const command = new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentDisposition: download
          ? `attachment; filename="${filename || sanitizeFilename(key)}"`
          : undefined,
      });
      const url = await getSignedUrl(client, command, { expiresIn: 3600 });
      res.json({ url });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to generate signed media URL.',
      });
    }
  });

  app.post('/api/upload/presign', requireAdmin, async (req, res) => {
    try {
      const rawSlug = typeof req.body?.slug === 'string' ? sanitizeSlug(req.body.slug) : '';
      const rawVersion =
        typeof req.body?.version === 'string' ? sanitizeVersion(req.body.version) : '';
      const kind = typeof req.body?.kind === 'string' ? req.body.kind : '';
      const rawFilename = typeof req.body?.filename === 'string' ? req.body.filename : '';
      const contentType =
        typeof req.body?.contentType === 'string' && req.body.contentType.trim()
          ? req.body.contentType.trim()
          : 'application/octet-stream';

      if (!SLUG_RE.test(rawSlug)) {
        res.status(400).json({ error: 'Valid project slug is required.' });
        return;
      }
      if (!VERSION_RE.test(rawVersion)) {
        res.status(400).json({ error: 'Valid version label (e.g. v1.0.0) is required.' });
        return;
      }
      if (!['binary', 'video', 'cover', 'web-zip-temp'].includes(kind)) {
        res.status(400).json({ error: 'Unsupported upload asset kind.' });
        return;
      }

      const safeFile = sanitizeFilename(rawFilename);
      const folder =
        kind === 'video'
          ? 'video'
          : kind === 'cover'
            ? 'cover'
            : kind === 'web-zip-temp'
              ? '_tmp'
              : 'binaries';
      const uniquePrefix = crypto.randomBytes(4).toString('hex');
      const key = `projects/${rawSlug}/${rawVersion}/${folder}/${uniquePrefix}-${safeFile}`;

      const { client, bucket } = createR2Client();
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
      });
      const uploadUrl = await getSignedUrl(client, command, { expiresIn: 900 });
      res.json({ uploadUrl, key, filename: safeFile, expiresIn: 900 });
    } catch (err) {
      const { bucketName } = getR2Env();
      res.status(500).json({
        error: formatR2Error(err, bucketName),
      });
    }
  });

  app.post(
    '/api/upload/relay-single',
    requireAdmin,
    uploadChunkMiddleware.single('file'),
    async (req, res) => {
      try {
        const rawSlug = typeof req.body?.slug === 'string' ? sanitizeSlug(req.body.slug) : '';
        const rawVersion =
          typeof req.body?.version === 'string' ? sanitizeVersion(req.body.version) : '';
        const kind = typeof req.body?.kind === 'string' ? req.body.kind : '';
        const file = req.file;

        if (!SLUG_RE.test(rawSlug)) {
          res.status(400).json({ error: 'Valid project slug is required.' });
          return;
        }
        if (!VERSION_RE.test(rawVersion)) {
          res.status(400).json({ error: 'Valid version label (e.g. v1.0.0) is required.' });
          return;
        }
        if (!['binary', 'video', 'cover', 'web-zip-temp'].includes(kind)) {
          res.status(400).json({ error: 'Unsupported upload asset kind.' });
          return;
        }
        if (!file || !file.buffer) {
          res.status(400).json({ error: 'File payload is required.' });
          return;
        }

        const safeFile = sanitizeFilename(file.originalname || 'artifact.bin');
        const folder =
          kind === 'video'
            ? 'video'
            : kind === 'cover'
              ? 'cover'
              : kind === 'web-zip-temp'
                ? '_tmp'
                : 'binaries';
        const uniquePrefix = crypto.randomBytes(4).toString('hex');
        const key = `projects/${rawSlug}/${rawVersion}/${folder}/${uniquePrefix}-${safeFile}`;

        const { client, bucket } = createR2Client();
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: file.buffer,
            ContentType: file.mimetype || 'application/octet-stream',
          })
        );
        res.json({ key, filename: safeFile });
      } catch (err) {
        const { bucketName } = getR2Env();
        res.status(500).json({ error: formatR2Error(err, bucketName) });
      }
    }
  );

  app.post('/api/upload/multipart/start', requireAdmin, async (req, res) => {
    try {
      const rawSlug = typeof req.body?.slug === 'string' ? sanitizeSlug(req.body.slug) : '';
      const rawVersion =
        typeof req.body?.version === 'string' ? sanitizeVersion(req.body.version) : '';
      const kind = typeof req.body?.kind === 'string' ? req.body.kind : '';
      const rawFilename = typeof req.body?.filename === 'string' ? req.body.filename : '';
      const contentType =
        typeof req.body?.contentType === 'string' && req.body.contentType.trim()
          ? req.body.contentType.trim()
          : 'application/octet-stream';

      if (!SLUG_RE.test(rawSlug) || !VERSION_RE.test(rawVersion)) {
        res.status(400).json({ error: 'Valid slug and version are required.' });
        return;
      }
      if (!['binary', 'video', 'cover', 'web-zip-temp'].includes(kind)) {
        res.status(400).json({ error: 'Unsupported upload asset kind.' });
        return;
      }

      const safeFile = sanitizeFilename(rawFilename);
      const folder =
        kind === 'video'
          ? 'video'
          : kind === 'cover'
            ? 'cover'
            : kind === 'web-zip-temp'
              ? '_tmp'
              : 'binaries';
      const uniquePrefix = crypto.randomBytes(4).toString('hex');
      const key = `projects/${rawSlug}/${rawVersion}/${folder}/${uniquePrefix}-${safeFile}`;

      const { client, bucket } = createR2Client();
      const created = await client.send(
        new CreateMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          ContentType: contentType,
        })
      );
      if (!created.UploadId) {
        res.status(500).json({ error: 'R2 did not return a multipart upload ID.' });
        return;
      }
      res.json({ uploadId: created.UploadId, key, filename: safeFile });
    } catch (err) {
      const { bucketName } = getR2Env();
      res.status(500).json({ error: formatR2Error(err, bucketName) });
    }
  });

  app.post(
    '/api/upload/multipart/part',
    requireAdmin,
    uploadChunkMiddleware.single('chunk'),
    async (req, res) => {
      try {
        const key = typeof req.body?.key === 'string' ? req.body.key : '';
        const uploadId = typeof req.body?.uploadId === 'string' ? req.body.uploadId : '';
        const partNumber = Number(req.body?.partNumber);
        const file = req.file;

        if (!isValidR2ProjectKey(key) || !uploadId || !Number.isInteger(partNumber) || partNumber < 1) {
          res.status(400).json({ error: 'Invalid multipart upload parameters.' });
          return;
        }
        if (!file || !file.buffer) {
          res.status(400).json({ error: 'Chunk data is required.' });
          return;
        }

        const { client, bucket } = createR2Client();
        const uploaded = await client.send(
          new UploadPartCommand({
            Bucket: bucket,
            Key: key,
            UploadId: uploadId,
            PartNumber: partNumber,
            Body: file.buffer,
          })
        );
        res.json({ ETag: uploaded.ETag, PartNumber: partNumber });
      } catch (err) {
        const { bucketName } = getR2Env();
        res.status(500).json({ error: formatR2Error(err, bucketName) });
      }
    }
  );

  app.post('/api/upload/multipart/complete', requireAdmin, async (req, res) => {
    const key = typeof req.body?.key === 'string' ? req.body.key : '';
    const uploadId = typeof req.body?.uploadId === 'string' ? req.body.uploadId : '';
    const parts = Array.isArray(req.body?.parts)
      ? (req.body.parts as { ETag?: string; PartNumber?: number }[])
          .filter((p) => typeof p.ETag === 'string' && typeof p.PartNumber === 'number')
          .sort((a, b) => (a.PartNumber || 0) - (b.PartNumber || 0))
      : [];

    if (!isValidR2ProjectKey(key) || !uploadId || parts.length === 0) {
      res.status(400).json({ error: 'Invalid multipart completion payload.' });
      return;
    }

    try {
      const { client, bucket } = createR2Client();
      await client.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          MultipartUpload: {
            Parts: parts.map((p) => ({ ETag: p.ETag, PartNumber: p.PartNumber })),
          },
        })
      );
      res.json({ ok: true, key });
    } catch (err) {
      try {
        const { client, bucket } = createR2Client();
        await client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }));
      } catch {
        // best-effort abort
      }
      const { bucketName } = getR2Env();
      res.status(500).json({ error: formatR2Error(err, bucketName) });
    }
  });

  app.post(
    '/api/upload/web-zip',
    requireAdmin,
    uploadZipMiddleware.single('file'),
    async (req, res) => {
      try {
        const rawSlug = typeof req.body?.slug === 'string' ? sanitizeSlug(req.body.slug) : '';
        const rawVersion =
          typeof req.body?.version === 'string' ? sanitizeVersion(req.body.version) : '';
        const file = req.file;

        if (!SLUG_RE.test(rawSlug)) {
          res.status(400).json({ error: 'Valid project slug is required.' });
          return;
        }
        if (!VERSION_RE.test(rawVersion)) {
          res.status(400).json({ error: 'Valid version label (e.g. v1.0.0) is required.' });
          return;
        }
        if (!file || !file.buffer) {
          res.status(400).json({ error: 'A .zip file is required.' });
          return;
        }

        const playableWeb = await unpackZipBufferToR2(rawSlug, rawVersion, file.buffer);
        res.json({ playableWeb });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode || 500;
        const { bucketName } = getR2Env();
        res.status(status).json({
          error:
            err instanceof Error
              ? err.message
              : formatR2Error(err, bucketName),
        });
      }
    }
  );

  app.post('/api/upload/web-zip-from-r2', requireAdmin, async (req, res) => {
    try {
      const rawSlug = typeof req.body?.slug === 'string' ? sanitizeSlug(req.body.slug) : '';
      const rawVersion =
        typeof req.body?.version === 'string' ? sanitizeVersion(req.body.version) : '';
      const zipKey = typeof req.body?.zipKey === 'string' ? req.body.zipKey : '';

      if (!SLUG_RE.test(rawSlug) || !VERSION_RE.test(rawVersion)) {
        res.status(400).json({ error: 'Valid slug and version are required.' });
        return;
      }
      if (!isValidR2ProjectKey(zipKey)) {
        res.status(400).json({ error: 'Invalid temporary ZIP key.' });
        return;
      }

      const { client, bucket } = createR2Client();
      const obj = await client.send(new GetObjectCommand({ Bucket: bucket, Key: zipKey }));
      const zipBuf = await streamToBuffer(obj.Body);

      const playableWeb = await unpackZipBufferToR2(rawSlug, rawVersion, zipBuf);

      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: zipKey })).catch(() => undefined);
      res.json({ playableWeb });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      const { bucketName } = getR2Env();
      res.status(status).json({
        error: err instanceof Error ? err.message : formatR2Error(err, bucketName),
      });
    }
  });

  app.post('/api/projects', requireAdmin, async (req, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const rawSlug = typeof req.body?.slug === 'string' ? req.body.slug : title;
      const slug = sanitizeSlug(rawSlug);
      const category = req.body?.category as ProjectCategory;
      const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim() : '';
      const stack = Array.isArray(req.body?.stack)
        ? req.body.stack
            .filter((s: unknown): s is string => typeof s === 'string')
            .map((s: string) => s.trim())
            .filter(Boolean)
            .slice(0, 8)
        : [];
      const projectTags = normalizeTagList(req.body?.tags);
      const coverKey =
        typeof req.body?.coverKey === 'string' && isValidR2ProjectKey(req.body.coverKey)
          ? req.body.coverKey
          : null;
      const initialVersion = req.body?.initialVersion as
        | {
            version?: string;
            releaseNotes?: string;
            tags?: string[];
            playableWeb?: PlayableWebBuild | null;
            videos?: unknown[];
            video?: unknown;
            binaries?: BinaryArtifact[];
          }
        | undefined;

      if (!title) {
        res.status(400).json({ error: 'Project bin title is required.' });
        return;
      }
      if (!SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Valid slug (lowercase letters, numbers, hyphens) is required.' });
        return;
      }
      if (!['web-xr', 'unity', 'native-app'].includes(category)) {
        res.status(400).json({ error: 'Valid project category is required.' });
        return;
      }

      const now = new Date().toISOString();
      const versions: ProjectVersion[] = [];

      if (initialVersion && typeof initialVersion.version === 'string' && initialVersion.version.trim()) {
        const verLabel = sanitizeVersion(initialVersion.version);
        if (!VERSION_RE.test(verLabel)) {
          res.status(400).json({ error: 'Invalid initial version bin format.' });
          return;
        }
        const rawVideos = Array.isArray(initialVersion.videos)
          ? initialVersion.videos
          : initialVersion.video
            ? [initialVersion.video]
            : [];
        const cleanVideos = rawVideos
          .map((item) => normalizeVideoAsset(item, now))
          .filter((item): item is VideoAsset => Boolean(item));

        versions.push({
          id: crypto.randomUUID(),
          version: verLabel,
          releaseNotes: (initialVersion.releaseNotes || '').trim(),
          createdAt: now,
          isFavorite: false,
          tags: normalizeTagList(initialVersion.tags),
          playableWeb: initialVersion.playableWeb || null,
          videos: cleanVideos,
          binaries: Array.isArray(initialVersion.binaries)
            ? initialVersion.binaries.filter((b) => b && isValidR2ProjectKey(b.key))
            : [],
        });
      }

      const newProject: ProjectEntry = {
        id: crypto.randomUUID(),
        slug,
        title,
        category,
        stack,
        summary,
        tags: projectTags,
        coverKey,
        createdAt: now,
        updatedAt: now,
        versions,
      };

      const saved = await enqueueCatalogWrite(async () => {
        const { catalog } = await readCatalogFromR2();
        if (catalog.projects.some((p) => p.slug === slug)) {
          throw Object.assign(new Error(`A project with slug "${slug}" already exists.`), {
            statusCode: 409,
          });
        }
        catalog.projects.unshift(newProject);
        return writeCatalogToR2(catalog);
      });

      res.status(201).json({ project: newProject, catalog: saved });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to create project.',
      });
    }
  });

  app.post('/api/projects/:slug/versions', requireAdmin, async (req, res) => {
    try {
      const slug = sanitizeSlug(req.params.slug || '');
      const versionLabel =
        typeof req.body?.version === 'string' ? sanitizeVersion(req.body.version) : '';
      const releaseNotes =
        typeof req.body?.releaseNotes === 'string' ? req.body.releaseNotes.trim() : '';
      const playableWeb = (req.body?.playableWeb as PlayableWebBuild | null | undefined) || null;
      const rawVideos = Array.isArray(req.body?.videos)
        ? req.body.videos
        : req.body?.video
          ? [req.body.video]
          : [];
      const now = new Date().toISOString();
      const videos = rawVideos
        .map((item: unknown) => normalizeVideoAsset(item, now))
        .filter((item: VideoAsset | null): item is VideoAsset => Boolean(item));
      const binaries = Array.isArray(req.body?.binaries)
        ? (req.body.binaries as BinaryArtifact[]).filter((b) => b && isValidR2ProjectKey(b.key))
        : [];
      const coverKey =
        typeof req.body?.coverKey === 'string' && isValidR2ProjectKey(req.body.coverKey)
          ? req.body.coverKey
          : undefined;

      if (!SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Invalid project slug.' });
        return;
      }
      if (!VERSION_RE.test(versionLabel)) {
        res.status(400).json({ error: 'Valid version label (e.g. v1.1.0) is required.' });
        return;
      }

      const versionTags = normalizeTagList(req.body?.tags);

      const newVersion: ProjectVersion = {
        id: crypto.randomUUID(),
        version: versionLabel,
        releaseNotes,
        createdAt: now,
        isFavorite: false,
        tags: versionTags,
        playableWeb,
        videos,
        binaries,
      };

      const result = await enqueueCatalogWrite(async () => {
        const { catalog } = await readCatalogFromR2();
        const project = catalog.projects.find((p) => p.slug === slug);
        if (!project) {
          throw Object.assign(new Error('Project bin not found.'), { statusCode: 404 });
        }
        if (project.versions.some((v) => v.version.toLowerCase() === versionLabel.toLowerCase())) {
          throw Object.assign(
            new Error(`Version bin "${versionLabel}" already exists inside ${project.title}.`),
            { statusCode: 409 }
          );
        }
        project.versions.unshift(newVersion);
        project.updatedAt = new Date().toISOString();
        if (coverKey) {
          project.coverKey = coverKey;
        }
        const savedCatalog = await writeCatalogToR2(catalog);
        return { project, version: newVersion, catalog: savedCatalog };
      });

      res.status(201).json(result);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to create version bin.',
      });
    }
  });

  // Add unlimited videos into an existing Version Bin
  app.post('/api/projects/:slug/versions/:versionId/videos', requireAdmin, async (req, res) => {
    try {
      const slug = sanitizeSlug(req.params.slug || '');
      const versionId = req.params.versionId || '';
      const now = new Date().toISOString();
      const incoming = Array.isArray(req.body?.videos) ? req.body.videos : [];
      const additions = incoming
        .map((item: unknown) => normalizeVideoAsset(item, now))
        .filter((item: VideoAsset | null): item is VideoAsset => Boolean(item));

      if (additions.length === 0) {
        res.status(400).json({ error: 'At least one valid video asset is required.' });
        return;
      }

      const result = await enqueueCatalogWrite(async () => {
        const { catalog } = await readCatalogFromR2();
        const project = catalog.projects.find((p) => p.slug === slug);
        if (!project) throw Object.assign(new Error('Project bin not found.'), { statusCode: 404 });
        const ver = project.versions.find((v) => v.id === versionId);
        if (!ver) throw Object.assign(new Error('Version bin not found.'), { statusCode: 404 });
        ver.videos.push(...additions);
        project.updatedAt = now;
        const savedCatalog = await writeCatalogToR2(catalog);
        return { project, version: ver, catalog: savedCatalog };
      });

      res.status(201).json(result);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to add videos to version bin.',
      });
    }
  });

  // Delete a specific video from a Version Bin
  app.delete(
    '/api/projects/:slug/versions/:versionId/videos/:videoId',
    requireAdmin,
    async (req, res) => {
      try {
        const slug = sanitizeSlug(req.params.slug || '');
        const versionId = req.params.versionId || '';
        const videoId = req.params.videoId || '';

        const result = await enqueueCatalogWrite(async () => {
          const { catalog } = await readCatalogFromR2();
          const project = catalog.projects.find((p) => p.slug === slug);
          if (!project) throw Object.assign(new Error('Project bin not found.'), { statusCode: 404 });
          const ver = project.versions.find((v) => v.id === versionId);
          if (!ver) throw Object.assign(new Error('Version bin not found.'), { statusCode: 404 });
          const target = ver.videos.find((v) => v.id === videoId);
          if (!target) throw Object.assign(new Error('Video not found.'), { statusCode: 404 });

          const { client, bucket } = createR2Client();
          await client
            .send(new DeleteObjectCommand({ Bucket: bucket, Key: target.key }))
            .catch(() => undefined);

          ver.videos = ver.videos.filter((v) => v.id !== videoId);
          project.updatedAt = new Date().toISOString();
          const savedCatalog = await writeCatalogToR2(catalog);
          return { project, version: ver, catalog: savedCatalog };
        });

        res.json(result);
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode || 500;
        res.status(status).json({
          error: err instanceof Error ? err.message : 'Failed to remove video.',
        });
      }
    }
  );

  // Attach or replace playable web ZIP build inside an existing Version Bin
  app.put('/api/projects/:slug/versions/:versionId/playable-web', requireAdmin, async (req, res) => {
    try {
      const slug = sanitizeSlug(req.params.slug || '');
      const versionId = req.params.versionId || '';
      const playableWeb = req.body?.playableWeb as PlayableWebBuild | null;

      if (!playableWeb || typeof playableWeb.playUrl !== 'string') {
        res.status(400).json({ error: 'Valid playableWeb metadata is required.' });
        return;
      }

      const result = await enqueueCatalogWrite(async () => {
        const { catalog } = await readCatalogFromR2();
        const project = catalog.projects.find((p) => p.slug === slug);
        if (!project) throw Object.assign(new Error('Project bin not found.'), { statusCode: 404 });
        const ver = project.versions.find((v) => v.id === versionId);
        if (!ver) throw Object.assign(new Error('Version bin not found.'), { statusCode: 404 });
        ver.playableWeb = playableWeb;
        project.updatedAt = new Date().toISOString();
        const savedCatalog = await writeCatalogToR2(catalog);
        return { project, version: ver, catalog: savedCatalog };
      });

      res.json(result);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to attach playable web build.',
      });
    }
  });

  // Append downloadable binaries into an existing Version Bin
  app.post('/api/projects/:slug/versions/:versionId/binaries', requireAdmin, async (req, res) => {
    try {
      const slug = sanitizeSlug(req.params.slug || '');
      const versionId = req.params.versionId || '';
      const incoming = Array.isArray(req.body?.binaries)
        ? (req.body.binaries as BinaryArtifact[]).filter((b) => b && isValidR2ProjectKey(b.key))
        : [];

      if (incoming.length === 0) {
        res.status(400).json({ error: 'At least one binary artifact is required.' });
        return;
      }

      const result = await enqueueCatalogWrite(async () => {
        const { catalog } = await readCatalogFromR2();
        const project = catalog.projects.find((p) => p.slug === slug);
        if (!project) throw Object.assign(new Error('Project bin not found.'), { statusCode: 404 });
        const ver = project.versions.find((v) => v.id === versionId);
        if (!ver) throw Object.assign(new Error('Version bin not found.'), { statusCode: 404 });
        ver.binaries.push(...incoming);
        project.updatedAt = new Date().toISOString();
        const savedCatalog = await writeCatalogToR2(catalog);
        return { project, version: ver, catalog: savedCatalog };
      });

      res.status(201).json(result);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to add binaries to version bin.',
      });
    }
  });

  // Delete a specific binary from a Version Bin
  app.delete(
    '/api/projects/:slug/versions/:versionId/binaries/:binaryId',
    requireAdmin,
    async (req, res) => {
      try {
        const slug = sanitizeSlug(req.params.slug || '');
        const versionId = req.params.versionId || '';
        const binaryId = req.params.binaryId || '';

        const result = await enqueueCatalogWrite(async () => {
          const { catalog } = await readCatalogFromR2();
          const project = catalog.projects.find((p) => p.slug === slug);
          if (!project) throw Object.assign(new Error('Project bin not found.'), { statusCode: 404 });
          const ver = project.versions.find((v) => v.id === versionId);
          if (!ver) throw Object.assign(new Error('Version bin not found.'), { statusCode: 404 });
          const target = ver.binaries.find((b) => b.id === binaryId);
          if (!target) throw Object.assign(new Error('Binary not found.'), { statusCode: 404 });

          const { client, bucket } = createR2Client();
          await client
            .send(new DeleteObjectCommand({ Bucket: bucket, Key: target.key }))
            .catch(() => undefined);

          ver.binaries = ver.binaries.filter((b) => b.id !== binaryId);
          project.updatedAt = new Date().toISOString();
          const savedCatalog = await writeCatalogToR2(catalog);
          return { project, version: ver, catalog: savedCatalog };
        });

        res.json(result);
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode || 500;
        res.status(status).json({
          error: err instanceof Error ? err.message : 'Failed to remove binary.',
        });
      }
    }
  );

  // Update project bin metadata (tags)
  app.patch('/api/projects/:slug', requireAdmin, async (req, res) => {
    try {
      const slug = sanitizeSlug(req.params.slug || '');
      const hasTags = Array.isArray(req.body?.tags);
      if (!hasTags) {
        res.status(400).json({ error: 'Provide tags array to update.' });
        return;
      }

      const nextTags = normalizeTagList(req.body.tags);
      const result = await enqueueCatalogWrite(async () => {
        const { catalog } = await readCatalogFromR2();
        const project = catalog.projects.find((p) => p.slug === slug);
        if (!project) {
          throw Object.assign(new Error('Project bin not found.'), { statusCode: 404 });
        }
        project.tags = nextTags;
        project.updatedAt = new Date().toISOString();
        const savedCatalog = await writeCatalogToR2(catalog);
        return { project, catalog: savedCatalog };
      });

      res.json(result);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to update project tags.',
      });
    }
  });

  // Update metadata (favorite star / release notes / tags) on a Version Bin
  app.patch('/api/projects/:slug/versions/:versionId', requireAdmin, async (req, res) => {
    try {
      const slug = sanitizeSlug(req.params.slug || '');
      const versionId = req.params.versionId || '';
      const hasIsFavorite = typeof req.body?.isFavorite === 'boolean';
      const hasReleaseNotes = typeof req.body?.releaseNotes === 'string';
      const hasTags = Array.isArray(req.body?.tags);

      if (!hasIsFavorite && !hasReleaseNotes && !hasTags) {
        res.status(400).json({ error: 'Provide isFavorite, releaseNotes, or tags to update.' });
        return;
      }

      const result = await enqueueCatalogWrite(async () => {
        const { catalog } = await readCatalogFromR2();
        const project = catalog.projects.find((p) => p.slug === slug);
        if (!project) throw Object.assign(new Error('Project bin not found.'), { statusCode: 404 });
        const ver = project.versions.find((v) => v.id === versionId);
        if (!ver) throw Object.assign(new Error('Version bin not found.'), { statusCode: 404 });

        if (hasIsFavorite) {
          ver.isFavorite = Boolean(req.body.isFavorite);
        }
        if (hasReleaseNotes) {
          ver.releaseNotes = req.body.releaseNotes.trim();
        }
        if (hasTags) {
          ver.tags = normalizeTagList(req.body.tags);
        }
        project.updatedAt = new Date().toISOString();
        const savedCatalog = await writeCatalogToR2(catalog);
        return { project, version: ver, catalog: savedCatalog };
      });

      res.json(result);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to update version bin.',
      });
    }
  });

  // Create a custom tag in catalog tag library
  app.post('/api/tags', requireAdmin, async (req, res) => {
    try {
      const rawTag = typeof req.body?.tag === 'string' ? req.body.tag : '';
      const clean = sanitizeTag(rawTag);
      if (!clean) {
        res.status(400).json({ error: 'Please enter a tag name.' });
        return;
      }
      const lower = clean.toLowerCase();
      const canonical = lower === DEFAULT_TAG ? DEFAULT_TAG : clean;

      const savedCatalog = await enqueueCatalogWrite(async () => {
        const { catalog } = await readCatalogFromR2();
        const existing = catalog.tags || [DEFAULT_TAG];
        if (!existing.some((t) => t.toLowerCase() === lower)) {
          catalog.tags = [...existing, canonical];
        }
        return writeCatalogToR2(catalog);
      });

      res.status(201).json({ tag: canonical, catalog: savedCatalog });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to create tag.',
      });
    }
  });

  // Delete a custom tag from the catalog and fall affected bins back to default
  app.delete('/api/tags/:tag', requireAdmin, async (req, res) => {
    try {
      const target = sanitizeTag(decodeURIComponent(req.params.tag || ''));
      const lower = target.toLowerCase();
      if (!target || lower === DEFAULT_TAG) {
        res.status(400).json({ error: 'The default tag cannot be deleted.' });
        return;
      }

      const savedCatalog = await enqueueCatalogWrite(async () => {
        const { catalog } = await readCatalogFromR2();
        catalog.tags = (catalog.tags || [DEFAULT_TAG]).filter((t) => t.toLowerCase() !== lower);
        for (const proj of catalog.projects) {
          proj.tags = normalizeTagList((proj.tags || []).filter((t) => t.toLowerCase() !== lower));
          for (const ver of proj.versions) {
            ver.tags = normalizeTagList((ver.tags || []).filter((t) => t.toLowerCase() !== lower));
          }
        }
        return writeCatalogToR2(catalog);
      });

      res.json({ catalog: savedCatalog });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to delete tag.',
      });
    }
  });

  app.delete('/api/projects/:slug/versions/:versionId', requireAdmin, async (req, res) => {
    try {
      const slug = sanitizeSlug(req.params.slug || '');
      const versionId = req.params.versionId || '';

      const result = await enqueueCatalogWrite(async () => {
        const { catalog } = await readCatalogFromR2();
        const project = catalog.projects.find((p) => p.slug === slug);
        if (!project) {
          throw Object.assign(new Error('Project not found.'), { statusCode: 404 });
        }
        const target = project.versions.find((v) => v.id === versionId);
        if (!target) {
          throw Object.assign(new Error('Version not found.'), { statusCode: 404 });
        }

        await deleteR2Prefix(`projects/${slug}/${target.version}/`);
        project.versions = project.versions.filter((v) => v.id !== versionId);
        project.updatedAt = new Date().toISOString();
        const savedCatalog = await writeCatalogToR2(catalog);
        return { project, catalog: savedCatalog };
      });

      res.json(result);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to delete version.',
      });
    }
  });

  app.delete('/api/projects/:slug', requireAdmin, async (req, res) => {
    try {
      const slug = sanitizeSlug(req.params.slug || '');
      const savedCatalog = await enqueueCatalogWrite(async () => {
        const { catalog } = await readCatalogFromR2();
        const exists = catalog.projects.some((p) => p.slug === slug);
        if (!exists) {
          throw Object.assign(new Error('Project not found.'), { statusCode: 404 });
        }
        await deleteR2Prefix(`projects/${slug}/`);
        catalog.projects = catalog.projects.filter((p) => p.slug !== slug);
        return writeCatalogToR2(catalog);
      });
      res.json({ catalog: savedCatalog });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Failed to delete project.',
      });
    }
  });

  // Origin-isolated playable web/WebXR/Unity WebGL asset proxy
  const handlePlayAsset = async (req: Request, res: Response) => {
    try {
      const slug = sanitizeSlug(req.params.slug || '');
      const version = (req.params.version || '').trim();
      const rawPath = req.params[0] || 'index.html';

      if (!SLUG_RE.test(slug) || !VERSION_RE.test(version)) {
        res.status(400).send('Invalid playable build coordinates.');
        return;
      }

      const normalizedRel = path.posix.normalize(rawPath.replace(/\\/g, '/')).replace(/^\/+/, '');
      if (
        !normalizedRel ||
        normalizedRel === '.' ||
        normalizedRel.startsWith('../') ||
        normalizedRel.includes('/../') ||
        normalizedRel.includes('\0')
      ) {
        res.status(400).send('Invalid build asset path.');
        return;
      }

      const { client, bucket } = createR2Client();
      const prefix = `projects/${slug}/${version}/web/`;
      let key = `${prefix}${normalizedRel}`;

      const fetchObject = async (objectKey: string) => {
        return client.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey }));
      };

      let objectRes;
      try {
        objectRes = await fetchObject(key);
      } catch (err) {
        if (isNoSuchKeyError(err) && !path.posix.extname(normalizedRel)) {
          key = `${prefix}index.html`;
          objectRes = await fetchObject(key);
        } else {
          throw err;
        }
      }

      const { contentType, contentEncoding } = resolveMimeAndEncoding(key);
      const buf = await streamToBuffer(objectRes.Body);

      res.setHeader('Content-Type', contentType);
      if (contentEncoding) {
        res.setHeader('Content-Encoding', contentEncoding);
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(buf);
    } catch (err) {
      if (isNoSuchKeyError(err)) {
        res.status(404).send('Build asset not found in Cloudflare R2.');
        return;
      }
      res.status(500).send('Unable to load playable build asset.');
    }
  };

  app.get('/play/:slug/:version', (req, res) => {
    res.redirect(`/play/${encodeURIComponent(req.params.slug)}/${encodeURIComponent(req.params.version)}/index.html`);
  });
  app.get('/play/:slug/:version/*', handlePlayAsset);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Studio Vault listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Studio Vault server:', err);
  process.exit(1);
});
