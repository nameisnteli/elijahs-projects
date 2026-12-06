import type {
  BinaryArtifact,
  PlayableWebBuild,
  ProjectCategory,
  ProjectEntry,
  ProjectVersion,
  SystemConfigStatus,
  VaultCatalog,
  VideoAsset,
} from '../types';

export const COVER_BY_CATEGORY: Record<ProjectCategory, string> = {
  'web-xr': '/src/assets/images/cover_webxr_spatial_1796526822333.jpg',
  unity: '/src/assets/images/cover_unity_world_1796526823562.jpg',
  'native-app': '/src/assets/images/cover_native_build_1796526823512.jpg',
};

export const HERO_BACKDROP_IMAGE = '/src/assets/images/hero_vault_backdrop_1796526823809.jpg';

export function categoryLabel(category: ProjectCategory): string {
  switch (category) {
    case 'web-xr':
      return 'Web & WebXR';
    case 'unity':
      return 'Unity';
    case 'native-app':
      return 'Desktop & Mobile';
  }
}

export function platformLabel(platform: BinaryArtifact['platform']): string {
  switch (platform) {
    case 'android-apk':
      return 'Android APK';
    case 'windows-exe':
      return 'Windows EXE';
    case 'macos-dmg':
      return 'macOS DMG';
    case 'linux':
      return 'Linux Build';
    case 'source-zip':
      return 'Source Archive';
    default:
      return 'Release Binary';
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recent';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function authHeaders(token?: string | null, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ElijahsProjects',
    ...extra,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(text || `Request failed with status ${res.status}`);
  }
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed with status ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export async function fetchConfigStatus(): Promise<SystemConfigStatus> {
  const res = await fetch('/api/config/status', { credentials: 'include' });
  return parseJson<SystemConfigStatus>(res);
}

export async function verifySession(): Promise<boolean> {
  try {
    const res = await fetch('/api/auth/verify', {
      credentials: 'include',
      headers: { 'X-Requested-With': 'ElijahsProjects' },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { authenticated?: boolean };
    return Boolean(data.authenticated);
  } catch {
    return false;
  }
}

export async function logoutSession(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-Requested-With': 'ElijahsProjects' },
  });
}

export async function testR2Connection(token?: string | null): Promise<{ ok: boolean; bucket: string }> {
  const res = await fetch('/api/config/test-r2', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(token),
  });
  return parseJson<{ ok: boolean; bucket: string }>(res);
}

export async function claimPasscode(passcode: string): Promise<{ token: string; authMode: 'claimed' }> {
  const res = await fetch('/api/auth/claim', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ElijahsProjects' },
    body: JSON.stringify({ passcode }),
  });
  return parseJson<{ token: string; authMode: 'claimed' }>(res);
}

export async function loginPasscode(passcode: string): Promise<{ token: string; authMode: 'env' | 'claimed' }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ElijahsProjects' },
    body: JSON.stringify({ passcode }),
  });
  return parseJson<{ token: string; authMode: 'env' | 'claimed' }>(res);
}

export async function fetchCatalog(): Promise<{ r2Configured: boolean; catalog: VaultCatalog }> {
  const res = await fetch('/api/catalog', { credentials: 'include' });
  return parseJson<{ r2Configured: boolean; catalog: VaultCatalog }>(res);
}

export async function fetchSignedMediaUrl(
  key: string,
  options?: { download?: boolean; filename?: string }
): Promise<string> {
  const params = new URLSearchParams({ key });
  if (options?.download) params.set('download', '1');
  if (options?.filename) params.set('filename', options.filename);
  const res = await fetch(`/api/media/url?${params.toString()}`, { credentials: 'include' });
  const data = await parseJson<{ url: string }>(res);
  return data.url;
}

export type UploadAssetKind = 'binary' | 'video' | 'cover' | 'web-zip-temp';

