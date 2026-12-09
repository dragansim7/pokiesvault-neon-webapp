import { Gift, Home, Menu, Radar, Zap } from 'lucide-react';
import { Screen } from '../types';

interface MobileBottomNavProps {
  currentScreen: Screen;
  onNavigate: (screen: Screen) => void;
  onOpenMenu: () => void;
}

export function MobileBottomNav({
  currentScreen,
  onNavigate,
  onOpenMenu,
}: MobileBottomNavProps) {
  const navItems: Array<{ screen: Screen; label: string; icon: React.ReactNode }> = [
    { screen: Screen.DIRECTORY, label: 'List', icon: <Home className="h-5 w-5" aria-hidden="true" /> },
    { screen: Screen.FETCHER, label: 'Fetcher', icon: <Zap className="h-5 w-5" aria-hidden="true" /> },
    { screen: Screen.INTEL, label: 'Intel', icon: <Radar className="h-5 w-5" aria-hidden="true" /> },
    { screen: Screen.BONUSES, label: 'Bonuses', icon: <Gift className="h-5 w-5" aria-hidden="true" /> },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur-md sm:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-5">
        {navItems.map((item) => {
          const active = currentScreen === item.screen;
          return (
            <button
              key={item.screen}
              type="button"
              onClick={() => onNavigate(item.screen)}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[56px] cursor-pointer flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-bold tracking-wide transition-colors ${
                active ? 'text-[var(--cyan)]' : 'text-[var(--muted)] hover:text-[var(--fg)]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open settings and themes menu"
          className="flex min-h-[56px] cursor-pointer flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-bold tracking-wide text-[var(--muted)] transition-colors hover:text-[var(--fg)]"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
          <span>Menu</span>
        </button>
      </div>
    </nav>
  );
}
