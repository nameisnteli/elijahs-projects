import { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { claimPasscode, loginPasscode } from '../lib/api';

interface PasscodeModalProps {
  authMode: 'env' | 'claimed' | 'unclaimed';
  onUnlocked: (token: string, nextAuthMode: 'env' | 'claimed') => void;
  onClose: () => void;
}

export function PasscodeModal({ authMode, onUnlocked, onClose }: PasscodeModalProps) {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isClaimFlow = authMode === 'unclaimed';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isClaimFlow) {
      if (passcode.trim().length < 4) {
        setError('Passcode must be at least 4 characters.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setError('Passcodes do not match.');
        return;
      }
      try {
        setSubmitting(true);
        const res = await claimPasscode(passcode);
        onUnlocked(res.token, res.authMode);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save studio passcode.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    try {
      setSubmitting(true);
      const res = await loginPasscode(passcode);
      onUnlocked(res.token, res.authMode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect passcode.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Unlock Studio Upload"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--tv-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-[var(--tv-accent-fg)]" />
            <h2 className="font-display text-base font-bold text-[var(--tv-surface-text)]">
              {isClaimFlow ? 'Set Studio Upload Passcode' : 'Unlock Studio Upload'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close passcode prompt"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-elevated)] text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-xs leading-relaxed text-[var(--tv-surface-muted)]">
            {isClaimFlow
              ? 'No ADMIN_PASSCODE environment secret is set yet. Create your studio passcode now—it stays remembered in a secure session cookie.'
              : 'Enter your studio passcode once to unlock uploads, version bins, and favorites. Your session stays remembered in a secure cookie.'}
          </p>

          <div>
            <label className="block text-xs font-medium text-[var(--tv-surface-text)] mb-1.5">
              {isClaimFlow ? 'Choose Studio Passcode' : 'Studio Passcode'}
            </label>
            <input
              type="password"
              autoFocus
              required
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Enter passcode"
              className="w-full rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-3.5 py-2.5 text-sm text-[var(--tv-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
            />
          </div>

          {isClaimFlow && (
            <div>
              <label className="block text-xs font-medium text-[var(--tv-surface-text)] mb-1.5">
                Confirm Passcode
              </label>
              <input
                type="password"
                required
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Re-enter passcode"
                className="w-full rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-3.5 py-2.5 text-sm text-[var(--tv-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[var(--tv-border-strong)] text-xs font-medium text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Verifying...' : isClaimFlow ? 'Save & Unlock' : 'Unlock & Remember'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
