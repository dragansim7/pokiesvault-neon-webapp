import { useEffect, useState } from 'react';
import {
  Check,
  Gift,
  Home,
  Plus,
  Radar,
  Smartphone,
  Trash2,
  User,
  X,
  Zap,
} from 'lucide-react';
import { ALL_THEMES, getThemeById } from '../data/themes';
import { Screen } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface AppDrawerProps {
  isOpen: boolean;
  currentScreen: Screen;
  activeThemeId: string;
  savedAccountsCount: number;
  onNavigate: (screen: Screen) => void;
  onThemeSelect: (themeId: string) => void;
  onMyAccountsClick: () => void;
  onAddDomainClick: () => void;
  onClearDeviceClick: () => void;
  onClose: () => void;
}

const SWATCH_CLASS_BY_THEME: Record<string, string> = {
  vault: 'swatch-vault',
  'obsidian-amber': 'swatch-obsidian-amber',
  'midnight-fintech': 'swatch-midnight-fintech',
};

export function AppDrawer({
  isOpen,
  currentScreen,
  activeThemeId,
  savedAccountsCount,
  onNavigate,
  onThemeSelect,
  onMyAccountsClick,
  onAddDomainClick,
  onClearDeviceClick,
  onClose,
}: AppDrawerProps) {
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmClearOpen) {
          setConfirmClearOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, confirmClearOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-menu-title"
    >
      <button
        type="button"
        aria-label="Close menu backdrop"
        onClick={onClose}
        className="flex-1 cursor-default bg-transparent"
      />
      <aside className="safe-top safe-bottom flex h-full w-full max-w-[330px] flex-col overflow-y-auto border-l border-[var(--border)] bg-[var(--panel)] p-5 text-[var(--fg)] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <h2 id="drawer-menu-title" className="text-lg font-bold text-[var(--fg)]">
              Menu
            </h2>
            <p className="text-xs text-[var(--muted)]">Password stays on this device.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--panel2)] hover:text-[var(--fg)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Device Mode Card */}
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-[var(--violet)]/50 bg-[var(--panel2)] p-3">
          <Smartphone className="h-5 w-5 shrink-0 text-[var(--violet)]" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-[var(--violet)]">Web App · iOS &amp; Android</div>
            <div className="truncate text-[11px] text-[var(--muted)]">
              Local device storage · Direct proxy fetch
            </div>
          </div>
        </div>

        {/* GO */}
        <nav aria-label="Vault pages" className="mt-5">
          <div className="mb-2 text-[11px] font-bold tracking-wider text-[var(--cyan)]">GO</div>
          <div className="flex flex-col gap-1.5">
            <DrawerNavButton
              icon={<Home className="h-4 w-4" aria-hidden="true" />}
              title="Main list"
              subtitle="Domains and account cards"
              selected={currentScreen === Screen.DIRECTORY}
              onClick={() => {
                onNavigate(Screen.DIRECTORY);
                onClose();
              }}
            />
            <DrawerNavButton
              icon={<Zap className="h-4 w-4" aria-hidden="true" />}
              title="Fetcher"
              subtitle="Balances, share, referral, rebate"
              selected={currentScreen === Screen.FETCHER}
              onClick={() => {
                onNavigate(Screen.FETCHER);
                onClose();
              }}
            />
            <DrawerNavButton
              icon={<Radar className="h-4 w-4" aria-hidden="true" />}
              title="Domain Intel"
              subtitle="Add, remove, and check domains"
              selected={currentScreen === Screen.INTEL}
              onClick={() => {
                onNavigate(Screen.INTEL);
                onClose();
              }}
            />
            <DrawerNavButton
              icon={<Gift className="h-4 w-4" aria-hidden="true" />}
              title="Bonus Finder"
              subtitle="Signup, share, daily, birthday"
              selected={currentScreen === Screen.BONUSES}
              onClick={() => {
                onNavigate(Screen.BONUSES);
                onClose();
              }}
            />
          </div>
        </nav>

        {/* LIST */}
        <div className="mt-5">
          <div className="mb-2 text-[11px] font-bold tracking-wider text-[var(--cyan)]">LIST</div>
          <div className="flex flex-col gap-1.5">
            <DrawerNavButton
              icon={<User className="h-4 w-4" aria-hidden="true" />}
              title="My accounts"
              subtitle={`${savedAccountsCount} site${savedAccountsCount === 1 ? '' : 's'} saved`}
              onClick={() => {
                onMyAccountsClick();
                onClose();
              }}
            />
            <DrawerNavButton
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              title="Add a domain"
              subtitle="Save a site into your accounts"
              onClick={() => {
                onAddDomainClick();
                onClose();
              }}
            />
          </div>
        </div>

        {/* THEMES */}
        <div className="mt-5">
          <div className="mb-2 text-[11px] font-bold tracking-wider text-[var(--cyan)]">
            THEMES
          </div>
          <div className="flex flex-col gap-1.5">
            {ALL_THEMES.map((theme) => {
              const resolvedActiveId = getThemeById(activeThemeId).id;
              const selected = theme.id === resolvedActiveId;
              const swatchClass = SWATCH_CLASS_BY_THEME[theme.id] ?? 'swatch-vault';
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => onThemeSelect(theme.id)}
                  aria-pressed={selected}
                  className={`flex min-h-[50px] w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors ${
                    selected
                      ? 'border-[var(--border-selected)] bg-[var(--panel2)]'
                      : 'border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel2)]'
                  }`}
                >
                  <span
                    className={`h-6 w-6 shrink-0 rounded-full border border-white/15 ${swatchClass}`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`truncate text-xs font-semibold ${
                        selected ? 'text-[var(--cyan)]' : 'text-[var(--fg)]'
                      }`}
                    >
                      {theme.name}
                    </div>
                    <div className="truncate text-[11px] text-[var(--muted)]">{theme.hint}</div>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`vault-theme-check flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      selected
                        ? 'vault-theme-check-selected border-[var(--accent-primary)] bg-[var(--accent-primary)]'
                        : 'border-[var(--border)] bg-transparent'
                    }`}
                  >
                    {selected && <Check className="h-3 w-3 stroke-[3]" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* DEVICE */}
        <div className="mt-5 pb-4">
          <div className="mb-2 text-[11px] font-bold tracking-wider text-[var(--cyan)]">
            DEVICE
          </div>
          <div className="flex flex-col gap-2">
            <PWAInstallButton variant="card" onAfterTrigger={onClose} />
            <DrawerNavButton
              icon={<Trash2 className="h-4 w-4 text-[var(--dead)]" aria-hidden="true" />}
              title="Clear this device"
              subtitle="Removes local vault data & saved credentials"
              danger
              onClick={() => setConfirmClearOpen(true)}
            />
          </div>
        </div>
      </aside>

      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-clear-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--panel2)] p-5 shadow-2xl">
            <h3 id="confirm-clear-title" className="text-base font-bold text-[var(--fg)]">
              Clear vault data?
            </h3>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Clear saved sites, domain intel, visits, and the password stored on this device?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--muted)] hover:text-[var(--fg)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearOpen(false);
                  onClearDeviceClick();
                  onClose();
                }}
                className="min-h-[44px] cursor-pointer rounded-xl bg-[var(--dead)] px-4 py-2 text-sm font-bold text-[var(--ink)]"
              >
                Clear
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface DrawerNavButtonProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  selected?: boolean;
  danger?: boolean;
  onClick: () => void;
}

function DrawerNavButton({
  icon,
  title,
  subtitle,
  selected = false,
  danger = false,
  onClick,
}: DrawerNavButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={selected ? 'page' : undefined}
      className={`flex min-h-[48px] w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
        selected
          ? 'border-[var(--cyan)] bg-[var(--cyan)]/10 text-[var(--cyan)]'
          : 'border-[var(--border)] bg-[var(--panel2)] text-[var(--fg)] hover:border-[var(--cyan)]/50'
      }`}
    >
      <span className={selected ? 'text-[var(--cyan)]' : 'text-[var(--muted)]'}>{icon}</span>
      <span className="min-w-0">
        <span
          className={`block text-[13px] font-semibold ${
            danger ? 'text-[var(--dead)]' : selected ? 'text-[var(--cyan)]' : 'text-[var(--fg)]'
          }`}
        >
          {title}
        </span>
        <span className="block truncate text-[11px] text-[var(--muted)]">{subtitle}</span>
      </span>
    </button>
  );
}