export async function requestPresignedPut(
  token: string | null | undefined,
  payload: {
    slug: string;
    version: string;
    kind: UploadAssetKind;
    filename: string;
    contentType: string;
  }
): Promise<{ uploadUrl: string; key: string; filename: string }> {
  const res = await fetch('/api/upload/presign', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJson<{ uploadUrl: string; key: string; filename: string }>(res);
}

export function uploadFileDirectToR2(
  uploadUrl: string,
  file: File,
  onProgress: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(new Error(`Direct R2 upload failed (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Direct browser-to-R2 PUT blocked (CORS).'));
    };

    xhr.send(file);
  });
}

function uploadRelaySingle(
  token: string | null | undefined,
  slug: string,
  version: string,
  kind: UploadAssetKind,
  file: File,
  onProgress: (percent: number) => void
): Promise<{ key: string; filename: string }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('slug', slug);
    form.append('version', version);
    form.append('kind', kind);
    form.append('file', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload/relay-single');
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'ElijahsProjects');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.min(95, Math.round((evt.loaded / evt.total) * 95)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          key?: string;
          filename?: string;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.key && parsed.filename) {
          onProgress(100);
          resolve({ key: parsed.key, filename: parsed.filename });
        } else {
          reject(new Error(parsed.error || `Server relay upload failed (HTTP ${xhr.status}).`));
        }
      } catch {
        reject(new Error(`Server relay upload failed (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during server relay upload.'));
    xhr.send(form);
  });
}

async function uploadRelayMultipart(
  token: string | null | undefined,
  slug: string,
  version: string,
  kind: UploadAssetKind,
  file: File,
  onProgress: (percent: number) => void
): Promise<{ key: string; filename: string }> {
  const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MiB minimum S3/R2 part size
  const startRes = await fetch('/api/upload/multipart/start', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      slug,
      version,
      kind,
      filename: file.name,
      contentType: file.type || 'application/octet-stream',
    }),
  });
  const { uploadId, key, filename } = await parseJson<{
    uploadId: string;
    key: string;
    filename: string;
  }>(startRes);

  const totalParts = Math.ceil(file.size / CHUNK_SIZE);
  const completedParts: { ETag: string; PartNumber: number }[] = [];

  for (let i = 0; i < totalParts; i += 1) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(file.size, start + CHUNK_SIZE);
    const chunkBlob = file.slice(start, end);
    const partNumber = i + 1;

    const form = new FormData();
    form.append('key', key);
    form.append('uploadId', uploadId);
    form.append('partNumber', String(partNumber));
    form.append('chunk', chunkBlob, file.name);

    const partRes = await fetch('/api/upload/multipart/part', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(token),
      body: form,
    });
    const partData = await parseJson<{ ETag: string; PartNumber: number }>(partRes);
    completedParts.push(partData);
    onProgress(Math.min(98, Math.round((end / file.size) * 98)));
  }

  const completeRes = await fetch('/api/upload/multipart/complete', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ key, uploadId, parts: completedParts }),
  });
  await parseJson<{ ok: boolean; key: string }>(completeRes);
  onProgress(100);
  return { key, filename };
}

export async function uploadAssetSmart(
  token: string | null | undefined,
  payload: {
    slug: string;
    version: string;
    kind: UploadAssetKind;
    file: File;
  },
  onProgress: (percent: number) => void
): Promise<{ key: string; filename: string }> {
  const presign = await requestPresignedPut(token, {
    slug: payload.slug,
    version: payload.version,
    kind: payload.kind,
    filename: payload.file.name,
    contentType: payload.file.type || 'application/octet-stream',
  });

  try {
    await uploadFileDirectToR2(presign.uploadUrl, payload.file, onProgress);
    return { key: presign.key, filename: presign.filename };
  } catch {
    onProgress(0);
    if (payload.file.size <= 5 * 1024 * 1024) {
      return uploadRelaySingle(
        token,
        payload.slug,
        payload.version,
        payload.kind,
        payload.file,
        onProgress
      );
    }
    return uploadRelayMultipart(
      token,
      payload.slug,
      payload.version,
      payload.kind,
      payload.file,
      onProgress
    );
  }
}

export async function uploadPlayableZip(
  token: string | null | undefined,
  slug: string,
  version: string,
  file: File,
  onProgress: (percent: number) => void
): Promise<PlayableWebBuild> {
  if (file.size <= 20 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
      const form = new FormData();
      form.append('slug', slug);
      form.append('version', version);
      form.append('file', file);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload/web-zip');
      xhr.withCredentials = true;
      xhr.setRequestHeader('X-Requested-With', 'ElijahsProjects');
      if (token) {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          onProgress(Math.min(90, Math.round((evt.loaded / evt.total) * 90)));
        }
      };

      xhr.onload = () => {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}') as {
            playableWeb?: PlayableWebBuild;
            error?: string;
          };
          if (xhr.status >= 200 && xhr.status < 300 && parsed.playableWeb) {
            onProgress(100);
            resolve(parsed.playableWeb);
          } else {
            reject(new Error(parsed.error || `ZIP upload failed (HTTP ${xhr.status}).`));
          }
        } catch {
          reject(new Error(`ZIP upload failed (HTTP ${xhr.status}).`));
        }
      };

      xhr.onerror = () => reject(new Error('Network error while uploading playable ZIP build.'));
      xhr.send(form);
    });
  }

  // Large ZIP (> 20 MB): stage to R2 via smart direct/chunked upload, then unpack server-side
  const staged = await uploadAssetSmart(
    token,
    { slug, version, kind: 'web-zip-temp', file },
    (pct) => onProgress(Math.round(pct * 0.85))
  );
  const res = await fetch('/api/upload/web-zip-from-r2', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ slug, version, zipKey: staged.key }),
  });
  const data = await parseJson<{ playableWeb: PlayableWebBuild }>(res);
  onProgress(100);
  return data.playableWeb;
}

export function normalizeTagsClient(tags?: string[]): string[] {
  if (!Array.isArray(tags) || tags.length === 0) return ['default'];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(lower === 'default' ? 'default' : clean);
  }
  return out.length > 0 ? out : ['default'];
}

