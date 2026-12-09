export enum SiteGroup {
  NEW = 'NEW',
  BEST = 'BEST',
  UNVERIFIED = 'UNVERIFIED',
  SHARE = 'SHARE',
  LATEST = 'LATEST',
  CUSTOM = 'CUSTOM',
}

export const SITE_GROUP_LABELS: Record<SiteGroup, string> = {
  [SiteGroup.NEW]: 'New',
  [SiteGroup.BEST]: 'Best',
  [SiteGroup.UNVERIFIED]: 'Unverified',
  [SiteGroup.SHARE]: 'Instant share bonuses',
  [SiteGroup.LATEST]: 'Latest',
  [SiteGroup.CUSTOM]: 'Added by you',
};

export interface CatalogSite {
  domain: string;
  group: SiteGroup;
  addedAt: string;
}

export enum SiteStatus {
  CHECKING = 'CHECKING',
  LIVE = 'LIVE',
  SLOW = 'SLOW',
  REDIRECT = 'REDIRECT',
  DEAD = 'DEAD',
  UNKNOWN = 'UNKNOWN',
}

export const SITE_STATUS_LABELS: Record<SiteStatus, string> = {
  [SiteStatus.CHECKING]: 'Checking',
  [SiteStatus.LIVE]: 'Live',
  [SiteStatus.SLOW]: 'Slow',
  [SiteStatus.REDIRECT]: 'Redirect',
  [SiteStatus.DEAD]: 'Down',
  [SiteStatus.UNKNOWN]: 'Unknown',
};

export enum ViewMode {
  GROUPS = 'GROUPS',
  ONE = 'ONE',
  TWO = 'TWO',
}

export enum SortMode {
  DEFAULT = 'DEFAULT',
  AZ = 'AZ',
  ZA = 'ZA',
  NEW = 'NEW',
  BALANCE = 'BALANCE',
}

export const SORT_MODE_LABELS: Record<SortMode, string> = {
  [SortMode.DEFAULT]: 'Featured groups',
  [SortMode.AZ]: 'Domain A–Z',
  [SortMode.ZA]: 'Domain Z–A',
  [SortMode.NEW]: 'Newest added',
  [SortMode.BALANCE]: 'Wallet balance',
};

export enum BonusMode {
  NONE = 'NONE',
  NEW = 'NEW',
  SHARE = 'SHARE',
  COMMISSION = 'COMMISSION',
  REFERRAL = 'REFERRAL',
  REBATE = 'REBATE',
}

export const BONUS_MODE_LABELS: Record<BonusMode, string> = {
  [BonusMode.NONE]: 'Nothing extra',
  [BonusMode.NEW]: 'Welcome',
  [BonusMode.SHARE]: 'Share',
  [BonusMode.COMMISSION]: 'Commission',
  [BonusMode.REFERRAL]: 'Referral',
  [BonusMode.REBATE]: 'Rebate',
};

export interface FallbackCred {
  phone: string;
  password: string;
}

export interface BonusView {
  name: string;
  amount: number;
  amountDisplay: string;
  minWithdrawal?: number;
  maxWithdrawal?: number;
  maxWithdrawalDisplay?: string;
  rollover?: number;
  minBet?: number;
  turnoverRatio?: number;
  minDeposit?: number;
  isPercent: boolean;
  hasClaimAmount?: boolean;
  inWindow?: boolean;
  detail?: string;
  dedupeKey?: string;
  slot?: 'commission' | 'share' | 'referral' | 'newMember' | 'rebate' | null;
}

export interface WalletView {
  id: string;
  name: string;
  balance: number;
}

export interface AccountResultOk {
  ok: true;
  domain: string;
  hasData: boolean;
  hasUnclaimed?: boolean;
  cash: number;
  cashWalletName: string;
  cashMinWithdrawal?: number;
  cashMaxWithdrawal?: number;
  wallets: WalletView[];
  commission?: BonusView;
  share?: BonusView;
  referral?: BonusView;
  newMember?: BonusView;
  rebate?: BonusView;
  availableBonuses: BonusView[];
  fetchedAt?: number;
}

