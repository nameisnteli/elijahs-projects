export interface TriColorValues {
  bg: string;
  surface: string;
  accent: string;
}

export interface ThemePalette extends TriColorValues {
  id: string;
  name: string;
  builtIn?: boolean;
}

export interface HsvColor {
  h: number; // 0 - 360
  s: number; // 0 - 100
  v: number; // 0 - 100
}

export const DEFAULT_THEME_ID = 'studio-obsidian';

export const BUILT_IN_THEMES: ThemePalette[] = [
  {
    id: 'studio-obsidian',
    name: 'Studio Obsidian',
    bg: '#09090b',
    surface: '#111114',
    accent: '#f59e0b',
    builtIn: true,
  },
  {
    id: 'midnight-violet',
    name: 'Midnight Violet',
    bg: '#0c0914',
    surface: '#171226',
    accent: '#a855f7',
    builtIn: true,
  },
  {
    id: 'slate-graphite',
    name: 'Slate Graphite',
    bg: '#18181b',
    surface: '#27272a',
    accent: '#38bdf8',
    builtIn: true,
  },
  {
    id: 'clean-light',
    name: 'Clean Daylight',
    bg: '#f4f4f6',
    surface: '#ffffff',
    accent: '#2563eb',
    builtIn: true,
  },
  {
    id: 'warm-paper',
    name: 'Warm Studio',
    bg: '#f7f3eb',
    surface: '#ffffff',
    accent: '#d97706',
    builtIn: true,
  },
  {
    id: 'emerald-vault',
    name: 'Emerald Dark',
    bg: '#06110d',
    surface: '#0d2119',
    accent: '#10b981',
    builtIn: true,
  },
];

const CUSTOM_THEMES_STORAGE_KEY = 'elijahs_projects_custom_themes_v1';
const ACTIVE_THEME_STORAGE_KEY = 'elijahs_projects_active_theme_v1';

