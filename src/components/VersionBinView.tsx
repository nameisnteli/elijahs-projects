import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileArchive,
  Film,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  RotateCw,
  Star,
  Tag,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import {
  addBinariesToVersion,
  addVideosToVersion,
  attachPlayableWebToVersion,
  deleteBinaryFromVersion,
  deleteProjectVersion,
  deleteVideoFromVersion,
  fetchSignedMediaUrl,
  formatBytes,
  formatDate,
  isHiddenByTags,
  normalizeTagsClient,
  platformLabel,
  updateVersionMeta,
  uploadAssetSmart,
  uploadPlayableZip,
} from '../lib/api';
import { TagPicker } from './TagPicker';
import type {
  BinaryArtifact,
  ProjectEntry,
  ProjectVersion,
  VaultCatalog,
  VideoAsset,
} from '../types';

interface VersionBinViewProps {
  project: ProjectEntry;
  version: ProjectVersion;
  isAuthenticated: boolean;
  adminToken: string | null;
  allTags: string[];
  hiddenTags: string[];
  onRequireUnlock: () => void;
  onBackToProject: () => void;
  onSelectVersion: (versionId: string) => void;
  onCatalogUpdated: (catalog: VaultCatalog, updatedProject?: ProjectEntry) => void;
  onCreateTag: (tag: string) => Promise<void>;
}