export interface AccountResultErr {
  ok: false;
  domain: string;
  code: string;
  message: string;
  fetchedAt?: number;
}

export type AccountResult = AccountResultOk | AccountResultErr;

export interface LastFetch {
  timestamp: number;
  rows: AccountResult[];
}

export enum BonusSlot {
  DEPOSIT = 'DEPOSIT',
  SIGNUP = 'SIGNUP',
  SHARE = 'SHARE',
  DAILY = 'DAILY',
  BIRTHDAY = 'BIRTHDAY',
  OTHER = 'OTHER',
}

export const BONUS_SLOT_LABELS: Record<BonusSlot, string> = {
  [BonusSlot.DEPOSIT]: 'Signup Deposit',
  [BonusSlot.SIGNUP]: 'Signup Free',
  [BonusSlot.SHARE]: 'Invite / Share',
  [BonusSlot.DAILY]: 'Daily Free',
  [BonusSlot.BIRTHDAY]: 'Birthday',
  [BonusSlot.OTHER]: 'Other',
};

export const BONUS_SLOT_SHORT_LABELS: Record<BonusSlot, string> = {
  [BonusSlot.DEPOSIT]: 'S.DEP',
  [BonusSlot.SIGNUP]: 'FREE',
  [BonusSlot.SHARE]: 'SHARE',
  [BonusSlot.DAILY]: 'DAILY',
  [BonusSlot.BIRTHDAY]: 'BDAY',
  [BonusSlot.OTHER]: 'OTHER',
};

export enum BonusKind {
  ANY = 'ANY',
  FIXED = 'FIXED',
  PERCENT = 'PERCENT',
  RANDOM = 'RANDOM',
  UNSET = 'UNSET',
}

export const BONUS_KIND_LABELS: Record<BonusKind, string> = {
  [BonusKind.ANY]: 'Any',
  [BonusKind.FIXED]: 'Fixed amount',
  [BonusKind.PERCENT]: 'Percent',
  [BonusKind.RANDOM]: 'Random range',
  [BonusKind.UNSET]: 'Unset',
};

export interface PublicBonus {
  id: string;
  name: string;
  slot: BonusSlot;
  kind: BonusKind;
  amount: number;
  amountDisplay: string;
  minWithdraw?: number;
  maxWithdraw?: number;
  rollover?: number;
  minDeposit?: number;
}

export enum BonusSort {
  LIST = 'LIST',
  AZ = 'AZ',
  ZA = 'ZA',
  DEPOSIT_PCT = 'DEPOSIT_PCT',
  AMOUNT = 'AMOUNT',
  CASHOUT = 'CASHOUT',
  ROLLOVER = 'ROLLOVER',
  OFFERS = 'OFFERS',
}

export const BONUS_SORT_LABELS: Record<BonusSort, string> = {
  [BonusSort.LIST]: 'List order',
  [BonusSort.AZ]: 'Domain A–Z',
  [BonusSort.ZA]: 'Domain Z–A',
  [BonusSort.DEPOSIT_PCT]: 'Highest signup-deposit %',
  [BonusSort.AMOUNT]: 'Highest amount',
  [BonusSort.CASHOUT]: 'Highest max cashout',
  [BonusSort.ROLLOVER]: 'Lowest turnover',
  [BonusSort.OFFERS]: 'Most offers',
};

export interface BonusFinderFilters {
  slots: BonusSlot[];
  focusSlot: BonusSlot | null;
  kind: BonusKind;
  amountMin: string;
  amountMax: string;
  rollMin: string;
  rollMax: string;
  maxMin: string;
  maxMax: string;
  sort: BonusSort;
}

export interface DomainCheck {
  status: SiteStatus;
  ms: number;
  timestamp: number;
}