export function normalizeHex(hex: string, fallback = '#09090b'): string {
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(cleaned)) {
    const r = cleaned[0] + cleaned[0];
    const g = cleaned[1] + cleaned[1];
    const b = cleaned[2] + cleaned[2];
    return `#${r}${g}${b}`.toLowerCase();
  }
  if (/^[0-9a-f]{6}$/i.test(cleaned)) {
    return `#${cleaned}`.toLowerCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHex(hex);
  const num = parseInt(norm.slice(1), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function hexToHsv(hex: string): HsvColor {
  const { r: r255, g: g255, b: b255 } = hexToRgb(hex);
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === r) {
      h = ((g - b) / d) % 6;
    } else if (max === g) {
      h = (b - r) / d + 2;
    } else {
      h = (r - g) / d + 4;
    }
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return {
    h: Math.round(h),
    s: Math.round(s),
    v: Math.round(v),
  };
}

export function hsvToHex(h: number, s: number, v: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const val = Math.max(0, Math.min(100, v)) / 100;

  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;

  let r = 0;
  let g = 0;
  let b = 0;

  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex(
    a.r * (1 - w) + b.r * w,
    a.g * (1 - w) + b.g * w,
    a.b * (1 - w) + b.b * w
  );
}

function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

export function applyThemeToDom(colors: TriColorValues): void {
  if (typeof document === 'undefined') return;
  const bg = normalizeHex(colors.bg, '#09090b');
  const surface = normalizeHex(colors.surface, '#111114');
  const accent = normalizeHex(colors.accent, '#f59e0b');

  const bgLum = relativeLuminance(bg);
  const surfaceLum = relativeLuminance(surface);
  const isLightBg = bgLum > 0.36;
  const isLightSurface = surfaceLum > 0.36;

  const bgRgb = hexToRgb(bg);
  const accentRgb = hexToRgb(accent);

  const rail = mixHex(bg, surface, 0.38);
  const elevated = isLightSurface ? mixHex(surface, '#0f172a', 0.06) : mixHex(surface, '#ffffff', 0.07);
  const inset = isLightSurface ? mixHex(bg, surface, 0.35) : mixHex(bg, '#000000', 0.15);

  const text = isLightBg ? '#111827' : '#fafafa';
  const textSecondary = isLightBg ? '#3f3f46' : '#d4d4d8';
  const muted = isLightBg ? '#52525b' : '#a1a1aa';
  const subtle = isLightBg ? '#71717a' : '#71717a';

  const surfaceText = isLightSurface ? '#111827' : '#fafafa';
  const surfaceMuted = isLightSurface ? '#52525b' : '#a1a1aa';

  // Ensure readable accent text over dark or light surface
  let accentFg = accent;
  if (contrastRatio(accentFg, surface) < 3.4) {
    const hsv = hexToHsv(accent);
    accentFg = isLightSurface
      ? hsvToHex(hsv.h, Math.min(100, hsv.s + 10), Math.max(25, hsv.v - 32))
      : hsvToHex(hsv.h, Math.max(20, hsv.s - 10), Math.min(98, hsv.v + 30));
  }

  // Ensure crisp readable text on solid accent buttons
  const accentText =
    contrastRatio('#09090b', accent) >= contrastRatio('#fafafa', accent) ? '#09090b' : '#fafafa';

  const accentHover =
    relativeLuminance(accent) > 0.45 ? mixHex(accent, '#000000', 0.12) : mixHex(accent, '#ffffff', 0.14);

  const border = isLightBg ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.10)';
  const borderStrong = isLightBg ? 'rgba(15, 23, 42, 0.22)' : 'rgba(255, 255, 255, 0.18)';

  const root = document.documentElement;
  root.style.colorScheme = isLightBg ? 'light' : 'dark';
  root.style.setProperty('--tv-bg', bg);
  root.style.setProperty('--tv-bg-header', `rgba(${bgRgb.r}, ${bgRgb.g}, ${bgRgb.b}, 0.94)`);
  root.style.setProperty('--tv-rail', rail);
  root.style.setProperty('--tv-surface', surface);
  root.style.setProperty('--tv-elevated', elevated);
  root.style.setProperty('--tv-inset', inset);
  root.style.setProperty('--tv-accent', accent);
  root.style.setProperty('--tv-accent-hover', accentHover);
  root.style.setProperty('--tv-accent-fg', accentFg);
  root.style.setProperty('--tv-accent-soft', `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.15)`);
  root.style.setProperty('--tv-accent-border', `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.45)`);
  root.style.setProperty('--tv-accent-text', accentText);
  root.style.setProperty('--tv-text', text);
  root.style.setProperty('--tv-text-secondary', textSecondary);
  root.style.setProperty('--tv-muted', muted);
  root.style.setProperty('--tv-subtle', subtle);
  root.style.setProperty('--tv-surface-text', surfaceText);
  root.style.setProperty('--tv-surface-muted', surfaceMuted);
  root.style.setProperty('--tv-border', border);
  root.style.setProperty('--tv-border-strong', borderStrong);
}

export function loadCustomThemes(): ThemePalette[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ThemePalette => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id: String(item.id || crypto.randomUUID()),
        name: String(item.name || 'Custom Theme').slice(0, 40),
        bg: normalizeHex(item.bg, '#09090b'),
        surface: normalizeHex(item.surface, '#111114'),
        accent: normalizeHex(item.accent, '#f59e0b'),
        builtIn: false,
      }));
  } catch {
    return [];
  }
}

export function saveCustomThemes(themes: ThemePalette[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const onlyCustom = themes.filter((t) => !t.builtIn);
    localStorage.setItem(CUSTOM_THEMES_STORAGE_KEY, JSON.stringify(onlyCustom));
  } catch {
    // Ignore storage quota errors
  }
}

export interface StoredActiveTheme {
  activeId: string | null;
  colors: TriColorValues;
}

export function loadActiveTheme(): StoredActiveTheme {
  const fallback: StoredActiveTheme = {
    activeId: BUILT_IN_THEMES[0].id,
    colors: {
      bg: BUILT_IN_THEMES[0].bg,
      surface: BUILT_IN_THEMES[0].surface,
      accent: BUILT_IN_THEMES[0].accent,
    },
  };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(ACTIVE_THEME_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredActiveTheme>;
    if (!parsed?.colors) return fallback;
    return {
      activeId: typeof parsed.activeId === 'string' ? parsed.activeId : null,
      colors: {
        bg: normalizeHex(parsed.colors.bg, fallback.colors.bg),
        surface: normalizeHex(parsed.colors.surface, fallback.colors.surface),
        accent: normalizeHex(parsed.colors.accent, fallback.colors.accent),
      },
    };
  } catch {
    return fallback;
  }
}

export function saveActiveTheme(state: StoredActiveTheme): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ACTIVE_THEME_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}
