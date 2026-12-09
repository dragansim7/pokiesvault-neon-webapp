import { useState } from 'react';
import { AppDrawer } from './components/AppDrawer';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  AddDomainModal,
  ConfirmScanModal,
  SortFilterModal,
} from './components/SharedComponents';
import { TopBar } from './components/TopBar';
import { useVaultStore } from './hooks/useVaultStore';
import { BonusFinderScreen } from './screens/BonusFinderScreen';
import { DirectoryScreen } from './screens/DirectoryScreen';
import { DomainIntelScreen } from './screens/DomainIntelScreen';
import { FetcherScreen } from './screens/FetcherScreen';
import { Screen } from './types';

export default function App() {
  const store = useVaultStore();
  const [currentScreen, setCurrentScreen] = useState<Screen>(Screen.DIRECTORY);
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--fg)]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <TopBar
        currentScreen={currentScreen}
        onTitleClick={() => setCurrentScreen(Screen.DIRECTORY)}
        onFetcherClick={() =>
          setCurrentScreen((prev) =>
            prev === Screen.FETCHER ? Screen.DIRECTORY : Screen.FETCHER
          )
        }
        onMenuClick={() => setDrawerOpen(true)}
      />

      <OfflineIndicator />

      <main
        id="main-content"
        tabIndex={-1}
        className="pb-20 focus:outline-none sm:pb-0"
      >
        {currentScreen === Screen.DIRECTORY && (
          <DirectoryScreen
            store={store}
            onOpenIntel={() => setCurrentScreen(Screen.INTEL)}
          />
        )}
        {currentScreen === Screen.FETCHER && (
          <FetcherScreen
            store={store}
            onBackToList={() => setCurrentScreen(Screen.DIRECTORY)}
          />
        )}
        {currentScreen === Screen.INTEL && (
          <DomainIntelScreen
            store={store}
            onBackToList={() => setCurrentScreen(Screen.DIRECTORY)}
          />
        )}
        {currentScreen === Screen.BONUSES && (
          <BonusFinderScreen
            store={store}
            onBackToList={() => setCurrentScreen(Screen.DIRECTORY)}
          />
        )}
      </main>

      <MobileBottomNav
        currentScreen={currentScreen}
        onNavigate={(screen) => setCurrentScreen(screen)}
        onOpenMenu={() => setDrawerOpen(true)}
      />

      <AppDrawer
        isOpen={drawerOpen}
        currentScreen={currentScreen}
        activeThemeId={store.vaultState.themeId}
        savedAccountsCount={store.vaultState.mine.length}
        onNavigate={(screen) => setCurrentScreen(screen)}
        onThemeSelect={store.setTheme}
        onMyAccountsClick={() => {
          store.toggleMineOnly();
          setCurrentScreen(Screen.DIRECTORY);
        }}
        onAddDomainClick={() => store.setIsAddDomainOpen(true)}
        onClearDeviceClick={() => {
          store.clearAll();
          setCurrentScreen(Screen.DIRECTORY);
        }}
        onClose={() => setDrawerOpen(false)}
      />

      <AddDomainModal
        isOpen={store.isAddDomainOpen}
        onDismiss={() => store.setIsAddDomainOpen(false)}
        onAdd={store.addCustomDomain}
      />

      <SortFilterModal
        isOpen={store.isSortFilterOpen}
        currentSort={store.vaultState.sortMode}
        currentBonus={store.vaultState.bonusMode}
        mineOnly={store.vaultState.mineOnly}
        onSortSelected={store.setSortMode}
        onBonusSelected={store.setBonusMode}
        onMineOnlyToggled={store.toggleMineOnly}
        onDismiss={() => store.setIsSortFilterOpen(false)}
      />

      <ConfirmScanModal
        isOpen={store.isConfirmScanOpen}
        totalCount={store.allSites.length}
        onDismiss={() => store.setIsConfirmScanOpen(false)}
        onConfirm={() => store.startFetch(store.allSites.map((s) => s.domain))}
      />
    </div>
  );
}