export function VersionBinView({
  project,
  version,
  isAuthenticated,
  adminToken,
  allTags,
  hiddenTags,
  onRequireUnlock,
  onBackToProject,
  onSelectVersion,
  onCatalogUpdated,
  onCreateTag,
}: VersionBinViewProps) {
  const [theaterTab, setTheaterTab] = useState<'play' | 'videos'>(
    version.playableWeb ? 'play' : 'videos'
  );
  const [iframeNonce, setIframeNonce] = useState(0);
  const [selectedVideoId, setSelectedVideoId] = useState<string>(version.videos[0]?.id || '');
  const [videoStreamUrl, setVideoStreamUrl] = useState<string | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [confirmDeleteVersion, setConfirmDeleteVersion] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [togglingFavorite, setTogglingFavorite] = useState(false);
  const [editingTags, setEditingTags] = useState(false);
  const [savingTags, setSavingTags] = useState(false);
  const [fitToStage, setFitToStage] = useState(true);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [contentSize, setContentSize] = useState({ width: 1280, height: 720 });

  const stageRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    setConfirmDeleteVersion(false);
    setActionError(null);
    setContentSize({ width: 1280, height: 720 });
    if (version.playableWeb) {
      setTheaterTab('play');
    } else if (version.videos.length > 0) {
      setTheaterTab('videos');
    }
    setSelectedVideoId(version.videos[0]?.id || '');
  }, [version.id]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [theaterTab, version.id]);

  const measureIframeContent = () => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      const doc = iframe.contentDocument;
      if (!doc || !doc.documentElement) return;
      const rootEl = doc.documentElement;
      const bodyEl = doc.body;

      // Measure width and height without letting 100vh backgrounds feedback-loop
      let measuredW = Math.max(1280, rootEl.scrollWidth || 0, bodyEl?.scrollWidth || 0);
      let measuredH = 720;

      if (bodyEl) {
        let maxChildBottom = 0;
        const children = Array.from(bodyEl.children);
        for (const child of children) {
          const rect = child.getBoundingClientRect();
          if (rect.height > 0 && rect.bottom > maxChildBottom) {
            maxChildBottom = Math.ceil(rect.bottom);
          }
        }
        const computedBodyStyle = iframe.contentWindow?.getComputedStyle(bodyEl);
        const padBottom = computedBodyStyle ? parseFloat(computedBodyStyle.paddingBottom) || 0 : 0;
        measuredH = Math.max(
          720,
          Math.min(3200, Math.max(rootEl.scrollHeight || 0, bodyEl.scrollHeight || 0, maxChildBottom + padBottom))
        );
      } else {
        measuredH = Math.max(720, Math.min(3200, rootEl.scrollHeight || 720));
      }

      measuredW = Math.min(2560, Math.max(1280, measuredW));

      setContentSize((prev) => {
        if (prev.width === measuredW && prev.height === measuredH) return prev;
        // Guard against 100vh containers expanding further once already above baseline 720
        if (prev.height > 720 && measuredH > prev.height && bodyEl && rootEl.scrollHeight <= prev.height + 2) {
          return prev;
        }
        return { width: measuredW, height: measuredH };
      });
    } catch {
      // Ignore cross-origin frame access errors
    }
  };

  useEffect(() => {
    if (!selectedVideoId && version.videos[0]) {
      setSelectedVideoId(version.videos[0].id);
    } else if (selectedVideoId && !version.videos.some((v) => v.id === selectedVideoId)) {
      setSelectedVideoId(version.videos[0]?.id || '');
    }
  }, [version.videos, selectedVideoId]);

  const activeVideo =
    version.videos.find((v) => v.id === selectedVideoId) || version.videos[0] || null;

  useEffect(() => {
    let active = true;
    setVideoStreamUrl(null);
    setVideoError(null);
    if (!activeVideo) return;

    setVideoLoading(true);
    fetchSignedMediaUrl(activeVideo.key)
      .then((url) => {
        if (active) setVideoStreamUrl(url);
      })
      .catch((err) => {
        if (active) {
          setVideoError(err instanceof Error ? err.message : 'Unable to stream video.');
        }
      })
      .finally(() => {
        if (active) setVideoLoading(false);
      });

    return () => {
      active = false;
    };
  }, [activeVideo?.key]);

  const handleToggleFavorite = async () => {
    if (!isAuthenticated) {
      onRequireUnlock();
      return;
    }
    try {
      setTogglingFavorite(true);
      setActionError(null);
      const res = await updateVersionMeta(adminToken, project.slug, version.id, {
        isFavorite: !version.isFavorite,
      });
      onCatalogUpdated(res.catalog, res.project);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update favorite status.');
    } finally {
      setTogglingFavorite(false);
    }
  };

  const handleUpdateTags = async (nextTags: string[]) => {
    if (!isAuthenticated) {
      onRequireUnlock();
      return;
    }
    try {
      setSavingTags(true);
      setActionError(null);
      const res = await updateVersionMeta(adminToken, project.slug, version.id, {
        tags: nextTags,
      });
      onCatalogUpdated(res.catalog, res.project);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update version tags.');
    } finally {
      setSavingTags(false);
    }
  };

  const handleFullscreen = () => {
    if (!stageRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      stageRef.current.requestFullscreen().catch(() => undefined);
    }
  };

  const handleDownloadBinary = async (bin: BinaryArtifact) => {
    try {
      setActionError(null);
      setDownloadingId(bin.id);
      const url = await fetchSignedMediaUrl(bin.key, {
        download: true,
        filename: bin.filename,
      });
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = bin.filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not download binary.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleBatchAddVideos = async (fileList: FileList | null) => {
    if (!isAuthenticated || !fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    try {
      setActionError(null);
      const uploadedVideos: VideoAsset[] = [];
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setBusyAction(`Uploading video ${i + 1} of ${files.length}: ${file.name}`);
        setUploadProgress(0);
        const uploaded = await uploadAssetSmart(
          adminToken,
          {
            slug: project.slug,
            version: version.version,
            kind: 'video',
            file,
          },
          (pct) => setUploadProgress(pct)
        );
        const cleanTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
        uploadedVideos.push({
          id: crypto.randomUUID(),
          title: cleanTitle || uploaded.filename,
          key: uploaded.key,
          filename: uploaded.filename,
          sizeBytes: file.size,
          contentType: file.type || 'video/mp4',
          createdAt: new Date().toISOString(),
        });
      }

      const res = await addVideosToVersion(adminToken, project.slug, version.id, uploadedVideos);
      onCatalogUpdated(res.catalog, res.project);
      setTheaterTab('videos');
      if (uploadedVideos[0]) setSelectedVideoId(uploadedVideos[0].id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Video upload failed.');
    } finally {
      setBusyAction(null);
      setUploadProgress(0);
    }
  };

  const handleUploadPlayableZip = async (file: File | null) => {
    if (!isAuthenticated || !file) return;
    try {
      setActionError(null);
      setBusyAction(`Unpacking playable ZIP (${file.name}) to R2...`);
      setUploadProgress(0);
      const playableWeb = await uploadPlayableZip(
        adminToken,
        project.slug,
        version.version,
        file,
        (pct) => setUploadProgress(pct)
      );
      const res = await attachPlayableWebToVersion(
        adminToken,
        project.slug,
        version.id,
        playableWeb
      );
      onCatalogUpdated(res.catalog, res.project);
      setTheaterTab('play');
      setIframeNonce((n) => n + 1);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'ZIP upload failed.');
    } finally {
      setBusyAction(null);
      setUploadProgress(0);
    }
  };

  const handleBatchAddBinaries = async (fileList: FileList | null) => {
    if (!isAuthenticated || !fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    try {
      setActionError(null);
      const additions: BinaryArtifact[] = [];
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setBusyAction(`Uploading binary ${i + 1} of ${files.length}: ${file.name}`);
        setUploadProgress(0);
        const uploaded = await uploadAssetSmart(
          adminToken,
          {
            slug: project.slug,
            version: version.version,
            kind: 'binary',
            file,
          },
          (pct) => setUploadProgress(pct)
        );
        const lower = file.name.toLowerCase();
        const platform: BinaryArtifact['platform'] = lower.endsWith('.apk')
          ? 'android-apk'
          : lower.endsWith('.exe')
            ? 'windows-exe'
            : lower.endsWith('.dmg')
              ? 'macos-dmg'
              : lower.endsWith('.zip')
                ? 'source-zip'
                : 'other';

        additions.push({
          id: crypto.randomUUID(),
          platform,
          label: platformLabel(platform),
          filename: uploaded.filename,
          key: uploaded.key,
          sizeBytes: file.size,
        });
      }

      const res = await addBinariesToVersion(adminToken, project.slug, version.id, additions);
      onCatalogUpdated(res.catalog, res.project);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Binary upload failed.');
    } finally {
      setBusyAction(null);
      setUploadProgress(0);
    }
  };

  const handleDeleteVideo = async (videoId: string) => {
    if (!isAuthenticated) return;
    try {
      setActionError(null);
      setBusyAction('Removing video from version bin...');
      const res = await deleteVideoFromVersion(adminToken, project.slug, version.id, videoId);
      onCatalogUpdated(res.catalog, res.project);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to remove video.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteBinary = async (binaryId: string) => {
    if (!isAuthenticated) return;
    try {
      setActionError(null);
      setBusyAction('Removing binary from version bin...');
      const res = await deleteBinaryFromVersion(adminToken, project.slug, version.id, binaryId);
      onCatalogUpdated(res.catalog, res.project);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to remove binary.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteVersionBin = async () => {
    if (!isAuthenticated) return;
    try {
      setActionError(null);
      setBusyAction('Deleting version bin...');
      const res = await deleteProjectVersion(adminToken, project.slug, version.id);
      onCatalogUpdated(res.catalog, res.project);
      onBackToProject();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete version bin.');
    } finally {
      setBusyAction(null);
    }
  };

  const showBinariesSection = project.category !== 'web-xr' || version.binaries.length > 0;
  const versionTags = normalizeTagsClient(version.tags);
  const visibleSiblings = project.versions.filter(
    (sibling) => sibling.id === version.id || !isHiddenByTags(sibling.tags, hiddenTags)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--tv-border)] pb-5">
        <div className="space-y-2">
          <button
            type="button"
            onClick={onBackToProject}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--tv-muted)] hover:text-[var(--tv-text)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to {project.title}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--tv-muted)]">
            <span className="font-mono text-[var(--tv-accent-fg)] font-semibold">{version.version}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatDate(version.createdAt)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {version.videos.length} {version.videos.length === 1 ? 'video' : 'videos'}
            </span>
            {showBinariesSection && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {version.binaries.length} {version.binaries.length === 1 ? 'binary' : 'binaries'}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[var(--tv-text-secondary)]">
              Tag: {versionTags.join(', ')}
            </span>
          </div>

          <h1 className="font-display text-2xl font-bold text-[var(--tv-text)]">
            {project.title} — {version.version}
          </h1>

          {version.releaseNotes && (
            <p className="text-sm text-[var(--tv-muted)] max-w-2xl">{version.releaseNotes}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {visibleSiblings.length > 1 && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--tv-surface)] border border-[var(--tv-border)]">
              {visibleSiblings.map((sibling) => (
                <button
                  key={sibling.id}
                  type="button"
                  onClick={() => onSelectVersion(sibling.id)}
                  className={`px-2.5 py-1 rounded font-mono text-xs transition-colors cursor-pointer ${
                    sibling.id === version.id
                      ? 'bg-[var(--tv-accent)] text-[var(--tv-accent-text)] font-semibold'
                      : 'text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)]'
                  }`}
                >
                  {sibling.version}
                </button>
              ))}
            </div>
          )}

          {isAuthenticated && (
            <button
              type="button"
              onClick={() => setEditingTags((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                editingTags
                  ? 'border-[var(--tv-accent)] bg-[var(--tv-accent-soft)] text-[var(--tv-accent-fg)]'
                  : 'border-[var(--tv-border)] bg-[var(--tv-surface)] text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)]'
              }`}
            >
              <Tag className="w-3.5 h-3.5 text-[var(--tv-accent-fg)]" />
              <span>Tags</span>
            </button>
          )}

          <button
            type="button"
            disabled={togglingFavorite}
            onClick={handleToggleFavorite}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              version.isFavorite
                ? 'border-[var(--tv-accent)] bg-[var(--tv-accent-soft)] text-[var(--tv-accent-fg)]'
                : 'border-[var(--tv-border)] bg-[var(--tv-surface)] text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)]'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${version.isFavorite ? 'fill-current' : ''}`} />
            <span>{version.isFavorite ? 'Favorited' : 'Favorite'}</span>
          </button>

          {isAuthenticated && !confirmDeleteVersion && (
            <button
              type="button"
              onClick={() => setConfirmDeleteVersion(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-surface)] text-xs text-[var(--tv-surface-muted)] hover:text-red-400 hover:border-red-500/30 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Version</span>
            </button>
          )}
        </div>
      </div>

      {editingTags && isAuthenticated && (
        <div className="rounded-xl border border-[var(--tv-accent-border)] bg-[var(--tv-surface)] p-4">
          <TagPicker
            label={`Tags for ${version.version}`}
            selectedTags={versionTags}
            availableTags={allTags}
            disabled={savingTags}
            onCreateTag={onCreateTag}
            onChange={handleUpdateTags}
          />
        </div>
      )}

      {confirmDeleteVersion && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-4 flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-red-400">
            Delete version bin <strong className="font-mono">{version.version}</strong> and all
            videos, playable files, and binaries inside it?
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDeleteVersionBin}
              className="px-3.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 cursor-pointer"
            >
              Confirm Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteVersion(false)}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--tv-elevated)] text-[var(--tv-surface-text)] text-xs cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {busyAction && (
        <div className="rounded-xl border border-[var(--tv-accent-border)] bg-[var(--tv-accent-soft)] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--tv-accent-fg)]">
            <span>{busyAction}</span>
            {uploadProgress > 0 && <span className="font-mono tabular-nums">{uploadProgress}%</span>}
          </div>
          {uploadProgress > 0 && (
            <div className="h-1.5 w-full rounded-full bg-[var(--tv-inset)] overflow-hidden">
              <div
                className="h-full bg-[var(--tv-accent)] transition-all"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          )}
        </div>
      )}

      {actionError && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-400">
          {actionError}
        </div>
      )}

      {/* Theater Stage (Playable Build + Multi-Video Cinema) */}
      {(version.playableWeb || version.videos.length > 0) && (
        <div className="rounded-2xl border border-[var(--tv-border)] bg-[var(--tv-surface)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--tv-border)] bg-[var(--tv-surface)] px-5 py-3">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--tv-inset)] border border-[var(--tv-border)]">
              <button
                type="button"
                disabled={!version.playableWeb}
                onClick={() => setTheaterTab('play')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer ${
                  theaterTab === 'play'
                    ? 'bg-[var(--tv-elevated)] text-[var(--tv-accent-fg)]'
                    : 'text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)]'
                }`}
              >
                <Play className="w-3.5 h-3.5" />
                <span>Play Build</span>
              </button>
              <button
                type="button"
                disabled={version.videos.length === 0}
                onClick={() => setTheaterTab('videos')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer ${
                  theaterTab === 'videos'
                    ? 'bg-[var(--tv-elevated)] text-[var(--tv-accent-fg)]'
                    : 'text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)]'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                <span>Videos ({version.videos.length})</span>
              </button>
            </div>

            {theaterTab === 'play' && version.playableWeb && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setContentSize({ width: 1280, height: 720 });
                    setIframeNonce((n) => n + 1);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--tv-border)] bg-[var(--tv-elevated)] text-xs text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)] cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Reload</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFitToStage((prev) => !prev)}
                  title="Shrink the full playable canvas proportionally to fit inside this stage without enlarging the box"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs transition-colors cursor-pointer ${
                    fitToStage
                      ? 'border-[var(--tv-accent)] bg-[var(--tv-accent-soft)] text-[var(--tv-accent-fg)] font-semibold'
                      : 'border-[var(--tv-border)] bg-[var(--tv-elevated)] text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)]'
                  }`}
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>{fitToStage ? 'Fit Scale: On' : 'Fit Scale: Off'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleFullscreen}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--tv-border)] bg-[var(--tv-elevated)] text-xs text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)] cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Fullscreen</span>
                </button>
              </div>
            )}
          </div>

          {theaterTab === 'play' && version.playableWeb ? (
            <div
              ref={stageRef}
              className="relative aspect-video w-full bg-black overflow-hidden flex items-center justify-center"
            >
              {fitToStage && !isNativeFullscreen && stageSize.width > 0 && stageSize.height > 0 ? (
                (() => {
                  const scale = Math.min(
                    stageSize.width / contentSize.width,
                    stageSize.height / contentSize.height
                  );
                  const scaledWidth = Math.max(1, Math.floor(contentSize.width * scale));
                  const scaledHeight = Math.max(1, Math.floor(contentSize.height * scale));
                  return (
                    <div
                      className="relative overflow-hidden shrink-0"
                      style={{ width: scaledWidth, height: scaledHeight }}
                    >
                      <iframe
                        ref={iframeRef}
                        key={`${version.id}-${iframeNonce}`}
                        src={version.playableWeb.playUrl}
                        title={`${project.title} ${version.version}`}
                        onLoad={() => {
                          measureIframeContent();
                          window.setTimeout(measureIframeContent, 250);
                          window.setTimeout(measureIframeContent, 900);
                        }}
                        allow="xr-spatial-tracking; fullscreen; gamepad; autoplay; accelerometer; gyroscope"
                        sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms allow-popups"
                        className="border-0 bg-black block"
                        style={{
                          width: contentSize.width,
                          height: contentSize.height,
                          transform: `scale(${scale})`,
                          transformOrigin: 'top left',
                        }}
                      />
                    </div>
                  );
                })()
              ) : (
                <iframe
                  ref={iframeRef}
                  key={`${version.id}-${iframeNonce}`}
                  src={version.playableWeb.playUrl}
                  title={`${project.title} ${version.version}`}
                  allow="xr-spatial-tracking; fullscreen; gamepad; autoplay; accelerometer; gyroscope"
                  sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-forms allow-popups"
                  className="h-full w-full border-0 bg-black"
                />
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-8 bg-black aspect-video flex items-center justify-center">
                {videoLoading ? (
                  <p className="text-xs text-zinc-400">Loading signed MP4 stream...</p>
                ) : videoError ? (
                  <p className="text-xs text-red-400 px-6 text-center">{videoError}</p>
                ) : videoStreamUrl ? (
                  <video
                    key={activeVideo?.id}
                    src={videoStreamUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-contain bg-black"
                  />
                ) : (
                  <p className="text-xs text-zinc-500">Select a video from the playlist.</p>
                )}
              </div>

              <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-[var(--tv-border)] bg-[var(--tv-surface)] flex flex-col max-h-[420px]">
                <div className="px-4 py-3 border-b border-[var(--tv-border)] flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--tv-surface-text)]">
                    Bin Playlist ({version.videos.length})
                  </span>
                  <span className="text-[11px] font-mono text-[var(--tv-surface-muted)]">
                    {version.version}
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-[var(--tv-border)]">
                  {version.videos.map((vid, idx) => {
                    const active = activeVideo?.id === vid.id;
                    return (
                      <div
                        key={vid.id}
                        className={`flex items-center justify-between gap-2 px-4 py-3 transition-colors ${
                          active ? 'bg-[var(--tv-accent-soft)]' : 'hover:bg-[var(--tv-elevated)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedVideoId(vid.id)}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <p
                            className={`text-xs font-medium truncate ${
                              active ? 'text-[var(--tv-accent-fg)]' : 'text-[var(--tv-surface-text)]'
                            }`}
                          >
                            {idx + 1}. {vid.title}
                          </p>
                          <p className="mt-0.5 text-[11px] font-mono text-[var(--tv-surface-muted)] truncate tabular-nums">
                            {vid.filename} · {formatBytes(vid.sizeBytes)}
                          </p>
                        </button>
                        {isAuthenticated && (
                          <button
                            type="button"
                            onClick={() => handleDeleteVideo(vid.id)}
                            title="Delete video"
                            className="p-1.5 text-[var(--tv-surface-muted)] hover:text-red-400 shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bin Contents & Drop-In Upload Sections */}
      <div className={showBinariesSection ? 'grid grid-cols-1 lg:grid-cols-3 gap-5' : 'grid grid-cols-1 lg:grid-cols-2 gap-5'}>
        {/* Devlog Videos Container */}
        <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-surface)] p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[var(--tv-surface-text)] flex items-center gap-2">
                <Film className="w-4 h-4 text-[var(--tv-accent-fg)]" />
                <span>Devlog Videos ({version.videos.length})</span>
              </h3>
            </div>
            <p className="text-xs text-[var(--tv-surface-muted)] leading-relaxed">
              Store as many walkthroughs, build logs, or commentary videos as you want inside{' '}
              <span className="font-mono text-[var(--tv-surface-text)]">{version.version}</span>.
            </p>

            {version.videos.length > 0 && (
              <div className="space-y-1.5 max-h-48 overflow-y-auto pt-1">
                {version.videos.map((vid, idx) => (
                  <div
                    key={vid.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[var(--tv-inset)] border border-[var(--tv-border)] px-3 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVideoId(vid.id);
                        setTheaterTab('videos');
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="text-xs text-[var(--tv-surface-text)] hover:text-[var(--tv-accent-fg)] truncate">
                        {idx + 1}. {vid.title}
                      </p>
                      <p className="text-[11px] font-mono text-[var(--tv-surface-muted)] tabular-nums">
                        {formatBytes(vid.sizeBytes)}
                      </p>
                    </button>
                    {isAuthenticated && (
                      <button
                        type="button"
                        onClick={() => handleDeleteVideo(vid.id)}
                        className="text-[var(--tv-surface-muted)] hover:text-red-400 p-1 cursor-pointer"
                        title="Remove video"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {isAuthenticated && (
            <label className="inline-flex items-center justify-center gap-2 w-full rounded-lg border border-dashed border-[var(--tv-accent-border)] bg-[var(--tv-accent-soft)] px-4 py-2.5 text-xs font-semibold text-[var(--tv-accent-fg)] hover:opacity-90 transition-opacity cursor-pointer">
              <Plus className="w-3.5 h-3.5" />
              <span>Add MP4 Videos to Bin</span>
              <input
                type="file"
                multiple
                accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                className="sr-only"
                onChange={(e) => {
                  handleBatchAddVideos(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>

        {/* Playable Web / Unity WebGL ZIP Container */}
        <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-surface)] p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-[var(--tv-surface-text)] flex items-center gap-2">
              <FileArchive className="w-4 h-4 text-[var(--tv-accent-fg)]" />
              <span>Playable Web / WebXR Build</span>
            </h3>

            {version.playableWeb ? (
              <div className="rounded-lg bg-[var(--tv-inset)] border border-[var(--tv-border)] p-3.5 space-y-2">
                <p className="text-xs font-medium text-[var(--tv-surface-text)]">
                  Unpacked and ready in theater
                </p>
                <p className="text-[11px] font-mono text-[var(--tv-surface-muted)] tabular-nums">
                  {version.playableWeb.fileCount} files ·{' '}
                  {formatBytes(version.playableWeb.totalBytes)} · entry{' '}
                  {version.playableWeb.entryFile}
                </p>
                <button
                  type="button"
                  onClick={() => setTheaterTab('play')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--tv-accent-fg)] hover:opacity-80 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Focus Playable Stage</span>
                </button>
              </div>
            ) : (
              <p className="text-xs text-[var(--tv-surface-muted)] leading-relaxed">
                No browser-playable ZIP uploaded yet for this version bin. Upload an HTML, React,
                Three.js/WebXR, or Unity WebGL <code className="font-mono">.zip</code> to play it
                right here.
              </p>
            )}
          </div>

          {isAuthenticated && (
            <label className="inline-flex items-center justify-center gap-2 w-full rounded-lg border border-dashed border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-4 py-2.5 text-xs font-semibold text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)] transition-colors cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[var(--tv-accent-fg)]" />
              <span>{version.playableWeb ? 'Replace Playable ZIP' : 'Upload Playable ZIP'}</span>
              <input
                type="file"
                accept=".zip,application/zip"
                className="sr-only"
                onChange={(e) => {
                  handleUploadPlayableZip(e.target.files?.[0] || null);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>

        {/* Downloadable APK / EXE / Binaries Container (Unity / Desktop & Mobile only) */}
        {showBinariesSection && (
          <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-surface)] p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <h3 className="font-display text-sm font-semibold text-[var(--tv-surface-text)] flex items-center gap-2">
                <Download className="w-4 h-4 text-[var(--tv-accent-fg)]" />
                <span>Releases &amp; Binaries ({version.binaries.length})</span>
              </h3>

              {version.binaries.length === 0 ? (
                <p className="text-xs text-[var(--tv-surface-muted)] leading-relaxed">
                  No downloadable <code className="font-mono">.apk</code>,{' '}
                  <code className="font-mono">.exe</code>, or standalone archives in this version
                  bin yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {version.binaries.map((bin) => (
                    <div
                      key={bin.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--tv-inset)] border border-[var(--tv-border)] px-3 py-2"
                    >
                      <button
                        type="button"
                        disabled={downloadingId === bin.id}
                        onClick={() => handleDownloadBinary(bin)}
                        className="min-w-0 flex-1 text-left cursor-pointer disabled:opacity-50"
                      >
                        <p className="text-xs font-medium text-[var(--tv-surface-text)] hover:text-[var(--tv-accent-fg)] truncate">
                          {bin.label || platformLabel(bin.platform)}
                        </p>
                        <p className="text-[11px] font-mono text-[var(--tv-surface-muted)] truncate tabular-nums">
                          {bin.filename} · {formatBytes(bin.sizeBytes)}
                        </p>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDownloadBinary(bin)}
                          className="p-1 text-[var(--tv-accent-fg)] hover:opacity-80 cursor-pointer"
                          title="Download"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {isAuthenticated && (
                          <button
                            type="button"
                            onClick={() => handleDeleteBinary(bin.id)}
                            className="p-1 text-[var(--tv-surface-muted)] hover:text-red-400 cursor-pointer"
                            title="Delete binary"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {isAuthenticated && (
              <label className="inline-flex items-center justify-center gap-2 w-full rounded-lg border border-dashed border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-4 py-2.5 text-xs font-semibold text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)] transition-colors cursor-pointer">
                <Plus className="w-3.5 h-3.5 text-[var(--tv-accent-fg)]" />
                <span>Add APK / EXE / Files</span>
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    handleBatchAddBinaries(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
