import { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { testR2Connection } from '../lib/api';
import type { SystemConfigStatus } from '../types';

interface R2SetupModalProps {
  status: SystemConfigStatus | null;
  isAuthenticated: boolean;
  adminToken: string | null;
  onClose: () => void;
  onRequireUnlock: () => void;
}

export function R2SetupModal({
  status,
  isAuthenticated,
  adminToken,
  onClose,
  onRequireUnlock,
}: R2SetupModalProps) {
  const [copiedCors, setCopiedCors] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-app-url';
  const corsJson = JSON.stringify(
    [
      {
        AllowedOrigins: [origin],
        AllowedMethods: ['GET', 'PUT', 'HEAD'],
        AllowedHeaders: ['Content-Type', 'x-amz-*'],
        ExposeHeaders: ['ETag'],
        MaxAgeSeconds: 3600,
      },
    ],
    null,
    2
  );

  const handleCopyCors = () => {
    navigator.clipboard.writeText(corsJson).then(() => {
      setCopiedCors(true);
      setTimeout(() => setCopiedCors(false), 2000);
    });
  };

  const handleTest = async () => {
    if (!isAuthenticated) {
      onRequireUnlock();
      return;
    }
    try {
      setTesting(true);
      setTestResult(null);
      const res = await testR2Connection(adminToken);
      setTestResult({
        ok: true,
        message: `Connected cleanly to R2 bucket "${res.bucket}".`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection check failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Cloudflare R2 Setup Guide"
    >
      <div className="my-auto w-full max-w-2xl rounded-2xl border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--tv-border)] px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--tv-surface-text)]">
              Cloudflare R2 Connection Guide
            </h2>
            <p className="text-xs text-[var(--tv-surface-muted)]">
              No Cloudflare Worker needed — the built-in server signs URLs directly.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup guide"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-elevated)] text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 text-sm text-[var(--tv-surface-text)] max-h-[82vh] overflow-y-auto">
          <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-inset)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-[var(--tv-surface-muted)]">Current Server Status</p>
              <p className="mt-0.5 text-sm font-semibold text-[var(--tv-surface-text)]">
                {status?.r2Configured
                  ? `Configured for bucket "${status.bucketName}"`
                  : `Missing secrets: ${status?.missingKeys.join(', ') || 'Checking...'}`}
              </p>
            </div>
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || !status?.r2Configured}
              className="px-3.5 py-2 rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-elevated)] text-xs font-semibold text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {testing ? 'Checking...' : isAuthenticated ? 'Test R2 Bucket' : 'Unlock to Test'}
            </button>
          </div>

          {testResult && (
            <div
              className={`rounded-lg border px-4 py-3 text-xs ${
                testResult.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                  : 'border-red-500/30 bg-red-500/10 text-red-400'
              }`}
            >
              {testResult.message}
            </div>
          )}

          <div className="space-y-3">
            <h3 className="font-display text-base font-semibold text-[var(--tv-surface-text)]">
              01. Create an R2 API Token in Cloudflare
            </h3>
            <p className="text-xs leading-relaxed text-[var(--tv-surface-muted)]">
              In your Cloudflare Dashboard, open <strong className="text-[var(--tv-surface-text)]">R2 Object Storage</strong>,
              create a bucket (for example <code className="font-mono text-[var(--tv-surface-text)]">elijahs-projects</code>),
              and go to <strong className="text-[var(--tv-surface-text)]">Manage R2 API Tokens → Create API Token</strong>.
              Choose <strong className="text-[var(--tv-surface-text)]">Object Read &amp; Write</strong> scoped to that bucket.
            </p>
          </div>

          <div className="space-y-3">
            <h3 className="font-display text-base font-semibold text-[var(--tv-surface-text)]">
              02. Add These Secrets in Your Host Environment
            </h3>
            <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-inset)] divide-y divide-[var(--tv-border)] text-xs">
              <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                <code className="font-mono text-[var(--tv-accent-fg)]">R2_ACCOUNT_ID</code>
                <span className="text-[var(--tv-surface-muted)] text-right">Found on the R2 Overview right sidebar</span>
              </div>
              <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                <code className="font-mono text-[var(--tv-accent-fg)]">R2_ACCESS_KEY_ID</code>
                <span className="text-[var(--tv-surface-muted)] text-right">Generated Access Key ID from your token</span>
              </div>
              <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                <code className="font-mono text-[var(--tv-accent-fg)]">R2_SECRET_ACCESS_KEY</code>
                <span className="text-[var(--tv-surface-muted)] text-right">Secret Access Key shown on token creation</span>
              </div>
              <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                <code className="font-mono text-[var(--tv-accent-fg)]">R2_BUCKET_NAME</code>
                <span className="text-[var(--tv-surface-muted)] text-right">Exact name of your R2 bucket</span>
              </div>
              <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                <code className="font-mono text-[var(--tv-surface-text)]">ADMIN_PASSCODE</code>
                <span className="text-[var(--tv-surface-muted)] text-right">Optional secret passcode for upload lock</span>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <h3 className="font-display text-base font-semibold text-[var(--tv-surface-text)]">
                03. Paste This Bucket CORS Policy in Cloudflare
              </h3>
              <button
                type="button"
                onClick={handleCopyCors}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--tv-border-strong)] bg-[var(--tv-elevated)] text-xs font-medium text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)] cursor-pointer"
              >
                {copiedCors ? <Check className="w-3.5 h-3.5 text-[var(--tv-accent-fg)]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCors ? 'Copied' : 'Copy CORS JSON'}</span>
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[var(--tv-surface-muted)]">
              In your R2 bucket’s <strong className="text-[var(--tv-surface-text)]">Settings → CORS Policy</strong>, paste this JSON so
              your browser can upload large APKs, EXEs, and MP4 devlogs directly to R2 via signed URLs:
            </p>
            <pre className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-inset)] p-4 font-mono text-[11px] leading-relaxed text-[var(--tv-surface-text)] overflow-x-auto">
              {corsJson}
            </pre>
          </div>

          <div className="space-y-3 border-t border-[var(--tv-border)] pt-5">
            <h3 className="font-display text-base font-semibold text-[var(--tv-surface-text)]">
              04. Host Online Free ($0 via GitHub + Render)
            </h3>
            <p className="text-xs leading-relaxed text-[var(--tv-surface-muted)]">
              Push this project to GitHub (never commit local <code className="font-mono">.env</code> files), sign in to{' '}
              <strong className="text-[var(--tv-surface-text)]">Render</strong> with GitHub (no credit card required for Free Web Services), choose{' '}
              <strong className="text-[var(--tv-surface-text)]">New + → Blueprint</strong> (auto-reads <code className="font-mono">render.yaml</code>) or create a{' '}
              <strong className="text-[var(--tv-surface-text)]">Free Web Service</strong> with these settings:
            </p>
            <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-inset)] divide-y divide-[var(--tv-border)] text-xs">
              <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                <span className="text-[var(--tv-surface-muted)]">Build Command</span>
                <code className="font-mono text-[var(--tv-accent-fg)] text-right">npm install --include=dev &amp;&amp; npm run build</code>
              </div>
              <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                <span className="text-[var(--tv-surface-muted)]">Start Command</span>
                <code className="font-mono text-[var(--tv-accent-fg)] text-right">npx tsx server.ts</code>
              </div>
              <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                <span className="text-[var(--tv-surface-muted)]">Health Check Path</span>
                <code className="font-mono text-[var(--tv-surface-text)] text-right">/api/health</code>
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--tv-surface-muted)]">
              Add the 5 environment variables from step 02 (plus <code className="font-mono">NODE_ENV=production</code>) in Render. Once live on <code className="font-mono">.onrender.com</code>, re-copy the CORS JSON in step 03 above so direct uploads work from your public Render URL too.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
