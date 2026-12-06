export type ProjectCategory = 'web-xr' | 'unity' | 'native-app';

export interface PlayableWebBuild {
  entryFile: string;
  fileCount: number;
  totalBytes: number;
  playUrl: string;
}

export interface VideoAsset {
  id: string;
  title: string;
  key: string;
  filename: string;
  sizeBytes: number;
  contentType: string;
  createdAt: string;
}

export interface BinaryArtifact {
  id: string;
  platform: 'android-apk' | 'windows-exe' | 'macos-dmg' | 'linux' | 'source-zip' | 'other';
  label: string;
  filename: string;
  key: string;
  sizeBytes: number;
}

export interface ProjectVersion {
  id: string;
  version: string;
  releaseNotes: string;
  createdAt: string;
  isFavorite?: boolean;
  tags: string[];
  playableWeb: PlayableWebBuild | null;
  videos: VideoAsset[];
  binaries: BinaryArtifact[];
}

export interface ProjectEntry {
  id: string;
  slug: string;
  title: string;
  category: ProjectCategory;
  stack: string[];
  summary: string;
  tags: string[];
  coverKey: string | null;
  createdAt: string;
  updatedAt: string;
  versions: ProjectVersion[];
}

export interface VaultCatalog {
  updatedAt: string;
  tags: string[];
  projects: ProjectEntry[];
}

export interface SystemConfigStatus {
  r2Configured: boolean;
  missingKeys: string[];
  bucketName: string | null;
  authMode: 'env' | 'claimed' | 'unclaimed';
}
