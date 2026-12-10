import { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
  onAfterTrigger?: () => void;
}

export function PWAInstallButton({
  variant = 'compact',
  onAfterTrigger,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      onAfterTrigger?.();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'card' ? (
        <button
          type="button"
          onClick={handleClick}
          className="flex min-h-[48px] w-full cursor-pointer items-center gap-3 rounded-xl border border-[var(--cyan)]/50 bg-[var(--cyan)]/10 px-3 py-2.5 text-left transition-colors hover:border-[var(--cyan)] hover:bg-[var(--cyan)]/15"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--cyan)]/20 text-[var(--cyan)]">
            <Download className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-bold text-[var(--cyan)]">
              Install Pokies Vault
            </span>
            <span className="block truncate text-[11px] text-[var(--muted)]">
              {isInstallable
                ? 'One-tap install to your home screen'
                : isIOS
                  ? 'Add to iPhone or iPad Home Screen'
                  : 'Add to Home Screen for iOS & Android'}
            </span>
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          aria-label="Install Pokies Vault app"
          className="vault-topbar-btn flex min-h-[44px] min-w-[44px] cursor-pointer flex-col items-center justify-center rounded-xl border border-[var(--cyan)]/60 bg-[var(--ink)] px-2.5 py-1.5 text-[var(--cyan)] transition-colors hover:border-[var(--cyan)] hover:bg-[var(--cyan)]/10"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span className="mt-0.5 text-[9px] font-bold tracking-wider">INSTALL</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-xs sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
        >
          <button
            type="button"
            aria-label="Close install instructions backdrop"
            onClick={() => setShowGuide(false)}
            className="fixed inset-0 cursor-default bg-transparent"
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--cyan)]/15 text-[var(--cyan)]">
                  <Smartphone className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 id="install-guide-title" className="text-base font-bold text-[var(--fg)]">
                    Add Pokies Vault to Home Screen
                  </h2>
                  <p className="text-xs text-[var(--muted)]">
                    Full-screen web app — no app store or APK needed.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--panel2)] hover:text-[var(--fg)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {isIOS || !isAndroid ? (
              <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--panel2)] p-3.5">
                <div className="text-[11px] font-bold tracking-wider text-[var(--cyan)] uppercase">
                  iPhone &amp; iPad (Safari)
                </div>
                <ol className="mt-2.5 space-y-2.5 text-xs leading-relaxed text-[var(--fg)]">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--cyan)]/20 text-[11px] font-bold text-[var(--cyan)]">
                      1
                    </span>
                    <span className="inline-flex flex-wrap items-center gap-1">
                      Tap the <Share className="inline h-3.5 w-3.5 text-[var(--cyan)]" aria-hidden="true" />{' '}
                      <strong>Share</strong> button in Safari&apos;s toolbar.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--cyan)]/20 text-[11px] font-bold text-[var(--cyan)]">
                      2
                    </span>
                    <span className="inline-flex flex-wrap items-center gap-1">
                      Scroll and tap{' '}
                      <PlusSquare className="inline h-3.5 w-3.5 text-[var(--cyan)]" aria-hidden="true" />{' '}
                      <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--cyan)]/20 text-[11px] font-bold text-[var(--cyan)]">
                      3
                    </span>
                    <span>
                      Tap <strong>Add</strong> to launch Pokies Vault like a native app.
                    </span>
                  </li>
                </ol>
              </div>
            ) : null}

            {!isIOS ? (
              <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--panel2)] p-3.5">
                <div className="text-[11px] font-bold tracking-wider text-[var(--live)] uppercase">
                  Android &amp; Desktop (Chrome / Edge)
                </div>
                <ol className="mt-2.5 space-y-2 text-xs leading-relaxed text-[var(--fg)]">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--live)]/20 text-[11px] font-bold text-[var(--live)]">
                      1
                    </span>
                    <span>
                      Open the browser menu (<strong>⋮</strong>) or install icon in the address bar.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--live)]/20 text-[11px] font-bold text-[var(--live)]">
                      2
                    </span>
                    <span>
                      Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                    </span>
                  </li>
                </ol>
              </div>
            ) : null}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="vault-gradient-bg min-h-[44px] cursor-pointer rounded-xl px-5 py-2 text-sm font-bold text-[var(--ink)]"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
