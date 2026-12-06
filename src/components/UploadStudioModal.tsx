import { useMemo, useState } from 'react';
import { FileArchive, Film, ImagePlus, Plus, Trash2, Upload, X } from 'lucide-react';
import {
  addProjectVersion,
  createProject,
  formatBytes,
  uploadAssetSmart,
  uploadPlayableZip,
} from '../lib/api';
import type {
  BinaryArtifact,
  PlayableWebBuild,
  ProjectCategory,
  ProjectEntry,
  ProjectVersion,
  VaultCatalog,
  VideoAsset,
} from '../types';

interface PendingBinaryItem {
  id: string;
  file: File;
  platform: BinaryArtifact['platform'];
  label: string;
  progress: number;
}

interface PendingVideoItem {
  id: string;
  file: File;
  title: string;
  progress: number;
}

interface UploadStudioModalProps {
  token: string | null;
  r2Configured: boolean;
  projects: ProjectEntry[];
  initialProject?: ProjectEntry | null;
  onClose: () => void;
  onOpenSetup: () => void;
  onPublished: (
    catalog: VaultCatalog,
    project: ProjectEntry,
    version?: ProjectVersion
  ) => void;
}

function slugifyTitle(val: string): string {
  return val
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 62);
}

function guessPlatformFromFile(filename: string): {
  platform: BinaryArtifact['platform'];
  label: string;
} {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.apk')) return { platform: 'android-apk', label: 'Android Installer (APK)' };
  if (lower.endsWith('.exe')) return { platform: 'windows-exe', label: 'Windows Executable (EXE)' };
  if (lower.endsWith('.dmg')) return { platform: 'macos-dmg', label: 'macOS Disk Image (DMG)' };
  if (lower.endsWith('.appimage') || lower.endsWith('.tar.gz')) {
    return { platform: 'linux', label: 'Linux Build' };
  }
  if (lower.endsWith('.zip')) return { platform: 'source-zip', label: 'Standalone Archive (ZIP)' };
  return { platform: 'other', label: 'Release File' };
}

