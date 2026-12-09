import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getThemeById } from '../data/themes';
import {
  checkSingleSiteStatus,
  clearServerMerchantCache,
  fetchBulkStatuses,
  fetchCasinoAccountApi,
  fetchEgressIp,
  loadPublicPromotionsApi,
} from '../api/vaultApi';
import {
  clearDirectMerchantCache,
  fetchBrowserEgressIp,
  fetchCasinoAccountDirect,
  getDirectMerchantCacheCount,
  loadPublicPromotionsDirect,
} from '../api/directClient';
import {
  AccountResult,
  BonusFinderFilters,
  BonusKind,
  BonusLoadFailure,
  BonusMode,
  BonusSlot,
  BonusSort,
  CatalogSite,
  DomainCheck,
  DomainLoginHint,
  EgressIpInfo,
  FallbackCred,
  FetchTransportMode,
  ManualCheckFlag,
  PublicBonus,
  SiteGroup,
  SiteStatus,
  SortMode,
  VaultState,
  ViewMode,
  WorkerBatchTelemetry,
  WorkerPhase,
  WorkerStatus,
} from '../types';
import {
  computeFetchDiffs,
  isPublicDomain,
  normalizeDomain,
  parseBulkDomains,
} from '../utils/vaultLogic';
import { mergeAccountResults } from '../utils/cacheUtils';
import { IntelStatusFilter, purgeDomainsFromVault } from '../utils/domainState';
import {
  classifyPhoneFormat,
  DEFAULT_WORKER_COOLDOWN_JITTER_MS,
  DEFAULT_WORKER_COOLDOWN_MIN_MS,
  getDomainLoginHint,
  orderCredentialSlots,
  partitionManualCheckDomains,
} from '../utils/fetchReliability';
import {
  BONUS_CIRCUIT_BREAKER_THRESHOLD,
  BONUS_WORKER_COOLDOWN_JITTER_MS,
  BONUS_WORKER_COOLDOWN_MIN_MS,
  BONUS_WORKER_COUNT,
  formatBonusFailureShort,
  isThrottleLikeBonusError,
  partitionBonusLoadDomains,
} from '../utils/bonusReliability';

const STORAGE_KEY_VAULT = 'pokies_vault_state_v1';
const STORAGE_KEY_INTEL = 'pokies_vault_intel_v1';
const STORAGE_KEY_BONUSES = 'pokies_vault_bonuses_v1';
const STORAGE_KEY_BONUS_META = 'pokies_vault_bonus_meta_v1';
const STORAGE_KEY_LOGIN_HINTS = 'pokies_vault_login_hints_v1';
const STORAGE_KEY_MANUAL_CHECK = 'pokies_vault_manual_check_v1';
const STORAGE_KEY_TRANSPORT = 'pokies_vault_transport_v1';

const DEFAULT_FALLBACKS: FallbackCred[] = [
  { phone: '', password: '' },
  { phone: '', password: '' },
  { phone: '', password: '' },
];

const DEFAULT_VAULT_STATE: VaultState = {
  visited: [],
  mine: [],
  custom: [],
  phone: '',
  password: '',
  fallbacks: DEFAULT_FALLBACKS,
  lastFetch: null,
  viewMode: ViewMode.GROUPS,
  notVisited: false,
  wallets: false,
  mineOnly: false,
  sortMode: SortMode.DEFAULT,
  bonusMode: BonusMode.NONE,
  themeId: 'vault',
};

const DEFAULT_BONUS_FILTERS: BonusFinderFilters = {
  slots: [],
  focusSlot: null,
  kind: BonusKind.ANY,
  amountMin: '',
  amountMax: '',
  rollMin: '',
  rollMax: '',
  maxMin: '',
  maxMax: '',
  sort: BonusSort.LIST,
};

function makeInitialWorkers(): WorkerStatus[] {
  return [1, 2].map((workerId) => ({
    workerId,
    phase: WorkerPhase.IDLE,
    currentHost: '—',
    hostStartedAtMs: 0,
    hostElapsedMs: 0,
    lastHostPingMs: 0,
  }));
}

