import { Menu, Zap } from 'lucide-react';
import { Screen } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  currentScreen: Screen;
  onTitleClick: () => void;
  onFetcherClick: () => void;
  onMenuClick: () => void;
}

export function TopBar({
  currentScreen,
  onTitleClick,
  onFetcherClick,
  onMenuClick,
}: TopBarProps) {
  const isFetcher = currentScreen === Screen.FETCHER;

  return (
    <header className="safe-top sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-4 py-2.5">
        <button
          type="button"
          onClick={onTitleClick}
          aria-label="Pokies Vault home"
          className="min-h-[44px] cursor-pointer rounded-md bg-transparent px-0.5 text-left"
        >
          <span className="vault-gradient-text text-xl font-extrabold tracking-wider sm:text-[26px]">
            POKIES VAULT
          </span>
        </button>

        <nav aria-label="Primary actions" className="flex items-center gap-2">
          <PWAInstallButton variant="compact" />

          <button
            type="button"
            onClick={onFetcherClick}
            aria-pressed={isFetcher}
            className={`vault-topbar-btn flex min-h-[44px] min-w-[44px] cursor-pointer flex-col items-center justify-center rounded-xl border px-3 py-1.5 transition-colors ${
              isFetcher
                ? 'border-[var(--cyan)] bg-[var(--ink)] text-[var(--cyan)]'
                : 'border-[var(--violet)]/70 bg-[var(--ink)] text-[var(--fg)] hover:border-[var(--cyan)]'
            }`}
          >
            <Zap className="h-4 w-4" aria-hidden="true" />
            <span className="mt-0.5 text-[9px] font-bold tracking-wider">FETCHER</span>
          </button>

          <button
            type="button"
            onClick={onMenuClick}
            aria-label="Open menu"
            className="vault-topbar-btn hidden min-h-[44px] min-w-[44px] cursor-pointer flex-col items-center justify-center rounded-xl border border-[var(--violet)]/70 bg-[var(--ink)] px-3 py-1.5 text-[var(--fg)] transition-colors hover:border-[var(--cyan)] sm:flex"
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
            <span className="mt-0.5 text-[9px] font-bold tracking-wider">MENU</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