export interface EgressIpInfo {
  ip: string;
  isp: string;
  asn: string;
  countryCode: string;
  city: string;
  pingMs: number;
  activeMask: string;
  isCloudOrHosting: boolean;
  isLoading: boolean;
  error?: string;
}

export enum WorkerPhase {
  IDLE = 'IDLE',
  RESOLVING = 'RESOLVING',
  AUTHENTICATING = 'AUTH',
  SYNCING = 'SYNCING',
  BACKOFF = 'BACKOFF',
  DONE = 'DONE',
}

export interface WorkerStatus {
  workerId: number;
  phase: WorkerPhase;
  currentHost: string;
  hostStartedAtMs: number;
  hostElapsedMs: number;
  lastHostPingMs: number;
}

export interface WorkerBatchTelemetry {
  doneCount: number;
  totalCount: number;
  queueCount: number;
  avgPingMs: number;
  speedHostsPerSec: number;
  elapsedMs: number;
  workers: WorkerStatus[];
}

export interface VaultState {
  visited: string[];
  mine: string[];
  custom: CatalogSite[];
  phone: string;
  password: string;
  fallbacks: FallbackCred[];
  lastFetch: LastFetch | null;
  viewMode: ViewMode;
  notVisited: boolean;
  wallets: boolean;
  mineOnly: boolean;
  sortMode: SortMode;
  bonusMode: BonusMode;
  themeId: string;
}

export enum Screen {
  DIRECTORY = 'DIRECTORY',
  FETCHER = 'FETCHER',
  INTEL = 'INTEL',
  BONUSES = 'BONUSES',
}

export type PhoneFormatHint = 'local_04' | 'intl_61' | 'raw';

export interface DomainLoginHint {
  phoneFormat: PhoneFormatHint;
  credSlot: number;
  updatedAt: number;
}

export interface ManualCheckFlag {
  reason: string;
  flaggedAt: number;
  flaggedCount: number;
  lastProbeAt: number | null;
  nextProbeAt: number;
}

export type BonusLoadErrorCode =
  | 'rate_limited'
  | 'empty_response'
  | 'cloudflare'
  | 'dns_unreachable'
  | 'unsupported'
  | 'timeout'
  | 'other';

export interface BonusLoadFailure {
  code: BonusLoadErrorCode;
  message: string;
  at: number;
}

export type FetchTransportMode = 'direct' | 'server';

export type HostVerdictState =
  | 'healthy'
  | 'throttled'
  | 'soft_blocked'
  | 'challenged'
  | 'degraded'
  | 'benched';

export type WindowVerdictState = 'nominal' | 'backing_off' | 'paused' | 'aborted';

export type SupervisorMode = 'dry_run' | 'shadow' | 'active';

export type SupervisorRunKind = 'fetch' | 'bonuses' | 'intel';

export type AdvisorStatus = 'idle' | 'ready' | 'advising' | 'offline' | 'budget_exhausted';

export type SupervisorActionType =
  | 'set_worker_count'
  | 'set_host_cooldown_multiplier'
  | 'reorder_queue_defer_host'
  | 'suspend_host'
  | 'set_pacing_floor_ms'
  | 'set_server_concurrency'
  | 'set_backoff_curve'
  | 'set_retry_budget'
  | 'reset_host_cookie_jar'
  | 'quarantine_endpoint'
  | 'pause_window'
  | 'abort_run';

export interface SupervisorActionParams {
  workerCount?: number;
  cooldownMultiplier?: number;
  pacingFloorMs?: number;
  serverConcurrency?: number;
  backoffCurve?: number;
  retryBudget?: number;
  ttlWindows?: number;
  reprobeAfterMs?: number;
  endpoint?: string;
}

export interface SupervisorProposedHostAction {
  host: string;
  action: SupervisorActionType;
  params: SupervisorActionParams;
  expectedEffect: string;
  rationale: string;
}

export interface SupervisorDecision {
  windowId: string;
  verdict: WindowVerdictState;
  hosts: SupervisorProposedHostAction[];
}