export function UploadStudioModal({
  token,
  r2Configured,
  projects,
  initialProject,
  onClose,
  onOpenSetup,
  onPublished,
}: UploadStudioModalProps) {
  const [mode, setMode] = useState<'new-project' | 'new-version'>(
    initialProject ? 'new-version' : 'new-project'
  );
  const [selectedSlug, setSelectedSlug] = useState<string>(
    initialProject?.slug || projects[0]?.slug || ''
  );

  // Project Bin fields
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [category, setCategory] = useState<ProjectCategory>('web-xr');
  const [stackInput, setStackInput] = useState('Three.js, React XR, WebGL');
  const [summary, setSummary] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [createInitialVersion, setCreateInitialVersion] = useState(true);

  // Version Bin fields & queued assets
  const [version, setVersion] = useState(initialProject ? 'v1.1.0' : 'v1.0.0');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [webZipFile, setWebZipFile] = useState<File | null>(null);
  const [videos, setVideos] = useState<PendingVideoItem[]>([]);
  const [binaries, setBinaries] = useState<PendingBinaryItem[]>([]);

  // Upload progress state
  const [isUploading, setIsUploading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [zipProgress, setZipProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const effectiveSlug = useMemo(() => {
    return mode === 'new-version' ? selectedSlug : slug || slugifyTitle(title);
  }, [mode, selectedSlug, slug, title]);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!slugEdited) {
      setSlug(slugifyTitle(val));
    }
  };

  const handleAddVideos = (fileList: FileList | null) => {
    if (!fileList) return;
    const additions: PendingVideoItem[] = Array.from(fileList).map((file) => ({
      id: crypto.randomUUID(),
      file,
      title: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
      progress: 0,
    }));
    setVideos((prev) => [...prev, ...additions]);
  };

  const updateVideoItem = (id: string, patch: Partial<PendingVideoItem>) => {
    setVideos((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeVideoItem = (id: string) => {
    setVideos((prev) => prev.filter((item) => item.id !== id));
  };

  const handleAddBinaryFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    const additions: PendingBinaryItem[] = Array.from(fileList).map((file) => {
      const guessed = guessPlatformFromFile(file.name);
      return {
        id: crypto.randomUUID(),
        file,
        platform: guessed.platform,
        label: guessed.label,
        progress: 0,
      };
    });
    setBinaries((prev) => [...prev, ...additions]);
  };

  const updateBinaryItem = (id: string, patch: Partial<PendingBinaryItem>) => {
    setBinaries((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeBinaryItem = (id: string) => {
    setBinaries((prev) => prev.filter((item) => item.id !== id));
  };

  const shouldIncludeVersion = mode === 'new-version' || createInitialVersion;
  const activeCategory: ProjectCategory =
    mode === 'new-project'
      ? category
      : projects.find((p) => p.slug === selectedSlug)?.category || 'web-xr';
  const showBinaryUploader = activeCategory !== 'web-xr';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!r2Configured) {
      setError('Cloudflare R2 credentials must be configured before uploading.');
      return;
    }

    if (mode === 'new-project' && !title.trim()) {
      setError('Please enter a project bin name.');
      return;
    }
    if (!effectiveSlug) {
      setError('A valid folder slug is required.');
      return;
    }
    if (shouldIncludeVersion && !version.trim()) {
      setError('Please provide a version bin name (for example v1.0.0).');
      return;
    }

    try {
      setIsUploading(true);
      setZipProgress(0);

      let uploadedCoverKey: string | null = null;
      if (coverFile) {
        setStatusMessage(`Uploading cover thumbnail (${coverFile.name})...`);
        const uploaded = await uploadAssetSmart(
          token,
          {
            slug: effectiveSlug,
            version: shouldIncludeVersion ? version.trim() : 'meta',
            kind: 'cover',
            file: coverFile,
          },
          () => undefined
        );
        uploadedCoverKey = uploaded.key;
      }

      let playableWeb: PlayableWebBuild | null = null;
      const uploadedVideos: VideoAsset[] = [];
      const uploadedBinaries: BinaryArtifact[] = [];

      if (shouldIncludeVersion) {
        if (webZipFile) {
          setStatusMessage(`Unpacking playable web build (${webZipFile.name})...`);
          playableWeb = await uploadPlayableZip(
            token,
            effectiveSlug,
            version.trim(),
            webZipFile,
            (pct) => setZipProgress(pct)
          );
        }

        for (let i = 0; i < videos.length; i += 1) {
          const vid = videos[i];
          setStatusMessage(
            `Uploading video ${i + 1} of ${videos.length} (${vid.file.name})...`
          );
          const uploaded = await uploadAssetSmart(
            token,
            {
              slug: effectiveSlug,
              version: version.trim(),
              kind: 'video',
              file: vid.file,
            },
            (pct) => updateVideoItem(vid.id, { progress: pct })
          );
          uploadedVideos.push({
            id: crypto.randomUUID(),
            title: vid.title.trim() || uploaded.filename,
            key: uploaded.key,
            filename: uploaded.filename,
            sizeBytes: vid.file.size,
            contentType: vid.file.type || 'video/mp4',
            createdAt: new Date().toISOString(),
          });
        }

        if (showBinaryUploader) {
          for (let i = 0; i < binaries.length; i += 1) {
            const bin = binaries[i];
            setStatusMessage(
              `Uploading binary ${i + 1} of ${binaries.length} (${bin.file.name})...`
            );
            const uploaded = await uploadAssetSmart(
              token,
              {
                slug: effectiveSlug,
                version: version.trim(),
                kind: 'binary',
                file: bin.file,
              },
              (pct) => updateBinaryItem(bin.id, { progress: pct })
            );
            uploadedBinaries.push({
              id: crypto.randomUUID(),
              platform: bin.platform,
              label: bin.label.trim() || bin.file.name,
              filename: uploaded.filename,
              key: uploaded.key,
              sizeBytes: bin.file.size,
            });
          }
        }
      }

      setStatusMessage('Saving bin to catalog.json in Cloudflare R2...');

      if (mode === 'new-project') {
        const stack = stackInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const res = await createProject(token, {
          title: title.trim(),
          slug: effectiveSlug,
          category,
          stack,
          summary: summary.trim(),
          coverKey: uploadedCoverKey,
          initialVersion: createInitialVersion
            ? {
                version: version.trim(),
                releaseNotes: releaseNotes.trim(),
                playableWeb,
                videos: uploadedVideos,
                binaries: uploadedBinaries,
              }
            : undefined,
        });
        onPublished(res.catalog, res.project, res.project.versions[0]);
      } else {
        const res = await addProjectVersion(token, effectiveSlug, {
          version: version.trim(),
          releaseNotes: releaseNotes.trim(),
          playableWeb,
          videos: uploadedVideos,
          binaries: uploadedBinaries,
          coverKey: uploadedCoverKey,
        });
        onPublished(res.catalog, res.project, res.version);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setIsUploading(false);
      setStatusMessage(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Create Bin"
    >
      <div className="my-auto w-full max-w-3xl rounded-2xl border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--tv-border)] px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--tv-surface-text)]">
              {mode === 'new-project' ? 'Create Project Bin' : 'Create Version Bin'}
            </h2>
            <p className="text-xs text-[var(--tv-surface-muted)]">
              Create a named bin container and throw in version bins, multiple MP4 videos, playable
              ZIPs, and binaries.
            </p>
          </div>
          <button
            type="button"
            disabled={isUploading}
            onClick={onClose}
            aria-label="Close bin creator"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-elevated)] text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] disabled:opacity-50 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[82vh] overflow-y-auto">
          {!r2Configured && (
            <div className="rounded-xl border border-[var(--tv-accent-border)] bg-[var(--tv-accent-soft)] p-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[var(--tv-accent-fg)] max-w-md">
                Cloudflare R2 credentials are not connected yet. Add your 4 R2 keys in AI Studio
                Secrets first.
              </p>
              <button
                type="button"
                onClick={onOpenSetup}
                className="px-3.5 py-2 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] shrink-0 cursor-pointer"
              >
                Open R2 Setup Guide
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--tv-inset)] border border-[var(--tv-border)] w-fit">
            <button
              type="button"
              onClick={() => setMode('new-project')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'new-project'
                  ? 'bg-[var(--tv-elevated)] text-[var(--tv-accent-fg)]'
                  : 'text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)]'
              }`}
            >
              New Project Bin
            </button>
            <button
              type="button"
              disabled={projects.length === 0}
              onClick={() => {
                setMode('new-version');
                if (!selectedSlug && projects[0]) setSelectedSlug(projects[0].slug);
              }}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                mode === 'new-version'
                  ? 'bg-[var(--tv-elevated)] text-[var(--tv-accent-fg)]'
                  : 'text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)]'
              }`}
            >
              New Version Bin Inside Existing ({projects.length})
            </button>
          </div>

          {mode === 'new-project' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[var(--tv-surface-text)] mb-1.5">
                  Project Bin Name
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder="Spatial Audio Sandbox"
                  className="w-full rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-3.5 py-2 text-sm text-[var(--tv-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--tv-surface-text)] mb-1.5">
                  R2 Folder Slug
                </label>
                <input
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => {
                    setSlugEdited(true);
                    setSlug(slugifyTitle(e.target.value));
                  }}
                  placeholder="spatial-audio-sandbox"
                  className="w-full rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-3.5 py-2 font-mono text-sm text-[var(--tv-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--tv-surface-text)] mb-1.5">
                  Side Tab Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ProjectCategory)}
                  className="w-full rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-3.5 py-2 text-sm text-[var(--tv-text)] focus:border-[var(--tv-accent)] focus:outline-none"
                >
                  <option value="web-xr">Web (HTML / CSS / JS / React / Three.js / WebXR)</option>
                  <option value="unity">Unity (WebGL or Standalone)</option>
                  <option value="native-app">DNM (Desktop &amp; Mobile — APK / EXE)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--tv-surface-text)] mb-1.5">
                  Tech Stack (comma separated)
                </label>
                <input
                  type="text"
                  value={stackInput}
                  onChange={(e) => setStackInput(e.target.value)}
                  placeholder="Three.js, React XR, WebGL"
                  className="w-full rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-3.5 py-2 text-sm text-[var(--tv-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--tv-surface-text)] mb-1.5">
                  Project Bin Description
                </label>
                <textarea
                  rows={2}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Short note describing what lives inside this project bin."
                  className="w-full rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-3.5 py-2 text-sm text-[var(--tv-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--tv-border)] bg-[var(--tv-inset)] px-4 py-3">
                <label className="inline-flex items-center gap-2.5 text-xs text-[var(--tv-surface-text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createInitialVersion}
                    onChange={(e) => setCreateInitialVersion(e.target.checked)}
                    className="rounded border-[var(--tv-border-strong)] accent-[var(--tv-accent)]"
                  />
                  <span>Create an initial version bin inside right away</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] cursor-pointer">
                  <ImagePlus className="w-4 h-4 text-[var(--tv-accent-fg)]" />
                  <span>{coverFile ? coverFile.name : 'Optional Cover Image'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-[var(--tv-surface-text)] mb-1.5">
                Parent Project Bin
              </label>
              <select
                value={selectedSlug}
                onChange={(e) => setSelectedSlug(e.target.value)}
                className="w-full rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-3.5 py-2.5 text-sm text-[var(--tv-text)] focus:border-[var(--tv-accent)] focus:outline-none"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.slug}>
                    {p.title} ({p.versions.length} version bins)
                  </option>
                ))}
              </select>
            </div>
          )}

          {shouldIncludeVersion && (
            <div className="space-y-5 border-t border-[var(--tv-border)] pt-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--tv-surface-text)] mb-1.5">
                    Version Bin Name
                  </label>
                  <input
                    type="text"
                    required
                    value={version}
                    onChange={(e) => setVersion(e.target.value)}
                    placeholder="v1.0.0"
                    className="w-full rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-3.5 py-2 font-mono text-sm text-[var(--tv-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[var(--tv-surface-text)] mb-1.5">
                    Version Notes
                  </label>
                  <input
                    type="text"
                    value={releaseNotes}
                    onChange={(e) => setReleaseNotes(e.target.value)}
                    placeholder="What changed or what you recorded in this version bin."
                    className="w-full rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-3.5 py-2 text-sm text-[var(--tv-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col justify-between rounded-xl border border-dashed border-[var(--tv-border-strong)] bg-[var(--tv-inset)] p-4 hover:border-[var(--tv-accent)] transition-colors cursor-pointer">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-[var(--tv-surface-text)] block">
                        Playable Web / Unity WebGL (.zip)
                      </span>
                      <span className="mt-1 text-[11px] text-[var(--tv-surface-muted)] block">
                        Optional — unpacked into R2 and playable live inside this version bin.
                      </span>
                    </div>
                    <FileArchive className="w-4 h-4 text-[var(--tv-accent-fg)] shrink-0" />
                  </div>
                  <div className="mt-3 text-xs font-mono text-[var(--tv-surface-text)] truncate">
                    {webZipFile
                      ? `${webZipFile.name} (${formatBytes(webZipFile.size)})`
                      : 'Click to select .zip'}
                  </div>
                  {zipProgress > 0 && (
                    <div className="mt-2 h-1.5 w-full rounded-full bg-[var(--tv-elevated)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--tv-accent)] transition-all"
                        style={{ width: `${zipProgress}%` }}
                      />
                    </div>
                  )}
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    className="sr-only"
                    onChange={(e) => setWebZipFile(e.target.files?.[0] || null)}
                  />
                </label>

                <label className="flex flex-col justify-between rounded-xl border border-dashed border-[var(--tv-accent-border)] bg-[var(--tv-inset)] p-4 hover:border-[var(--tv-accent)] transition-colors cursor-pointer">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-[var(--tv-surface-text)] block">
                        Add Devlog Videos (.mp4 / .webm)
                      </span>
                      <span className="mt-1 text-[11px] text-[var(--tv-surface-muted)] block">
                        Select multiple videos at once — you can also add 10+ more anytime inside
                        the bin.
                      </span>
                    </div>
                    <Film className="w-4 h-4 text-[var(--tv-accent-fg)] shrink-0" />
                  </div>
                  <div className="mt-3 text-xs font-mono text-[var(--tv-accent-fg)]">
                    {videos.length > 0
                      ? `${videos.length} video(s) queued — click to add more`
                      : 'Click to select MP4 videos'}
                  </div>
                  <input
                    type="file"
                    multiple
                    accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                    className="sr-only"
                    onChange={(e) => {
                      handleAddVideos(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {videos.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[var(--tv-surface-muted)]">
                    Queued Videos for {version} ({videos.length})
                  </p>
                  {videos.map((vid) => (
                    <div
                      key={vid.id}
                      className="rounded-lg border border-[var(--tv-border)] bg-[var(--tv-inset)] px-3.5 py-2.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <input
                          type="text"
                          value={vid.title}
                          onChange={(e) => updateVideoItem(vid.id, { title: e.target.value })}
                          placeholder="Video title"
                          className="flex-1 min-w-[160px] rounded border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] px-2.5 py-1 text-xs text-[var(--tv-surface-text)]"
                        />
                        <span className="text-[11px] font-mono text-[var(--tv-surface-muted)] tabular-nums">
                          {vid.file.name} · {formatBytes(vid.file.size)}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeVideoItem(vid.id)}
                          aria-label={`Remove ${vid.file.name}`}
                          className="text-[var(--tv-surface-muted)] hover:text-red-400 p-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {vid.progress > 0 && (
                        <div className="h-1 w-full rounded-full bg-[var(--tv-elevated)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--tv-accent)] transition-all"
                            style={{ width: `${vid.progress}%` }}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {showBinaryUploader && (
                <>
                  <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-4 py-3 hover:border-[var(--tv-accent)] transition-colors cursor-pointer">
                    <div className="min-w-0">
                      <span className="text-xs font-medium text-[var(--tv-surface-text)] block">
                        Add APK / EXE / Binary Releases
                      </span>
                      <span className="text-[11px] text-[var(--tv-surface-muted)] block">
                        Select one or more .apk, .exe, .dmg, or .zip files
                      </span>
                    </div>
                    <Plus className="w-4 h-4 text-[var(--tv-accent-fg)] shrink-0" />
                    <input
                      type="file"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        handleAddBinaryFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  {binaries.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-[var(--tv-surface-muted)]">
                        Queued Binaries ({binaries.length})
                      </p>
                      {binaries.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-lg border border-[var(--tv-border)] bg-[var(--tv-inset)] px-3.5 py-2.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-mono text-[var(--tv-surface-text)] truncate">
                                {item.file.name} · {formatBytes(item.file.size)}
                              </p>
                            </div>
                            <select
                              value={item.platform}
                              onChange={(e) =>
                                updateBinaryItem(item.id, {
                                  platform: e.target.value as BinaryArtifact['platform'],
                                })
                              }
                              className="rounded border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] px-2 py-1 text-xs text-[var(--tv-surface-text)]"
                            >
                              <option value="android-apk">Android APK</option>
                              <option value="windows-exe">Windows EXE</option>
                              <option value="macos-dmg">macOS DMG</option>
                              <option value="linux">Linux</option>
                              <option value="source-zip">Source ZIP</option>
                              <option value="other">Other</option>
                            </select>
                            <input
                              type="text"
                              value={item.label}
                              onChange={(e) => updateBinaryItem(item.id, { label: e.target.value })}
                              placeholder="Display label"
                              className="rounded border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] px-2.5 py-1 text-xs text-[var(--tv-surface-text)] w-44"
                            />
                            <button
                              type="button"
                              onClick={() => removeBinaryItem(item.id)}
                              aria-label={`Remove ${item.file.name}`}
                              className="text-[var(--tv-surface-muted)] hover:text-red-400 p-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {item.progress > 0 && (
                            <div className="h-1 w-full rounded-full bg-[var(--tv-elevated)] overflow-hidden">
                              <div
                                className="h-full bg-[var(--tv-accent)] transition-all"
                                style={{ width: `${item.progress}%` }}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {statusMessage && (
            <div className="rounded-lg border border-[var(--tv-accent-border)] bg-[var(--tv-accent-soft)] px-3.5 py-2.5 text-xs text-[var(--tv-accent-fg)]">
              {statusMessage}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400 space-y-2">
              <p>{error}</p>
            </div>
          )}

          <div className="pt-2 border-t border-[var(--tv-border)] flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={isUploading}
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[var(--tv-border-strong)] text-xs font-medium text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isUploading || !r2Configured}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {isUploading
                  ? 'Saving to R2...'
                  : mode === 'new-project'
                    ? 'Create Project Bin'
                    : 'Create Version Bin'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
