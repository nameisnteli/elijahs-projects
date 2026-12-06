import { useEffect, useRef, useState } from 'react';
import { Check, Palette, RotateCcw, Save, Trash2, X } from 'lucide-react';
import {
  BUILT_IN_THEMES,
  hexToHsv,
  hsvToHex,
  normalizeHex,
  type ThemePalette,
  type TriColorValues,
} from '../lib/theme';

interface ColorWheelEditorProps {
  label: string;
  description: string;
  hexValue: string;
  onChange: (nextHex: string) => void;
}

function ColorWheelEditor({
  label,
  description,
  hexValue,
  onChange,
}: ColorWheelEditorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  const [hsv, setHsv] = useState(() => hexToHsv(hexValue));
  const [hexDraft, setHexDraft] = useState(hexValue);

  useEffect(() => {
    const nextHsv = hexToHsv(hexValue);
    setHsv(nextHsv);
    setHexDraft(hexValue);
  }, [hexValue]);

  // Draw Hue/Saturation circular wheel at current Value (brightness)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const radius = size / 2;
    const image = ctx.createImageData(size, size);
    const data = image.data;
    const valNorm = hsv.v / 100;

    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = x - radius;
        const dy = y - radius;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const offset = (y * size + x) * 4;

        if (dist > radius) {
          data[offset + 3] = 0;
          continue;
        }

        const sat = Math.min(1, dist / radius);
        let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (angle < 0) angle += 360;

        const c = valNorm * sat;
        const xCol = c * (1 - Math.abs(((angle / 60) % 2) - 1));
        const m = valNorm - c;

        let r = 0;
        let g = 0;
        let b = 0;
        if (angle < 60) {
          r = c;
          g = xCol;
        } else if (angle < 120) {
          r = xCol;
          g = c;
        } else if (angle < 180) {
          g = c;
          b = xCol;
        } else if (angle < 240) {
          g = xCol;
          b = c;
        } else if (angle < 300) {
          r = xCol;
          b = c;
        } else {
          r = c;
          b = xCol;
        }

        data[offset] = Math.round((r + m) * 255);
        data[offset + 1] = Math.round((g + m) * 255);
        data[offset + 2] = Math.round((b + m) * 255);
        data[offset + 3] = dist > radius - 1.2 ? Math.max(0, Math.round((radius - dist) * 210)) : 255;
      }
    }

    ctx.putImageData(image, 0, 0);
  }, [hsv.v]);

  const pickWheelPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = rect.width / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.min(radius, Math.sqrt(dx * dx + dy * dy));
    let h = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
    if (h < 0) h += 360;
    const s = Math.round((dist / radius) * 100);
    const next = { h, s, v: hsv.v };
    setHsv(next);
    const nextHex = hsvToHex(next.h, next.s, next.v);
    setHexDraft(nextHex);
    onChange(nextHex);
  };

  const updateHsvField = (patch: Partial<{ h: number; s: number; v: number }>) => {
    const next = {
      h: patch.h !== undefined ? Math.max(0, Math.min(360, Math.round(patch.h))) : hsv.h,
      s: patch.s !== undefined ? Math.max(0, Math.min(100, Math.round(patch.s))) : hsv.s,
      v: patch.v !== undefined ? Math.max(0, Math.min(100, Math.round(patch.v))) : hsv.v,
    };
    setHsv(next);
    const nextHex = hsvToHex(next.h, next.s, next.v);
    setHexDraft(nextHex);
    onChange(nextHex);
  };

  // Reticle coordinates inside a 156x156 wheel
  const wheelSize = 156;
  const rMax = wheelSize / 2;
  const rad = (hsv.h * Math.PI) / 180;
  const distPx = (hsv.s / 100) * rMax;
  const markerX = rMax + Math.cos(rad) * distPx;
  const markerY = rMax + Math.sin(rad) * distPx;

  const fullBrightnessHueHex = hsvToHex(hsv.h, hsv.s, 100);

  return (
    <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-inset)] p-4 space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-[var(--tv-surface-text)]">
            {label}
          </h3>
          <p className="text-[11px] text-[var(--tv-surface-muted)]">{description}</p>
        </div>

        <label
          title="Native color picker"
          className="relative flex items-center gap-1.5 rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] px-2 py-1 cursor-pointer shrink-0"
        >
          <span
            className="w-4 h-4 rounded border border-[var(--tv-border-strong)]"
            style={{ backgroundColor: hexValue }}
          />
          <span className="font-mono text-[11px] text-[var(--tv-surface-text)] uppercase">
            {hexValue}
          </span>
          <input
            type="color"
            value={hexValue}
            onChange={(e) => {
              const nextHex = normalizeHex(e.target.value, hexValue);
              onChange(nextHex);
            }}
            className="sr-only"
          />
        </label>
      </div>

      <div className="flex justify-center py-1">
        <div
          className="relative select-none touch-none"
          style={{ width: wheelSize, height: wheelSize }}
        >
          <canvas
            ref={canvasRef}
            width={wheelSize}
            height={wheelSize}
            onPointerDown={(e) => {
              draggingRef.current = true;
              (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
              pickWheelPoint(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return;
              pickWheelPoint(e.clientX, e.clientY);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
            onPointerCancel={() => {
              draggingRef.current = false;
            }}
            className="rounded-full cursor-crosshair shadow-inner block"
            style={{ width: wheelSize, height: wheelSize }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.8)]"
            style={{
              left: markerX,
              top: markerY,
              backgroundColor: hexValue,
            }}
          />
        </div>
      </div>

      {/* Value / Brightness slider */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] font-mono text-[var(--tv-surface-muted)] tabular-nums">
          <span>Brightness (V)</span>
          <span>{hsv.v}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={hsv.v}
          onChange={(e) => updateHsvField({ v: Number(e.target.value) })}
          aria-label={`${label} brightness`}
          className="w-full h-2.5 rounded-full appearance-none cursor-pointer border border-[var(--tv-border-strong)]"
          style={{
            background: `linear-gradient(to right, #000000, ${fullBrightnessHueHex})`,
            accentColor: hexValue,
          }}
        />
      </div>

      {/* Exact Hex & H/S/V numeric values */}
      <div className="grid grid-cols-4 gap-2">
        <label className="col-span-4 sm:col-span-1 block">
          <span className="block text-[10px] font-mono text-[var(--tv-surface-muted)] mb-1">
            Hex
          </span>
          <input
            type="text"
            value={hexDraft}
            onChange={(e) => {
              const raw = e.target.value;
              setHexDraft(raw);
              if (/^#?[0-9a-f]{6}$/i.test(raw.trim())) {
                onChange(normalizeHex(raw, hexValue));
              }
            }}
            onBlur={() => setHexDraft(hexValue)}
            className="w-full rounded-md border border-[var(--tv-border)] bg-[var(--tv-surface)] px-2 py-1 font-mono text-[11px] text-[var(--tv-surface-text)] focus:border-[var(--tv-accent)] focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="block text-[10px] font-mono text-[var(--tv-surface-muted)] mb-1">
            H°
          </span>
          <input
            type="number"
            min={0}
            max={360}
            value={hsv.h}
            onChange={(e) => updateHsvField({ h: Number(e.target.value) || 0 })}
            className="w-full rounded-md border border-[var(--tv-border)] bg-[var(--tv-surface)] px-2 py-1 font-mono text-[11px] text-[var(--tv-surface-text)] tabular-nums focus:border-[var(--tv-accent)] focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="block text-[10px] font-mono text-[var(--tv-surface-muted)] mb-1">
            S%
          </span>
          <input
            type="number"
            min={0}
            max={100}
            value={hsv.s}
            onChange={(e) => updateHsvField({ s: Number(e.target.value) || 0 })}
            className="w-full rounded-md border border-[var(--tv-border)] bg-[var(--tv-surface)] px-2 py-1 font-mono text-[11px] text-[var(--tv-surface-text)] tabular-nums focus:border-[var(--tv-accent)] focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="block text-[10px] font-mono text-[var(--tv-surface-muted)] mb-1">
            V%
          </span>
          <input
            type="number"
            min={0}
            max={100}
            value={hsv.v}
            onChange={(e) => updateHsvField({ v: Number(e.target.value) || 0 })}
            className="w-full rounded-md border border-[var(--tv-border)] bg-[var(--tv-surface)] px-2 py-1 font-mono text-[11px] text-[var(--tv-surface-text)] tabular-nums focus:border-[var(--tv-accent)] focus:outline-none"
          />
        </label>
      </div>
    </div>
  );
}

interface ThemeStudioModalProps {
  activeThemeId: string | null;
  currentColors: TriColorValues;
  customThemes: ThemePalette[];
  onApplyColors: (colors: TriColorValues, themeId: string | null) => void;
  onSaveCustomTheme: (name: string, colors: TriColorValues) => void;
  onDeleteCustomTheme: (themeId: string) => void;
  onClose: () => void;
}

export function ThemeStudioModal({
  activeThemeId,
  currentColors,
  customThemes,
  onApplyColors,
  onSaveCustomTheme,
  onDeleteCustomTheme,
  onClose,
}: ThemeStudioModalProps) {
  const [draftName, setDraftName] = useState('');
  const [draftColors, setDraftColors] = useState<TriColorValues>(currentColors);

  useEffect(() => {
    setDraftColors(currentColors);
  }, [currentColors.bg, currentColors.surface, currentColors.accent]);

  const allThemes = [...BUILT_IN_THEMES, ...customThemes];

  const handleWheelChange = (role: keyof TriColorValues, nextHex: string) => {
    const next = { ...draftColors, [role]: nextHex };
    setDraftColors(next);
    onApplyColors(next, null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const label = draftName.trim() || `Custom ${customThemes.length + 1}`;
    onSaveCustomTheme(label, draftColors);
    setDraftName('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Theme Color Studio"
    >
      <div className="my-auto w-full max-w-4xl rounded-2xl border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--tv-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Palette className="w-4 h-4 text-[var(--tv-accent-fg)]" />
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--tv-surface-text)]">
                Colorway Studio
              </h2>
              <p className="text-xs text-[var(--tv-surface-muted)]">
                Pick a preset or spin the three color wheels to dial in Background, Surface, and
                Accent colors live.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close colorway studio"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-elevated)] text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[82vh] overflow-y-auto">
          {/* Presets + Saved Custom Colorways */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--tv-surface-text)]">
                Colorways ({allThemes.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  const def = BUILT_IN_THEMES[0];
                  const colors = { bg: def.bg, surface: def.surface, accent: def.accent };
                  setDraftColors(colors);
                  onApplyColors(colors, def.id);
                }}
                className="inline-flex items-center gap-1.5 text-xs text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Default</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
              {allThemes.map((theme) => {
                const isSelected = activeThemeId === theme.id;
                return (
                  <div
                    key={theme.id}
                    className={`group relative flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-all ${
                      isSelected
                        ? 'border-[var(--tv-accent)] bg-[var(--tv-accent-soft)]'
                        : 'border-[var(--tv-border)] bg-[var(--tv-inset)] hover:border-[var(--tv-border-strong)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const colors = {
                          bg: theme.bg,
                          surface: theme.surface,
                          accent: theme.accent,
                        };
                        setDraftColors(colors);
                        onApplyColors(colors, theme.id);
                      }}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span className="flex items-center -space-x-1 shrink-0">
                        <span
                          className="w-4 h-4 rounded-full border border-white/25"
                          style={{ backgroundColor: theme.bg }}
                        />
                        <span
                          className="w-4 h-4 rounded-full border border-white/25"
                          style={{ backgroundColor: theme.surface }}
                        />
                        <span
                          className="w-4 h-4 rounded-full border border-white/25"
                          style={{ backgroundColor: theme.accent }}
                        />
                      </span>
                      <span className="text-xs font-medium text-[var(--tv-surface-text)] truncate">
                        {theme.name}
                      </span>
                    </button>

                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-[var(--tv-accent-fg)] shrink-0" />
                    )}

                    {!theme.builtIn && (
                      <button
                        type="button"
                        onClick={() => onDeleteCustomTheme(theme.id)}
                        title={`Delete ${theme.name}`}
                        aria-label={`Delete ${theme.name}`}
                        className="p-1 rounded text-[var(--tv-surface-muted)] hover:text-red-400 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3 Color Wheel Pickers */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <ColorWheelEditor
              label="1. Background"
              description="Main page backdrop & top bar"
              hexValue={draftColors.bg}
              onChange={(hex) => handleWheelChange('bg', hex)}
            />
            <ColorWheelEditor
              label="2. Bins & Surface"
              description="Project cards, modals & panels"
              hexValue={draftColors.surface}
              onChange={(hex) => handleWheelChange('surface', hex)}
            />
            <ColorWheelEditor
              label="3. Accent"
              description="Buttons, highlights & active tabs"
              hexValue={draftColors.accent}
              onChange={(hex) => handleWheelChange('accent', hex)}
            />
          </div>

          {/* Save Custom 3-Color Theme */}
          <form
            onSubmit={handleSave}
            className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-inset)] p-4 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 flex-1 min-w-[220px]">
              <span className="flex items-center -space-x-1 shrink-0">
                <span
                  className="w-5 h-5 rounded-full border border-white/25"
                  style={{ backgroundColor: draftColors.bg }}
                />
                <span
                  className="w-5 h-5 rounded-full border border-white/25"
                  style={{ backgroundColor: draftColors.surface }}
                />
                <span
                  className="w-5 h-5 rounded-full border border-white/25"
                  style={{ backgroundColor: draftColors.accent }}
                />
              </span>
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Name this 3-color palette (e.g. Cyber Violet)..."
                maxLength={40}
                className="flex-1 rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] px-3 py-2 text-xs text-[var(--tv-surface-text)] placeholder:text-[var(--tv-surface-muted)] focus:border-[var(--tv-accent)] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Colorway</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] text-xs font-medium text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)] cursor-pointer"
              >
                Done
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