function makeInitialTelemetry(): WorkerBatchTelemetry {
  return {
    doneCount: 0,
    totalCount: 0,
    queueCount: 0,
    avgPingMs: 0,
    speedHostsPerSec: 0,
    elapsedMs: 0,
    workers: makeInitialWorkers(),
  };
}

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJsonStorage(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function useVaultStore() {
  const [vaultState, setVaultState] = useState<VaultState>(() => {
    const saved = loadJsonStorage<Partial<VaultState>>(STORAGE_KEY_VAULT, {});
    const fallbacks = Array.isArray(saved.fallbacks)
      ? [0, 1, 2].map((i) => saved.fallbacks?.[i] ?? { phone: '', password: '' })
      : DEFAULT_FALLBACKS;
    return {
      ...DEFAULT_VAULT_STATE,
      ...saved,
      fallbacks,
    };
  });

  const [intelChecks, setIntelChecks] = useState<Record<string, DomainCheck>>(() =>
    loadJsonStorage<Record<string, DomainCheck>>(STORAGE_KEY_INTEL, {})
  );
  const [bonusCache, setBonusCache] = useState<Record<string, PublicBonus[]>>(() =>
    loadJsonStorage<Record<string, PublicBonus[]>>(STORAGE_KEY_BONUSES, {})
  );
  const [bonusMeta, setBonusMeta] = useState<Record<string, number>>(() =>
    loadJsonStorage<Record<string, number>>(STORAGE_KEY_BONUS_META, {})
  );
  const [loginHints, setLoginHints] = useState<Record<string, DomainLoginHint>>(() =>
    loadJsonStorage<Record<string, DomainLoginHint>>(STORAGE_KEY_LOGIN_HINTS, {})
  );
  const [manualCheckDomains, setManualCheckDomains] = useState<Record<string, ManualCheckFlag>>(
    () => loadJsonStorage<Record<string, ManualCheckFlag>>(STORAGE_KEY_MANUAL_CHECK, {})
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [siteStatuses, setSiteStatuses] = useState<Record<string, SiteStatus>>(() => {
    const initial: Record<string, SiteStatus> = {};
    const savedIntel = loadJsonStorage<Record<string, DomainCheck>>(STORAGE_KEY_INTEL, {});
    for (const [domain, check] of Object.entries(savedIntel)) {
      initial[domain] = check.status;
    }
    return initial;
  });

  // Fetcher state
  const [isFetching, setIsFetching] = useState(false);
  const [fetchProgressDone, setFetchProgressDone] = useState(0);
  const [fetchProgressTotal, setFetchProgressTotal] = useState(0);
  const [fetchStatusMessage, setFetchStatusMessage] = useState(
    'Enter the phone number and password you use on these sites.'
  );
  const [currentFetchRows, setCurrentFetchRows] = useState<AccountResult[]>(
    () => vaultState.lastFetch?.rows ?? []
  );
  const [fetchDiffs, setFetchDiffs] = useState<string[]>([]);
  const [showRejectedSites, setShowRejectedSites] = useState(false);
  const [workerTelemetry, setWorkerTelemetry] = useState<WorkerBatchTelemetry>(() =>
    makeInitialTelemetry()
  );

  const [transportMode, setTransportModeState] = useState<FetchTransportMode>(() => {
    const saved = loadJsonStorage<string>(STORAGE_KEY_TRANSPORT, 'direct');
    return saved === 'server' ? 'server' : 'direct';
  });

  // Egress IP & cache
  const [egressIpInfo, setEgressIpInfo] = useState<EgressIpInfo>({
    ip: '',
    isp: '',
    asn: '',
    countryCode: '',
    city: '',
    pingMs: 0,
    activeMask: 'Direct browser (This device)',
    isCloudOrHosting: false,
    isLoading: true,
  });
  const [merchantCacheCount, setMerchantCacheCount] = useState<number>(() =>
    getDirectMerchantCacheCount()
  );

  // Domain Intel UI state
  const [selectedIntelDomains, setSelectedIntelDomains] = useState<string[]>([]);
  const [intelFilter, setIntelFilter] = useState('');
  const [intelStatusFilter, setIntelStatusFilterState] = useState<IntelStatusFilter>(null);
  const [isIntelChecking, setIsIntelChecking] = useState(false);
  const [intelProgressDone, setIntelProgressDone] = useState(0);
  const [intelProgressTotal, setIntelProgressTotal] = useState(0);
  const [intelNote, setIntelNote] = useState('');
  const [intelError, setIntelError] = useState('');

  // Bonus Finder UI state
  const [bonusQuery, setBonusQuery] = useState('');
  const [bonusFilters, setBonusFilters] = useState<BonusFinderFilters>(DEFAULT_BONUS_FILTERS);
  const [bonusPage, setBonusPage] = useState(0);
  const [isBonusLoading, setIsBonusLoading] = useState(false);
  const [bonusProgressDone, setBonusProgressDone] = useState(0);
  const [bonusProgressTotal, setBonusProgressTotal] = useState(0);
  const [bonusStatusMessage, setBonusStatusMessage] = useState(
    'Same domains as the main list. Load bonuses to fill the cards.'
  );
  const [bonusFailures, setBonusFailures] = useState<Record<string, BonusLoadFailure>>({});
  const [bonusPausedByCooldown, setBonusPausedByCooldown] = useState(false);

  // Modals
  const [isAddDomainOpen, setIsAddDomainOpen] = useState(false);
  const [isSortFilterOpen, setIsSortFilterOpen] = useState(false);
  const [isConfirmScanOpen, setIsConfirmScanOpen] = useState(false);

  // Abort controllers for long-running jobs
  const fetchAbortRef = useRef<AbortController | null>(null);
  const intelAbortRef = useRef<AbortController | null>(null);
  const bonusAbortRef = useRef<AbortController | null>(null);
  const currentFetchRowsRef = useRef<AccountResult[]>(currentFetchRows);
  currentFetchRowsRef.current = currentFetchRows;
  const vaultStateRef = useRef<VaultState>(vaultState);
  vaultStateRef.current = vaultState;
  const intelChecksRef = useRef<Record<string, DomainCheck>>(intelChecks);
  intelChecksRef.current = intelChecks;
  const siteStatusesRef = useRef<Record<string, SiteStatus>>(siteStatuses);
  siteStatusesRef.current = siteStatuses;
  const activeBatchRowsRef = useRef<AccountResult[]>([]);
  const bonusCacheRef = useRef<Record<string, PublicBonus[]>>(bonusCache);
  bonusCacheRef.current = bonusCache;
  const bonusMetaRef = useRef<Record<string, number>>(bonusMeta);
  bonusMetaRef.current = bonusMeta;
  const loginHintsRef = useRef<Record<string, DomainLoginHint>>(loginHints);
  loginHintsRef.current = loginHints;
  const manualCheckDomainsRef = useRef<Record<string, ManualCheckFlag>>(manualCheckDomains);
  manualCheckDomainsRef.current = manualCheckDomains;
  const transportModeRef = useRef<FetchTransportMode>(transportMode);
  transportModeRef.current = transportMode;

  // Apply CSS custom properties whenever theme changes
  useEffect(() => {
    const theme = getThemeById(vaultState.themeId);
    const root = document.documentElement.style;
    root.setProperty('--bg', theme.bg);
    root.setProperty('--panel', theme.panel);
    root.setProperty('--panel2', theme.panel2);
    root.setProperty('--fg', theme.fg);
    root.setProperty('--muted', theme.muted);
    root.setProperty('--faint', theme.faint);
    root.setProperty('--cyan', theme.cyan);
    root.setProperty('--violet', theme.violet);
    root.setProperty('--pink', theme.pink);
    root.setProperty('--ink', theme.ink);
    root.setProperty('--live', theme.live);
    root.setProperty('--slow', theme.slow);
    root.setProperty('--dead', theme.dead);
    root.setProperty('--border', theme.border);
    const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.content = theme.bg;
    }
  }, [vaultState.themeId]);

  // Persist vault state
  useEffect(() => {
    saveJsonStorage(STORAGE_KEY_VAULT, vaultState);
  }, [vaultState]);

  useEffect(() => {
    saveJsonStorage(STORAGE_KEY_INTEL, intelChecks);
  }, [intelChecks]);

  // Debounce potentially large bonus cache writes so bulk 1,000+ domain loads don't block the UI thread
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveJsonStorage(STORAGE_KEY_BONUSES, bonusCache);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [bonusCache]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveJsonStorage(STORAGE_KEY_BONUS_META, bonusMeta);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [bonusMeta]);

  useEffect(() => {
    saveJsonStorage(STORAGE_KEY_LOGIN_HINTS, loginHints);
  }, [loginHints]);

  useEffect(() => {
    saveJsonStorage(STORAGE_KEY_MANUAL_CHECK, manualCheckDomains);
  }, [manualCheckDomains]);

  useEffect(() => {
    saveJsonStorage(STORAGE_KEY_TRANSPORT, transportMode);
  }, [transportMode]);

  // Initial bulk status feed
  useEffect(() => {
    let active = true;
    fetchBulkStatuses().then((bulk) => {
      if (!active || Object.keys(bulk).length === 0) return;
      setSiteStatuses((prev) => ({ ...prev, ...bulk }));
    });
    return () => {
      active = false;
    };
  }, []);

  // Resolve egress IP for the active transport mode (device direct IP vs server proxy IP)
  useEffect(() => {
    let active = true;
    setEgressIpInfo((prev) => ({ ...prev, isLoading: true, error: undefined }));
    if (transportMode === 'direct') {
      fetchBrowserEgressIp().then((info) => {
        if (!active) return;
        setEgressIpInfo(info);
        setMerchantCacheCount(getDirectMerchantCacheCount());
      });
    } else {
      fetchEgressIp().then(({ info, merchantCacheCount: count }) => {
        if (!active) return;
        setEgressIpInfo(info);
        setMerchantCacheCount(count);
      });
    }
    return () => {
      active = false;
    };
  }, [transportMode]);

  const allSites = useMemo<CatalogSite[]>(() => {
    const seen = new Set<string>();
    const list: CatalogSite[] = [];
    for (const site of vaultState.custom) {
      const normalized = normalizeDomain(site.domain);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      list.push(normalized === site.domain ? site : { ...site, domain: normalized });
    }
    return list;
  }, [vaultState.custom]);

  const setTransportMode = useCallback((mode: FetchTransportMode) => {
    setTransportModeState(mode);
  }, []);

  const refreshEgressIp = useCallback(async () => {
    setEgressIpInfo((prev) => ({ ...prev, isLoading: true, error: undefined }));
    if (transportModeRef.current === 'direct') {
      const info = await fetchBrowserEgressIp();
      setEgressIpInfo(info);
      setMerchantCacheCount(getDirectMerchantCacheCount());
    } else {
      const { info, merchantCacheCount: count } = await fetchEgressIp(true);
      setEgressIpInfo(info);
      setMerchantCacheCount(count);
    }
  }, []);

  const clearMerchantCache = useCallback(async () => {
    clearDirectMerchantCache();
    const count = await clearServerMerchantCache();
    setMerchantCacheCount(count);
  }, []);

  const setTheme = useCallback((themeId: string) => {
    setVaultState((prev) => ({ ...prev, themeId }));
  }, []);

  const toggleNotVisited = useCallback(() => {
    setVaultState((prev) => ({ ...prev, notVisited: !prev.notVisited }));
  }, []);

  const toggleWallets = useCallback(() => {
    setVaultState((prev) => ({ ...prev, wallets: !prev.wallets }));
  }, []);

  const toggleMineOnly = useCallback(() => {
    setVaultState((prev) => ({ ...prev, mineOnly: !prev.mineOnly }));
  }, []);

  const cycleViewMode = useCallback(() => {
    setVaultState((prev) => {
      const next =
        prev.viewMode === ViewMode.GROUPS
          ? ViewMode.ONE
          : prev.viewMode === ViewMode.ONE
            ? ViewMode.TWO
            : ViewMode.GROUPS;
      return { ...prev, viewMode: next };
    });
  }, []);

  const setSortMode = useCallback((sortMode: SortMode) => {
    setVaultState((prev) => ({ ...prev, sortMode }));
  }, []);

  const setBonusMode = useCallback((bonusMode: BonusMode) => {
    setVaultState((prev) => ({ ...prev, bonusMode }));
  }, []);

  const markVisited = useCallback((domain: string) => {
    setVaultState((prev) => {
      if (prev.visited.includes(domain)) return prev;
      return { ...prev, visited: [...prev.visited, domain] };
    });
  }, []);

  const toggleMine = useCallback((domain: string) => {
    setVaultState((prev) => {
      const exists = prev.mine.includes(domain);
      return {
        ...prev,
        mine: exists ? prev.mine.filter((d) => d !== domain) : [...prev.mine, domain],
      };
    });
  }, []);

  const rememberAccount = useCallback((rawDomain: string) => {
    const domain = normalizeDomain(rawDomain);
    if (!isPublicDomain(domain)) return;
    setVaultState((prev) => {
      const hasCustom = prev.custom.some((s) => normalizeDomain(s.domain) === domain);
      const hasMine = prev.mine.includes(domain);
      if (hasCustom && hasMine) return prev;
      return {
        ...prev,
        custom: hasCustom
          ? prev.custom
          : [{ domain, group: SiteGroup.CUSTOM, addedAt: 'Now' }, ...prev.custom],
        mine: hasMine ? prev.mine : [...prev.mine, domain],
      };
    });
  }, []);

  const addCustomDomain = useCallback(
    (raw: string): string | null => {
      const domain = normalizeDomain(raw);
      if (!isPublicDomain(domain)) {
        return 'Enter a valid domain like 9au.com';
      }
      setVaultState((prev) => {
        const existsInCustom = prev.custom.some(
          (s) => normalizeDomain(s.domain) === domain
        );
        const nextMine = prev.mine.includes(domain) ? prev.mine : [...prev.mine, domain];
        if (existsInCustom) {
          return { ...prev, mine: nextMine };
        }
        return {
          ...prev,
          custom: [{ domain, group: SiteGroup.CUSTOM, addedAt: 'Now' }, ...prev.custom],
          mine: nextMine,
        };
      });
      setIsAddDomainOpen(false);
      return null;
    },
    []
  );

  const updateCredentials = useCallback((phone: string, password: string) => {
    setVaultState((prev) => ({ ...prev, phone, password }));
  }, []);

  const updateFallback = useCallback((index: number, phone: string, password: string) => {
    setVaultState((prev) => {
      const next = [...prev.fallbacks];
      if (index >= 0 && index < next.length) {
        next[index] = { phone, password };
      }
      return { ...prev, fallbacks: next };
    });
  }, []);

  const clearManualCheckDomain = useCallback((domain: string) => {
    const key = normalizeDomain(domain);
    if (!key) return;
    setManualCheckDomains((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const clearAllManualCheckDomains = useCallback(() => {
    setManualCheckDomains({});
  }, []);

  const clearAll = useCallback(() => {
    fetchAbortRef.current?.abort();
    intelAbortRef.current?.abort();
    bonusAbortRef.current?.abort();
    try {
      window.localStorage.removeItem(STORAGE_KEY_VAULT);
      window.localStorage.removeItem(STORAGE_KEY_INTEL);
      window.localStorage.removeItem(STORAGE_KEY_BONUSES);
      window.localStorage.removeItem(STORAGE_KEY_BONUS_META);
      window.localStorage.removeItem(STORAGE_KEY_LOGIN_HINTS);
      window.localStorage.removeItem(STORAGE_KEY_MANUAL_CHECK);
    } catch {
      // ignore
    }
    activeBatchRowsRef.current = [];
    setVaultState(DEFAULT_VAULT_STATE);
    setSiteStatuses({});
    setCurrentFetchRows([]);
    setFetchDiffs([]);
    setIntelChecks({});
    setSelectedIntelDomains([]);
    setIntelStatusFilterState(null);
    setBonusCache({});
    setBonusMeta({});
    setBonusFailures({});
    setBonusPausedByCooldown(false);
    setLoginHints({});
    setManualCheckDomains({});
    setWorkerTelemetry(makeInitialTelemetry());
    setFetchStatusMessage('Enter the phone number and password you use on these sites.');
  }, []);

  // Account Fetcher (2 moderated workers + per-site login hints + CAPTCHA/WAF auto-skip)
  const startFetch = useCallback(
    async (domainsToFetch: string[], options?: { bypassManualSkip?: boolean }) => {
      const creds: Array<{ slot: number; phone: string; password: string }> = [];
      const seenCred = new Set<string>();
      const pushCred = (slot: number, p: string, pw: string) => {
        const pt = p.trim();
        if (!pt || !pw) return;
        const k = `${pt}::${pw}`;
        if (!seenCred.has(k)) {
          seenCred.add(k);
          creds.push({ slot, phone: pt, password: pw });
        }
      };
      pushCred(0, vaultState.phone, vaultState.password);
      vaultState.fallbacks.forEach((fb, idx) => {
        pushCred(idx + 1, fb.phone, fb.password);
      });

      if (creds.length === 0) {
        setFetchStatusMessage('Enter your phone number and password before fetching.');
        return;
      }

      const uniqueDomains = Array.from(
        new Set(domainsToFetch.map(normalizeDomain).filter(isPublicDomain))
      );
      if (uniqueDomains.length === 0) {
        setFetchStatusMessage(
          'No sites to check. Save accounts from the list, add a domain, or scan.'
        );
        return;
      }

      const bypassManualSkip = Boolean(options?.bypassManualSkip || uniqueDomains.length === 1);
      const { toFetch, skippedManual } = partitionManualCheckDomains(
        uniqueDomains,
        manualCheckDomainsRef.current,
        bypassManualSkip
      );

      if (toFetch.length === 0) {
        setFetchStatusMessage(
          `All ${skippedManual.length} site${skippedManual.length === 1 ? '' : 's'} flagged for manual check (CAPTCHA / WAF). Open them below or re-enable to retry.`
        );
        return;
      }

      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      const batchStartMs = Date.now();
      const workerStates: WorkerStatus[] = makeInitialWorkers();
      const collected: AccountResult[] = [];
      activeBatchRowsRef.current = collected;
      const hostPings: number[] = [];
      const queue = [...toFetch];
      const previousRows = vaultState.lastFetch?.rows ?? currentFetchRowsRef.current;

      const buildSnapshot = (nowMs: number): WorkerBatchTelemetry => {
        const elapsed = Math.max(1, nowMs - batchStartMs);
        const done = collected.length;
        const avgPing =
          hostPings.length > 0
            ? Math.round(hostPings.reduce((a, b) => a + b, 0) / hostPings.length)
            : 0;
        const remaining = Math.max(0, toFetch.length - done);
        const speed = elapsed >= 100 && done > 0 ? (done * 1000) / elapsed : 0;
        const liveWorkers = workerStates.map((w) => ({
          ...w,
          hostElapsedMs:
            w.phase !== WorkerPhase.IDLE && w.phase !== WorkerPhase.DONE && w.hostStartedAtMs > 0
              ? Math.max(0, nowMs - w.hostStartedAtMs)
              : w.hostElapsedMs,
        }));
        return {
          doneCount: done,
          totalCount: toFetch.length,
          queueCount: remaining,
          avgPingMs: avgPing,
          speedHostsPerSec: speed,
          elapsedMs: elapsed,
          workers: liveWorkers,
        };
      };

      const skippedBanner =
        skippedManual.length > 0
          ? ` (${skippedManual.length} manual-check site${skippedManual.length === 1 ? '' : 's'} auto-skipped)`
          : '';

      setIsFetching(true);
      setFetchProgressDone(0);
      setFetchProgressTotal(toFetch.length);
      setFetchStatusMessage(
        toFetch.length === 1
          ? `Checking ${toFetch[0]}…${skippedBanner}`
          : `Checking ${toFetch.length} sites…${skippedBanner}`
      );
      setFetchDiffs([]);
      setShowRejectedSites(false);
      setWorkerTelemetry(buildSnapshot(batchStartMs));

      const ticker = window.setInterval(() => {
        setWorkerTelemetry(buildSnapshot(Date.now()));
      }, 100);

      const waitWithAbort = (ms: number) =>
        new Promise<void>((resolve) => {
          if (controller.signal.aborted || ms <= 0) {
            resolve();
            return;
          }
          const timer = window.setTimeout(() => {
            controller.signal.removeEventListener('abort', onAbort);
            resolve();
          }, ms);
          const onAbort = () => {
            window.clearTimeout(timer);
            resolve();
          };
          controller.signal.addEventListener('abort', onAbort, { once: true });
        });

      const runWorker = async (workerIdx: number) => {
        await waitWithAbort(workerIdx * 250);
        while (!controller.signal.aborted) {
          const domain = queue.shift();
          if (!domain) break;

          const hostStartMs = Date.now();
          workerStates[workerIdx] = {
            workerId: workerIdx + 1,
            phase: WorkerPhase.RESOLVING,
            currentHost: domain,
            hostStartedAtMs: hostStartMs,
            hostElapsedMs: 0,
            lastHostPingMs: workerStates[workerIdx].lastHostPingMs,
          };

          let result: AccountResult = {
            ok: false,
            domain,
            code: 'other',
            message: 'No credentials',
          };

          const hint = getDomainLoginHint(domain, loginHintsRef.current);
          const orderedCreds = orderCredentialSlots(creds, hint?.credSlot);

          for (const cred of orderedCreds) {
            if (controller.signal.aborted) break;
            workerStates[workerIdx] = {
              ...workerStates[workerIdx],
              phase: WorkerPhase.AUTHENTICATING,
            };
            const preferredFormat =
              hint && cred.slot === hint.credSlot ? hint.phoneFormat : undefined;
            try {
              const {
                result: res,
                matchedPhoneFormat,
                merchantCacheCount: cacheCount,
              } =
                transportModeRef.current === 'direct'
                  ? await fetchCasinoAccountDirect(
                      domain,
                      cred.phone,
                      cred.password,
                      controller.signal,
                      preferredFormat
                    )
                  : await fetchCasinoAccountApi(
                      domain,
                      cred.phone,
                      cred.password,
                      controller.signal,
                      preferredFormat
                    );
              setMerchantCacheCount(cacheCount);
              if (res.ok) {
                rememberAccount(domain);
                const resolvedFormat = matchedPhoneFormat ?? classifyPhoneFormat(cred.phone);
                setLoginHints((prev) => ({
                  ...prev,
                  [domain]: {
                    phoneFormat: resolvedFormat,
                    credSlot: cred.slot,
                    updatedAt: Date.now(),
                  },
                }));
                if (manualCheckDomainsRef.current[domain]) {
                  setManualCheckDomains((prev) => {
                    if (!(domain in prev)) return prev;
                    const next = { ...prev };
                    delete next[domain];
                    return next;
                  });
                }
                result = res;
                break;
              } else {
                result = res;
                if (res.code === 'captcha') {
                  setManualCheckDomains((prev) => ({
                    ...prev,
                    [domain]: {
                      reason: res.message || 'Requires manual verification',
                      flaggedAt: Date.now(),
                    },
                  }));
                }
                if (res.code !== 'invalid_login') break;
              }
            } catch (err) {
              if (err instanceof DOMException && err.name === 'AbortError') {
                return;
              }
              result = { ok: false, domain, code: 'unreachable', message: 'Could not reach site' };
              break;
            }
          }

          if (controller.signal.aborted) return;

          const hostDurationMs = Math.max(1, Date.now() - hostStartMs);
          workerStates[workerIdx] = {
            workerId: workerIdx + 1,
            phase: WorkerPhase.IDLE,
            currentHost: domain,
            hostStartedAtMs: 0,
            hostElapsedMs: hostDurationMs,
            lastHostPingMs: hostDurationMs,
          };

          const stampedResult: AccountResult = { ...result, fetchedAt: Date.now() };
          collected.push(stampedResult);
          activeBatchRowsRef.current = collected;
          hostPings.push(hostDurationMs);
          const merged = mergeAccountResults(previousRows, collected);
          setFetchProgressDone(collected.length);
          setCurrentFetchRows(merged);
          setWorkerTelemetry(buildSnapshot(Date.now()));

          if (!result.ok && result.code === 'rate_limited' && queue.length > 0) {
            workerStates[workerIdx] = {
              ...workerStates[workerIdx],
              phase: WorkerPhase.BACKOFF,
              hostStartedAtMs: Date.now(),
              hostElapsedMs: 0,
            };
            await waitWithAbort(1200);
          } else if (queue.length > 0) {
            const cooldownMs =
              DEFAULT_WORKER_COOLDOWN_MIN_MS +
              Math.floor(Math.random() * DEFAULT_WORKER_COOLDOWN_JITTER_MS);
            await waitWithAbort(cooldownMs);
          }
        }

        workerStates[workerIdx] = {
          ...workerStates[workerIdx],
          phase: WorkerPhase.DONE,
          hostStartedAtMs: 0,
        };
      };

      try {
        await Promise.all([runWorker(0), runWorker(1)]);
      } finally {
        window.clearInterval(ticker);
      }

      if (controller.signal.aborted) return;

      const finalBatchRows = [...collected].sort((a, b) => a.domain.localeCompare(b.domain));
      const mergedRows = mergeAccountResults(previousRows, finalBatchRows);
      const foundDomains = finalBatchRows.filter((r) => r.ok).map((r) => r.domain);
      activeBatchRowsRef.current = [];
      setCurrentFetchRows(mergedRows);
      setVaultState((prev) => ({
        ...prev,
        mine: Array.from(new Set([...prev.mine, ...foundDomains])),
        lastFetch: {
          timestamp: Date.now(),
          rows: mergeAccountResults(prev.lastFetch?.rows ?? [], finalBatchRows),
        },
      }));

      const diffs = computeFetchDiffs(previousRows, finalBatchRows);
      const okCount = finalBatchRows.filter((r) => r.ok).length;
      setFetchDiffs(diffs);
      setWorkerTelemetry({
        ...buildSnapshot(Date.now()),
        queueCount: 0,
        workers: workerStates.map((w) => ({ ...w, phase: WorkerPhase.DONE })),
      });
      setIsFetching(false);
      const skippedSummary =
        skippedManual.length > 0 ? ` · ${skippedManual.length} manual-check skipped` : '';
      setFetchStatusMessage(
        `Done. ${okCount} of ${finalBatchRows.length} signed in${skippedSummary}. Saved on this device.`
      );
    },
    [vaultState.phone, vaultState.password, vaultState.fallbacks, vaultState.lastFetch, rememberAccount]
  );

  const stopFetch = useCallback(() => {
    fetchAbortRef.current?.abort();
    const batchRows = [...activeBatchRowsRef.current];
    activeBatchRowsRef.current = [];
    if (batchRows.length > 0) {
      const foundDomains = batchRows.filter((r) => r.ok).map((r) => r.domain);
      const mergedDisplay = mergeAccountResults(currentFetchRowsRef.current, batchRows);
      setCurrentFetchRows(mergedDisplay);
      setVaultState((prev) => ({
        ...prev,
        mine: Array.from(new Set([...prev.mine, ...foundDomains])),
        lastFetch: {
          timestamp: Date.now(),
          rows: mergeAccountResults(prev.lastFetch?.rows ?? [], batchRows),
        },
      }));
    }
    setIsFetching(false);
    setWorkerTelemetry((prev) => ({
      ...prev,
      workers: prev.workers.map((w) => ({
        ...w,
        phase: WorkerPhase.IDLE,
        hostStartedAtMs: 0,
      })),
    }));
    const okCount = batchRows.filter((r) => r.ok).length;
    setFetchStatusMessage(
      batchRows.length > 0
        ? `Stopped. ${okCount} of ${batchRows.length} checked sites signed in and saved to your vault.`
        : 'Stopped.'
    );
  }, []);

  const viewLastFetch = useCallback(() => {
    if (vaultState.lastFetch) {
      setCurrentFetchRows(vaultState.lastFetch.rows);
      setFetchStatusMessage('Showing the last fetch saved in your vault.');
    }
  }, [vaultState.lastFetch]);

  // Domain Intel operations
  const toggleIntelDomain = useCallback((domain: string) => {
    setSelectedIntelDomains((prev) =>
      prev.includes(domain) ? prev.filter((d) => d !== domain) : [...prev, domain]
    );
  }, []);

  const toggleAllIntelDomains = useCallback((domainsToToggle: string[]) => {
    setSelectedIntelDomains((prev) => {
      const allSelected =
        domainsToToggle.length > 0 && domainsToToggle.every((d) => prev.includes(d));
      if (allSelected) {
        const drop = new Set(domainsToToggle);
        return prev.filter((d) => !drop.has(d));
      }
      return Array.from(new Set([...prev, ...domainsToToggle]));
    });
  }, []);

  const addSingleDomainIntel = useCallback(
    (raw: string): string | null => {
      const domain = normalizeDomain(raw);
      if (!isPublicDomain(domain)) {
        setIntelError('Enter a valid domain like yeah96.com');
        setIntelNote('');
        return 'Enter a valid domain';
      }
      if (allSites.some((s) => s.domain.toLowerCase() === domain)) {
        setIntelError('That domain is already in the list.');
        setIntelNote('');
        return 'Domain already in list';
      }
      setVaultState((prev) => ({
        ...prev,
        custom: [{ domain, group: SiteGroup.CUSTOM, addedAt: 'Now' }, ...prev.custom],
        mine: prev.mine.includes(domain) ? prev.mine : [...prev.mine, domain],
      }));
      setIntelError('');
      setIntelNote(`Added ${domain}. Saved on this device.`);
      return null;
    },
    [allSites]
  );

  const addBulkDomainsIntel = useCallback(
    (text: string, sourceLabel = ''): number => {
      const parsed = parseBulkDomains(text);
      if (parsed.length === 0) {
        const errSource = sourceLabel.trim() ? ` in ${sourceLabel}` : ' in file';
        setIntelError(`No valid domains found${errSource}.`);
        setIntelNote('');
        return 0;
      }
      const existing = new Set(allSites.map((s) => s.domain.toLowerCase()));
      const toAdd = parsed.filter((d) => !existing.has(d));
      if (toAdd.length > 0) {
        setVaultState((prev) => ({
          ...prev,
          custom: [
            ...toAdd.map((d) => ({ domain: d, group: SiteGroup.CUSTOM, addedAt: 'Imported' })),
            ...prev.custom,
          ],
          mine: Array.from(new Set([...prev.mine, ...toAdd])),
        }));
      }
      const suffix = sourceLabel.trim() ? ` from ${sourceLabel}` : '';
      setIntelError('');
      setIntelNote(
        `Imported ${toAdd.length} new domain${toAdd.length === 1 ? '' : 's'} (${parsed.length} total valid)${suffix}.`
      );
      return toAdd.length;
    },
    [allSites]
  );

  const setIntelStatusFilter = useCallback((next: IntelStatusFilter) => {
    setIntelStatusFilterState(next);
    setSelectedIntelDomains([]);
  }, []);

  const removeSelectedIntelDomains = useCallback(() => {
    if (selectedIntelDomains.length === 0) return;
    const removedCount = selectedIntelDomains.length;
    const purged = purgeDomainsFromVault({
      domainsToRemove: selectedIntelDomains,
      vaultState: vaultStateRef.current,
      currentFetchRows: currentFetchRowsRef.current,
      intelChecks: intelChecksRef.current,
      siteStatuses: siteStatusesRef.current,
      bonusCache: bonusCacheRef.current,
      bonusMeta: bonusMetaRef.current,
      loginHints: loginHintsRef.current,
      manualCheckDomains: manualCheckDomainsRef.current,
    });
    setVaultState(purged.vaultState);
    setCurrentFetchRows(purged.currentFetchRows);
    setIntelChecks(purged.intelChecks);
    setSiteStatuses(purged.siteStatuses);
    setBonusCache(purged.bonusCache);
    setBonusMeta(purged.bonusMeta);
    setBonusFailures((prev) => {
      const drop = new Set(selectedIntelDomains.map(normalizeDomain));
      const next: Record<string, BonusLoadFailure> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!drop.has(normalizeDomain(k))) next[k] = v;
      }
      return next;
    });
    setLoginHints(purged.loginHints);
    setManualCheckDomains(purged.manualCheckDomains);
    setSelectedIntelDomains([]);
    setIntelStatusFilterState(null);
    setIntelError('');
    setIntelNote(`Removed ${removedCount} domain${removedCount === 1 ? '' : 's'}.`);
  }, [selectedIntelDomains]);

  const runIntelCheck = useCallback(async () => {
    const allDomains = allSites.map((s) => s.domain);
    const targets =
      selectedIntelDomains.length > 0
        ? allDomains.filter((d) => selectedIntelDomains.includes(d))
        : allDomains;

    if (targets.length === 0) {
      setIntelError('No domains to check.');
      return;
    }

    intelAbortRef.current?.abort();
    const controller = new AbortController();
    intelAbortRef.current = controller;

    setIsIntelChecking(true);
    setIntelProgressDone(0);
    setIntelProgressTotal(targets.length);
    setIntelError('');
    setIntelNote(`Checking ${targets.length} domain${targets.length === 1 ? '' : 's'}…`);

    if (targets.length > 40) {
      const bulk = await fetchBulkStatuses();
      if (!controller.signal.aborted && Object.keys(bulk).length > 0) {
        const now = Date.now();
        setIntelChecks((prev) => {
          const next = { ...prev };
          for (const d of targets) {
            next[d] = { status: bulk[d] ?? SiteStatus.UNKNOWN, ms: 0, timestamp: now };
          }
          return next;
        });
        setSiteStatuses((prev) => ({ ...prev, ...bulk }));
        setIntelProgressDone(targets.length);
        setIsIntelChecking(false);
        setIntelNote(`Checked ${targets.length} domains via status feed.`);
        return;
      }
    }

    const queue = [...targets];
    let doneCount = 0;

    const worker = async () => {
      while (!controller.signal.aborted) {
        const domain = queue.shift();
        if (!domain) break;
        const { status, ms } = await checkSingleSiteStatus(domain);
        if (controller.signal.aborted) return;
        const check: DomainCheck = { status, ms, timestamp: Date.now() };
        doneCount += 1;
        setIntelChecks((prev) => ({ ...prev, [domain]: check }));
        setSiteStatuses((prev) => ({ ...prev, [domain]: status }));
        setIntelProgressDone(doneCount);
      }
    };

    await Promise.all([worker(), worker(), worker(), worker()]);

    if (!controller.signal.aborted) {
      setIsIntelChecking(false);
      setIntelNote(`Checked ${targets.length} domain${targets.length === 1 ? '' : 's'}.`);
    }
  }, [allSites, selectedIntelDomains]);

  const stopIntelCheck = useCallback(() => {
    intelAbortRef.current?.abort();
    setIsIntelChecking(false);
    setIntelNote('Stopped. Finished checks stay in the list.');
  }, []);

  // Bonus Finder operations
  const updateBonusFilters = useCallback(
    (updater: (prev: BonusFinderFilters) => BonusFinderFilters) => {
      setBonusFilters((prev) => updater(prev));
      setBonusPage(0);
    },
    []
  );

  const toggleBonusSlotFilter = useCallback((slot: BonusSlot) => {
    setBonusFilters((prev) => {
      const exists = prev.slots.includes(slot);
      return {
        ...prev,
        slots: exists ? prev.slots.filter((s) => s !== slot) : [...prev.slots, slot],
      };
    });
    setBonusPage(0);
  }, []);

  const resetBonusFilters = useCallback(() => {
    setBonusQuery('');
    setBonusFilters(DEFAULT_BONUS_FILTERS);
    setBonusPage(0);
  }, []);

  const clearBonusFailures = useCallback(() => {
    setBonusFailures({});
    setBonusPausedByCooldown(false);
  }, []);

  const loadBonuses = useCallback(async (domains: string[], options?: { force?: boolean }) => {
    const unique = Array.from(new Set(domains.map(normalizeDomain).filter(isPublicDomain)));
    if (unique.length === 0) {
      setBonusStatusMessage('No domains to load.');
      return;
    }

    const force = Boolean(options?.force);
    const skipKnownDead = !force && unique.length > 20;
    const { toFetch, skippedFresh, skippedDead } = partitionBonusLoadDomains({
      domains: unique,
      bonusMeta: bonusMetaRef.current,
      bonusCache: bonusCacheRef.current,
      intelChecks: intelChecksRef.current,
      siteStatuses: siteStatusesRef.current,
      force,
      skipKnownDead,
    });

    if (toFetch.length === 0) {
      const reasons: string[] = [];
      if (skippedFresh.length > 0) {
        reasons.push(`${skippedFresh.length} loaded within the last 30m`);
      }
      if (skippedDead.length > 0) {
        reasons.push(`${skippedDead.length} marked down`);
      }
      setBonusStatusMessage(
        `Nothing new to load (${reasons.join(' · ')}). Use Force refresh page to reload now.`
      );
      return;
    }

    bonusAbortRef.current?.abort();
    const controller = new AbortController();
    bonusAbortRef.current = controller;

    setBonusPausedByCooldown(false);
    setIsBonusLoading(true);
    setBonusProgressDone(0);
    setBonusProgressTotal(toFetch.length);

    const skipParts: string[] = [];
    if (skippedFresh.length > 0) skipParts.push(`${skippedFresh.length} fresh`);
    if (skippedDead.length > 0) skipParts.push(`${skippedDead.length} down`);
    const skipPrefix = skipParts.length > 0 ? `Skipping ${skipParts.join(', ')} · ` : '';

    setBonusStatusMessage(
      `${skipPrefix}${force ? 'Force-refreshing' : 'Loading'} public bonuses for ${toFetch.length} domain${toFetch.length === 1 ? '' : 's'} (2 paced workers)…`
    );

    const queue = [...toFetch];
    let done = 0;
    let succeeded = 0;
    let failed = 0;
    let consecutiveThrottle = 0;
    let pausedByBreaker = false;

    const waitWithAbort = (ms: number) =>
      new Promise<void>((resolve) => {
        if (controller.signal.aborted || ms <= 0) {
          resolve();
          return;
        }
        const timer = window.setTimeout(() => {
          controller.signal.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        const onAbort = () => {
          window.clearTimeout(timer);
          resolve();
        };
        controller.signal.addEventListener('abort', onAbort, { once: true });
      });

    const worker = async (workerIdx: number) => {
      await waitWithAbort(workerIdx * 250);
      while (!controller.signal.aborted) {
        const domain = queue.shift();
        if (!domain) break;
        try {
          const res =
            transportModeRef.current === 'direct'
              ? await loadPublicPromotionsDirect(domain, controller.signal)
              : await loadPublicPromotionsApi(domain, controller.signal, { force });
          if (controller.signal.aborted) return;
          done += 1;
          if (res.ok) {
            succeeded += 1;
            consecutiveThrottle = 0;
            const stamp = res.fetchedAt > 0 ? res.fetchedAt : Date.now();
            setBonusCache((prev) => ({ ...prev, [domain]: res.bonuses }));
            setBonusMeta((prev) => ({ ...prev, [domain]: stamp }));
            setBonusFailures((prev) => {
              if (!(domain in prev)) return prev;
              const next = { ...prev };
              delete next[domain];
              return next;
            });
          } else {
            failed += 1;
            const code = res.errorCode ?? 'other';
            const message = res.errorMessage || formatBonusFailureShort(code);
            setBonusFailures((prev) => ({
              ...prev,
              [domain]: { code, message, at: Date.now() },
            }));
            if (isThrottleLikeBonusError(code)) {
              consecutiveThrottle += 1;
              if (consecutiveThrottle >= BONUS_CIRCUIT_BREAKER_THRESHOLD) {
                pausedByBreaker = true;
                controller.abort();
                return;
              }
            } else {
              consecutiveThrottle = 0;
            }
          }
          setBonusProgressDone(done);
          if (res.merchantCacheCount > 0) {
            setMerchantCacheCount(res.merchantCacheCount);
          }

          if (!res.ok && res.errorCode === 'rate_limited' && queue.length > 0) {
            await waitWithAbort(2000);
          } else if (queue.length > 0 && !res.cached) {
            const cooldownMs =
              BONUS_WORKER_COOLDOWN_MIN_MS +
              Math.floor(Math.random() * BONUS_WORKER_COOLDOWN_JITTER_MS);
            await waitWithAbort(cooldownMs);
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
        }
      }
    };

    const workers = Array.from({ length: BONUS_WORKER_COUNT }, (_, idx) => worker(idx));
    await Promise.all(workers);

    if (pausedByBreaker) {
      setIsBonusLoading(false);
      setBonusPausedByCooldown(true);
      setBonusProgressDone(done);
      setBonusStatusMessage(
        `Auto-paused after ${BONUS_CIRCUIT_BREAKER_THRESHOLD} consecutive empty/blocked responses (${succeeded} loaded, ${failed} failed, ${queue.length} remaining). Upstream IP cooldown detected — wait a few minutes, then retry.`
      );
      return;
    }

    if (!controller.signal.aborted) {
      setIsBonusLoading(false);
      const parts: string[] = [`Loaded ${succeeded} domain${succeeded === 1 ? '' : 's'}`];
      if (skippedFresh.length > 0) parts.push(`${skippedFresh.length} fresh skipped`);
      if (skippedDead.length > 0) parts.push(`${skippedDead.length} down skipped`);
      if (failed > 0) parts.push(`${failed} failed (cached data kept)`);
      setBonusStatusMessage(`${parts.join(' · ')}. No password was used.`);
    }
  }, []);

  const stopBonusLoad = useCallback(() => {
    bonusAbortRef.current?.abort();
    setIsBonusLoading(false);
    setBonusStatusMessage('Stopped.');
  }, []);

  return {
    vaultState,
    allSites,
    searchQuery,
    setSearchQuery,
    siteStatuses,
    isFetching,
    fetchProgressDone,
    fetchProgressTotal,
    fetchStatusMessage,
    currentFetchRows,
    fetchDiffs,
    showRejectedSites,
    setShowRejectedSites,
    workerTelemetry,
    transportMode,
    setTransportMode,
    egressIpInfo,
    merchantCacheCount,
    intelChecks,
    selectedIntelDomains,
    intelFilter,
    setIntelFilter,
    intelStatusFilter,
    setIntelStatusFilter,
    isIntelChecking,
    intelProgressDone,
    intelProgressTotal,
    intelNote,
    intelError,
    bonusQuery,
    setBonusQuery: (q: string) => {
      setBonusQuery(q);
      setBonusPage(0);
    },
    bonusFilters,
    updateBonusFilters,
    toggleBonusSlotFilter,
    resetBonusFilters,
    bonusCache,
    bonusMeta,
    bonusFailures,
    bonusPausedByCooldown,
    loginHints,
    manualCheckDomains,
    bonusPage,
    setBonusPage,
    isBonusLoading,
    bonusProgressDone,
    bonusProgressTotal,
    bonusStatusMessage,
    isAddDomainOpen,
    setIsAddDomainOpen,
    isSortFilterOpen,
    setIsSortFilterOpen,
    isConfirmScanOpen,
    setIsConfirmScanOpen,
    refreshEgressIp,
    clearMerchantCache,
    clearBonusFailures,
    clearManualCheckDomain,
    clearAllManualCheckDomains,
    setTheme,
    toggleNotVisited,
    toggleWallets,
    toggleMineOnly,
    cycleViewMode,
    setSortMode,
    setBonusMode,
    markVisited,
    toggleMine,
    addCustomDomain,
    updateCredentials,
    updateFallback,
    clearAll,
    startFetch,
    stopFetch,
    viewLastFetch,
    toggleIntelDomain,
    toggleAllIntelDomains,
    addSingleDomainIntel,
    addBulkDomainsIntel,
    removeSelectedIntelDomains,
    runIntelCheck,
    stopIntelCheck,
    loadBonuses,
    stopBonusLoad,
  };
}

export type VaultStore = ReturnType<typeof useVaultStore>;