export function isHiddenByTags(itemTags: string[] | undefined, hiddenTags: string[]): boolean {
  if (!hiddenTags || hiddenTags.length === 0) return false;
  const hiddenSet = new Set(hiddenTags.map((t) => t.toLowerCase()));
  const effective = normalizeTagsClient(itemTags);
  return effective.some((t) => hiddenSet.has(t.toLowerCase()));
}

export async function createProject(
  token: string | null | undefined,
  payload: {
    title: string;
    slug: string;
    category: ProjectCategory;
    stack: string[];
    summary: string;
    tags?: string[];
    coverKey: string | null;
    initialVersion?: {
      version: string;
      releaseNotes: string;
      tags?: string[];
      playableWeb: PlayableWebBuild | null;
      videos: VideoAsset[];
      binaries: BinaryArtifact[];
    };
  }
): Promise<{ project: ProjectEntry; catalog: VaultCatalog }> {
  const res = await fetch('/api/projects', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJson<{ project: ProjectEntry; catalog: VaultCatalog }>(res);
}

export async function addProjectVersion(
  token: string | null | undefined,
  slug: string,
  payload: {
    version: string;
    releaseNotes: string;
    tags?: string[];
    playableWeb: PlayableWebBuild | null;
    videos: VideoAsset[];
    binaries: BinaryArtifact[];
    coverKey?: string | null;
  }
): Promise<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(slug)}/versions`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJson<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }>(res);
}

export async function updateProjectTags(
  token: string | null | undefined,
  slug: string,
  tags: string[]
): Promise<{ project: ProjectEntry; catalog: VaultCatalog }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ tags }),
  });
  return parseJson<{ project: ProjectEntry; catalog: VaultCatalog }>(res);
}

export async function updateVersionMeta(
  token: string | null | undefined,
  slug: string,
  versionId: string,
  patch: { isFavorite?: boolean; releaseNotes?: string; tags?: string[] }
): Promise<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(slug)}/versions/${encodeURIComponent(versionId)}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: authHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(patch),
    }
  );
  return parseJson<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }>(res);
}

export async function createGlobalTag(
  token: string | null | undefined,
  tag: string
): Promise<{ tag: string; catalog: VaultCatalog }> {
  const res = await fetch('/api/tags', {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ tag }),
  });
  return parseJson<{ tag: string; catalog: VaultCatalog }>(res);
}

export async function deleteGlobalTag(
  token: string | null | undefined,
  tag: string
): Promise<{ catalog: VaultCatalog }> {
  const res = await fetch(`/api/tags/${encodeURIComponent(tag)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(token),
  });
  return parseJson<{ catalog: VaultCatalog }>(res);
}

export async function addVideosToVersion(
  token: string | null | undefined,
  slug: string,
  versionId: string,
  videos: VideoAsset[]
): Promise<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(slug)}/versions/${encodeURIComponent(versionId)}/videos`,
    {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ videos }),
    }
  );
  return parseJson<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }>(res);
}

export async function deleteVideoFromVersion(
  token: string | null | undefined,
  slug: string,
  versionId: string,
  videoId: string
): Promise<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(slug)}/versions/${encodeURIComponent(versionId)}/videos/${encodeURIComponent(videoId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
      headers: authHeaders(token),
    }
  );
  return parseJson<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }>(res);
}

export async function attachPlayableWebToVersion(
  token: string | null | undefined,
  slug: string,
  versionId: string,
  playableWeb: PlayableWebBuild
): Promise<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(slug)}/versions/${encodeURIComponent(versionId)}/playable-web`,
    {
      method: 'PUT',
      credentials: 'include',
      headers: authHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ playableWeb }),
    }
  );
  return parseJson<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }>(res);
}

export async function addBinariesToVersion(
  token: string | null | undefined,
  slug: string,
  versionId: string,
  binaries: BinaryArtifact[]
): Promise<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(slug)}/versions/${encodeURIComponent(versionId)}/binaries`,
    {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ binaries }),
    }
  );
  return parseJson<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }>(res);
}

export async function deleteBinaryFromVersion(
  token: string | null | undefined,
  slug: string,
  versionId: string,
  binaryId: string
): Promise<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(slug)}/versions/${encodeURIComponent(versionId)}/binaries/${encodeURIComponent(binaryId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
      headers: authHeaders(token),
    }
  );
  return parseJson<{ project: ProjectEntry; version: ProjectVersion; catalog: VaultCatalog }>(res);
}

export async function deleteProjectVersion(
  token: string | null | undefined,
  slug: string,
  versionId: string
): Promise<{ project: ProjectEntry; catalog: VaultCatalog }> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(slug)}/versions/${encodeURIComponent(versionId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
      headers: authHeaders(token),
    }
  );
  return parseJson<{ project: ProjectEntry; catalog: VaultCatalog }>(res);
}

export async function deleteProject(
  token: string | null | undefined,
  slug: string
): Promise<{ catalog: VaultCatalog }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(token),
  });
  return parseJson<{ catalog: VaultCatalog }>(res);
}
