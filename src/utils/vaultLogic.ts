import {
  AccountResult,
  AccountResultErr,
  AccountResultOk,
  BonusFinderFilters,
  BonusKind,
  BonusSlot,
  BonusSort,
  BonusView,
  CatalogSite,
  PublicBonus,
  SiteGroup,
  SortMode,
  WalletView,
} from '../types';

export function normalizeDomain(value: string): string {
  let domain = value.trim().toLowerCase();
  domain = domain.replace(/^https?:\/\//, '');
  domain = domain.split('/')[0].split('?')[0].split('#')[0].split(':')[0];
  if (domain.startsWith('www.')) {
    domain = domain.slice(4);
  }
  return domain;
}

export function isPublicDomain(domain: string): boolean {
  if (!domain || domain.length > 253) return false;
  if (
    !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
      domain
    )
  ) {
    return false;
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(domain)) return false;
  if (
    domain === 'localhost' ||
    domain.endsWith('.local') ||
    domain.endsWith('.internal') ||
    domain.endsWith('.localhost') ||
    domain === 'metadata.google.internal'
  ) {
    return false;
  }
  return true;
}

export function parseBulkDomains(text: string): string[] {
  const tokens = text.split(/[\n\r,;\s\t]+/);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of tokens) {
    const normalized = normalizeDomain(token);
    if (isPublicDomain(normalized) && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

export function formatMoney(amount?: number | null): string {
  const value = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: 'AUD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(value)
    .replace('A$', '$');
}

export function formatMoneyCompact(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  if (rounded % 1 === 0) {
    return `$${Math.trunc(rounded)}`;
  }
  return `$${rounded.toFixed(2)}`;
}

export function formatAdded(isoString: string): string {
  if (!isoString || !isoString.trim()) return '';
  if (isoString === 'Now' || isoString === 'Imported' || isoString === 'Synced') {
    return isoString;
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Melbourne',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('day')}/${get('month')}/${get('year')} · ${get('hour')}:${get('minute')} ${get('dayPeriod').toLowerCase()}`;
  } catch {
    return '';
  }
}

export function domainInitials(domain: string): string {
  const letters = domain.replace(/[^a-zA-Z0-9]/g, '');
  const sub = letters.length >= 2 ? letters.slice(0, 2) : 'PK';
  return sub.toUpperCase();
}

export function cleanName(str: string): string {
  return String(str ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseClaimConfig(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

export const PRIMARY_BONUS_SLOTS: BonusSlot[] = [
  BonusSlot.DEPOSIT,
  BonusSlot.SIGNUP,
  BonusSlot.SHARE,
  BonusSlot.DAILY,
  BonusSlot.BIRTHDAY,
];

export function formatPercent(value: number): string {
  const rounded = Number(value.toFixed(2));
  return `${rounded}%`;
}

export function formatMultiplier(value: number): string {
  const rounded = Number(value.toFixed(2));
  return `${rounded}×`;
}

function hasNumericValue(v: unknown): boolean {
  if (v === null || v === undefined || v === '') return false;
  if (typeof v === 'boolean') return false;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n);
}

function readField(
  row: Record<string, unknown>,
  claimConfig: Record<string, unknown>,
  ...keys: string[]
): unknown {
  for (const key of keys) {
    const val = row[key];
    if (val !== undefined && val !== null && val !== '') return val;
  }
  for (const key of keys) {
    const val = claimConfig[key];
    if (val !== undefined && val !== null && val !== '') return val;
  }
  return undefined;
}

function parseBonusRandom(raw: unknown): { min: number; max: number } | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const rec = obj as Record<string, unknown>;
  if (!hasNumericValue(rec.min) && !hasNumericValue(rec.max)) return null;
  return {
    min: hasNumericValue(rec.min) ? Number(rec.min) : 0,
    max: hasNumericValue(rec.max) ? Number(rec.max) : 0,
  };
}

function isTruthyFlag(v: unknown): boolean {
  if (v === true || v === 1) return true;
  if (typeof v === 'string') {
    const norm = v.trim().toLowerCase();
    return norm === '1' || norm === 'true' || norm === 'yes';
  }
  if (typeof v === 'number') return Number.isFinite(v) && v > 0;
  return false;
}

const RE_BIRTHDAY = /birthday/i;
const RE_SIGNUP_DEPOSIT_NAME =
  /welcome|greeting|\b1st\b|\bfirst\b|sign\s*up|signup|register|pokies\s+welcome/i;
const RE_SIGNUP_DEPOSIT_EXCLUDE = /daily|weekend|unlimited|everyday/i;
const RE_SIGNUP_FREE_NAME =
  /sign\s*up|signup|register|new\s+register|welcome\s+free|free\s+chip|download\s+app\s+free/i;
const RE_SIGNUP_FREE_EXCLUDE = /daily|login/i;
const RE_INVITE_SHARE_NAME = /share|invite|referral|mate'?s|facebook|telegram|social/i;
const RE_INVITE_SHARE_EXCLUDE = /deposit|\bdep\b|top-?up|downline\s+dep/i;
const RE_DAILY_FREE_NAME =
  /\bdaily\b.*(?:free|login|chip|bonus)|(?:free|login|chip|bonus).*\bdaily\b|\blogin\b/i;
const RE_DAILY_FREE_EXCLUDE = /sign\s*up|signup|welcome/i;

const RE_COMMISSION_NAME = /commission/i;
const RE_REBATE_NAME = /rebate|cashback|cash\s*back|rescue/i;
const RE_REFERRAL_NAME = /referral|downline|invite/i;
const RE_DEPOSIT_WORD = /deposit|\bdep\b|top-?up/i;

function parseDateTimeMs(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n;
    }
    const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)
      ? trimmed.replace(' ', 'T')
      : trimmed;
    const ms = Date.parse(normalized);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

function formatShortDateTime(ms: number): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-AU', {
      day: '2-digit',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('day')} ${get('month')} ${get('hour')}:${get('minute')}${get('dayPeriod').toLowerCase()}`;
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function formatWindowRange(startMs: number | null, endMs: number | null): string | null {
  if (startMs !== null && endMs !== null) {
    return `${formatShortDateTime(startMs)}–${formatShortDateTime(endMs)}`;
  }
  if (startMs !== null) {
    return `From ${formatShortDateTime(startMs)}`;
  }
  if (endMs !== null) {
    return `Ends ${formatShortDateTime(endMs)}`;
  }
  return null;
}

export function buildPhoneCandidates(phoneRaw: string): string[] {
  const digits = phoneRaw.replace(/[^0-9]/g, '');
  if (digits.length < 6 || digits.length > 20) return [];
  const candidates = new Set<string>();
  if (digits.startsWith('04') && digits.length === 10) {
    candidates.add(digits);
    candidates.add('61' + digits.slice(1));
  } else if (digits.startsWith('6104') && digits.length === 12) {
    candidates.add('0' + digits.slice(3));
    candidates.add('61' + digits.slice(3));
  } else if (digits.startsWith('614') && digits.length === 11) {
    candidates.add('0' + digits.slice(2));
    candidates.add(digits);
  } else if (digits.startsWith('4') && digits.length === 9) {
    candidates.add('0' + digits);
    candidates.add('61' + digits);
  } else {
    candidates.add(digits);
  }
  return Array.from(candidates);
}

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function toOptPosNum(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function parsePublicPromotions(promoArr: unknown[]): PublicBonus[] {
  const list: PublicBonus[] = [];
  if (!Array.isArray(promoArr)) return list;

  for (const item of promoArr) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const name = cleanName(String(p.name ?? ''));
    if (!name) continue;

    const claimConfig = parseClaimConfig(p.claimConfig);
    const claimCondition = String(readField(p, claimConfig, 'claimCondition') ?? '')
      .trim()
      .toUpperCase();
    const reset = String(readField(p, claimConfig, 'reset') ?? '')
      .trim()
      .toUpperCase();
    const maxRoundRaw = readField(p, claimConfig, 'maxRound');
    const maxRound = hasNumericValue(maxRoundRaw) ? Number(maxRoundRaw) : null;

    const fixed = toNum(readField(p, claimConfig, 'bonusFixed'));
    const percent = toNum(readField(p, claimConfig, 'bonus'));
    const random = parseBonusRandom(readField(p, claimConfig, 'bonusRandom'));

    const minWithdraw = toOptPosNum(readField(p, claimConfig, 'minWithdraw', 'minWithdrawal'));
    const maxWithdraw = toOptPosNum(readField(p, claimConfig, 'maxWithdraw', 'maxWithdrawal'));
    const rollover = toOptPosNum(readField(p, claimConfig, 'rollover'));
    const minDeposit = toOptPosNum(readField(p, claimConfig, 'minTopup', 'minDeposit'));

    let slot = BonusSlot.OTHER;
    let kind = BonusKind.UNSET;
    let amount = 0;
    let amountDisplay = '—';

    // Strict first-match-wins classification
    if (RE_BIRTHDAY.test(name)) {
      slot = BonusSlot.BIRTHDAY;
      if (fixed > 0) {
        kind = BonusKind.FIXED;
        amount = fixed;
        amountDisplay = formatMoneyCompact(fixed);
      } else if (percent > 0) {
        kind = BonusKind.PERCENT;
        amount = percent;
        amountDisplay = formatPercent(percent);
      } else if (random && (random.min > 0 || random.max > 0)) {
        kind = BonusKind.RANDOM;
        amount = random.max;
        amountDisplay = `${formatMoneyCompact(Math.max(0, random.min))}–${formatMoneyCompact(random.max)}`;
      } else {
        kind = BonusKind.UNSET;
        amount = 0;
        amountDisplay = 'Available';
      }
    } else if (
      claimCondition === 'DEPOSIT' &&
      (maxRound === null || maxRound <= 1) &&
      RE_SIGNUP_DEPOSIT_NAME.test(name) &&
      !RE_SIGNUP_DEPOSIT_EXCLUDE.test(name) &&
      percent > 0
    ) {
      slot = BonusSlot.DEPOSIT;
      kind = BonusKind.PERCENT;
      amount = percent;
      amountDisplay = formatPercent(percent);
    } else if (
      claimCondition === 'FREE' &&
      RE_SIGNUP_FREE_NAME.test(name) &&
      !RE_SIGNUP_FREE_EXCLUDE.test(name) &&
      reset !== 'DAILY' &&
      (maxRound === null || maxRound <= 1) &&
      fixed > 0
    ) {
      slot = BonusSlot.SIGNUP;
      kind = BonusKind.FIXED;
      amount = fixed;
      amountDisplay = formatMoneyCompact(fixed);
    } else if (
      (claimCondition === 'CUSTOM' || claimCondition === 'FREE') &&
      RE_INVITE_SHARE_NAME.test(name) &&
      !RE_INVITE_SHARE_EXCLUDE.test(name) &&
      fixed > 0
    ) {
      slot = BonusSlot.SHARE;
      kind = BonusKind.FIXED;
      amount = fixed;
      amountDisplay = formatMoneyCompact(fixed);
    } else if (
      (reset === 'DAILY' || RE_DAILY_FREE_NAME.test(name)) &&
      (claimCondition === 'FREE' || (claimCondition === 'CUSTOM' && fixed > 0)) &&
      !RE_DAILY_FREE_EXCLUDE.test(name) &&
      fixed > 0
    ) {
      slot = BonusSlot.DAILY;
      kind = BonusKind.FIXED;
      amount = fixed;
      amountDisplay = formatMoneyCompact(fixed);
    } else {
      slot = BonusSlot.OTHER;
      if (fixed > 0) {
        kind = BonusKind.FIXED;
        amount = fixed;
        amountDisplay = formatMoneyCompact(fixed);
      } else if (percent > 0) {
        kind = BonusKind.PERCENT;
        amount = percent;
        amountDisplay = formatPercent(percent);
      } else if (random && (random.min > 0 || random.max > 0)) {
        kind = BonusKind.RANDOM;
        amount = random.max;
        amountDisplay = `${formatMoneyCompact(Math.max(0, random.min))}–${formatMoneyCompact(random.max)}`;
      } else {
        kind = BonusKind.UNSET;
        amount = 0;
        amountDisplay = '—';
      }
    }

    list.push({
      id: String(p.id ?? name),
      name,
      slot,
      kind,
      amount,
      amountDisplay,
      minWithdraw,
      maxWithdraw,
      rollover,
      minDeposit,
    });
  }
  return list;
}

const RE_CHALLENGE_INTERSTITIAL =
  /cf-browser-verification|just a moment|attention required|challenge-platform|checking your browser|turnstile|hcaptcha|recaptcha|captcha|cloudflare|ddos-guard|verify you are human/i;

const RE_SOFT_BLOCK_SIGNAL =
  /bad-json|empty-response|empty-|empty body|0 bytes|truncated|unexpected end of json|unexpected token|invalid json|soft_block|soft block|html-response|<html|<!doctype|<body|access denied|temporarily unavailable|interstitial|malformed json/i;

export interface RawResponseClassification {
  kind: 'ok' | 'soft_block' | 'captcha' | 'rate_limited' | 'error';
  reason: string;
  completenessRatio: number;
}

/**
 * Classifies a raw HTTP response (status + body text) into ok, soft_block,
 * captcha (challenge interstitial), rate_limited, or error, along with a
 * payload completeness score (0..1) against the expected casino JSON schema.
 */
export function classifyResponseBody(params: {
  status: number;
  body: string;
  contentType?: string;
}): RawResponseClassification {
  const { status, body, contentType = '' } = params;
  const trimmed = String(body ?? '').trim();
  const lower = trimmed.toLowerCase();
  const lowerCt = contentType.toLowerCase();

  if (status === 429) {
    return { kind: 'rate_limited', reason: 'HTTP 429 rate limited', completenessRatio: 0 };
  }

  if (RE_CHALLENGE_INTERSTITIAL.test(trimmed)) {
    return {
      kind: status === 403 || status === 503 ? 'captcha' : 'soft_block',
      reason:
        status === 403 || status === 503
          ? 'Cloudflare / WAF challenge interstitial'
          : 'HTTP 200 challenge interstitial',
      completenessRatio: 0,
    };
  }

  if (status === 403) {
    return { kind: 'captcha', reason: 'HTTP 403 WAF block', completenessRatio: 0 };
  }

  if (status >= 200 && status < 300) {
    if (!trimmed) {
      return { kind: 'soft_block', reason: 'HTTP 200 empty body', completenessRatio: 0 };
    }
    if (lowerCt.includes('text/html') || lower.startsWith('<!doctype') || lower.startsWith('<html')) {
      return { kind: 'soft_block', reason: 'HTTP 200 HTML interstitial', completenessRatio: 0 };
    }
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      return { kind: 'soft_block', reason: 'HTTP 200 non-JSON response', completenessRatio: 0 };
    }
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { kind: 'soft_block', reason: 'Unexpected JSON root shape', completenessRatio: 0.25 };
      }
      const hasStatus = typeof parsed.status === 'string';
      const hasData = parsed.data !== undefined && parsed.data !== null;
      const dataObj =
        hasData && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
          ? (parsed.data as Record<string, unknown>)
          : null;
      const hasKnownFields = Boolean(
        dataObj &&
          ('promotions' in dataObj ||
            'cash' in dataObj ||
            'wallet' in dataObj ||
            'bonus' in dataObj ||
            'token' in dataObj ||
            'message' in dataObj)
      );
      const score = (hasStatus ? 0.4 : 0) + (hasData ? 0.3 : 0) + (hasKnownFields ? 0.3 : 0);
      return { kind: 'ok', reason: 'Valid JSON payload', completenessRatio: Number(score.toFixed(2)) };
    } catch {
      return { kind: 'soft_block', reason: 'HTTP 200 truncated or invalid JSON', completenessRatio: 0 };
    }
  }

  if (status >= 500) {
    return { kind: 'error', reason: `HTTP ${status} upstream error`, completenessRatio: 0 };
  }

  return { kind: 'error', reason: `HTTP ${status}`, completenessRatio: 0 };
}

export function classifyFailure(domain: string, message: string): AccountResultErr {
  const raw = String(message ?? '');
  const lower = raw.toLowerCase();
  if (
    lower.includes('invalid login') ||
    lower.includes('invalid password') ||
    lower.includes('wrong password') ||
    lower.includes('user not found') ||
    lower.includes('account not found') ||
    lower.includes('mobile not found')
  ) {
    return { ok: false, domain, code: 'invalid_login', message: 'Not your account' };
  }
  if (lower.includes('rate-limited') || lower.includes('too many requests') || lower.includes('429')) {
    return { ok: false, domain, code: 'rate_limited', message: 'Rate limited by site' };
  }
  if (RE_CHALLENGE_INTERSTITIAL.test(raw)) {
    return { ok: false, domain, code: 'captcha', message: 'Site asked for a captcha' };
  }
  if (RE_SOFT_BLOCK_SIGNAL.test(raw)) {
    return {
      ok: false,
      domain,
      code: 'soft_block',
      message: 'Soft block (empty or invalid response)',
    };
  }
  if (lower.includes('timeout') || lower.includes('abort') || lower.includes('timed out')) {
    return { ok: false, domain, code: 'timeout', message: 'Timed out' };
  }
  return {
    ok: false,
    domain,
    code: 'other',
    message: raw.trim() ? raw.trim() : 'Could not sign in',
  };
}

/**
 * Prevents a single soft failure from overwriting a previously LIVE status.
 * Requires 2 consecutive soft failures before degrading a LIVE host.
 */
export function resolveNextSiteStatus(params: {
  previousStatus?: string;
  incomingStatus: string;
  isSoftFailure: boolean;
  consecutiveSoftFailures: number;
}): string {
  const { previousStatus, incomingStatus, isSoftFailure, consecutiveSoftFailures } = params;
  if (previousStatus === 'LIVE' && isSoftFailure && consecutiveSoftFailures < 2) {
    return 'LIVE';
  }
  return incomingStatus;
}

function classifyAccountBonusSlot(params: {
  name: string;
  claimCondition: string;
  reset: string;
  maxRound: number | null;
  minDeposit?: number;
}): 'commission' | 'share' | 'referral' | 'newMember' | 'rebate' | null {
  const { name, claimCondition, reset, maxRound, minDeposit } = params;

  // Priority order: commission and rebate BEFORE share
  if (RE_COMMISSION_NAME.test(name)) {
    return 'commission';
  }
  if (RE_REBATE_NAME.test(name) && (reset === 'DAILY' || /\bdaily\b/i.test(name))) {
    return 'rebate';
  }
  if (
    RE_REFERRAL_NAME.test(name) &&
    ((minDeposit !== undefined && minDeposit > 0) || RE_DEPOSIT_WORD.test(name))
  ) {
    return 'referral';
  }
  if (
    (claimCondition === '' || claimCondition === 'CUSTOM' || claimCondition === 'FREE') &&
    RE_INVITE_SHARE_NAME.test(name) &&
    !RE_INVITE_SHARE_EXCLUDE.test(name)
  ) {
    return 'share';
  }
  if (
    (claimCondition === '' || claimCondition === 'FREE') &&
    RE_SIGNUP_FREE_NAME.test(name) &&
    !RE_SIGNUP_FREE_EXCLUDE.test(name) &&
    reset !== 'DAILY' &&
    (maxRound === null || maxRound <= 1)
  ) {
    return 'newMember';
  }
  return null;
}

export function parseSyncUser(
  domain: string,
  user: Record<string, unknown>,
  nowMs: number = Date.now()
): AccountResultOk {
  const wallets: WalletView[] = [];
  const walletArr = Array.isArray(user.wallet) ? user.wallet : [];
  for (const w of walletArr) {
    if (!w || typeof w !== 'object') continue;
    const obj = w as Record<string, unknown>;
    const id = String(obj.id ?? '');
    const name = cleanName(String(obj.name ?? 'Balance')) || 'Balance';
    const balance = toNum(obj.balance);
    wallets.push({ id, name, balance });
  }

  const userCash = toNum(user.cash);
  let cash = 0;
  let cashWalletName = 'Balance';
  if (userCash > 0) {
    cash = userCash;
    const primaryWallet = wallets.find((w) => w.balance > 0.001);
    if (primaryWallet) cashWalletName = primaryWallet.name;
  } else {
    const positiveWallets = wallets.filter((w) => w.balance > 0.001);
    cash = positiveWallets.reduce((sum, w) => sum + w.balance, 0);
    if (positiveWallets.length === 1) {
      cashWalletName = positiveWallets[0].name;
    } else if (positiveWallets.length > 1) {
      cashWalletName = 'Wallets';
    }
  }

  const cashMinWithdrawal = toOptPosNum(user.minWithdraw ?? user.minWithdrawal);
  const cashMaxWithdrawal = toOptPosNum(user.maxWithdraw ?? user.maxWithdrawal);

  const commissionList: BonusView[] = [];
  const shareList: BonusView[] = [];
  const referralList: BonusView[] = [];
  const newList: BonusView[] = [];
  const rebateList: BonusView[] = [];
  const availableBonuses: BonusView[] = [];
  const seenKeys = new Set<string>();

  const bonusArr = Array.isArray(user.bonus) ? user.bonus : [];
  for (const item of bonusArr) {
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;

    // Dedupe on (id, transactionId, angpaoId, luckyId) — never id alone
    const idParts = [
      String(b.id ?? ''),
      String(b.transactionId ?? ''),
      String(b.angpaoId ?? ''),
      String(b.luckyId ?? ''),
    ];
    const dedupeKey = idParts.join('|');
    if (dedupeKey !== '|||') {
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
    }

    const claimConfig = parseClaimConfig(b.claimConfig);
    const hasClaimAmount = hasNumericValue(b.amount);
    const showIfAmount = isTruthyFlag(claimConfig.showIfAmount);
    if (showIfAmount && !hasClaimAmount) continue;

    const name = cleanName(String(b.name ?? 'Bonus')) || 'Bonus';
    const claimCondition = String(readField(b, claimConfig, 'claimCondition') ?? '')
      .trim()
      .toUpperCase();
    const reset = String(readField(b, claimConfig, 'reset') ?? '')
      .trim()
      .toUpperCase();
    const maxRoundRaw = readField(b, claimConfig, 'maxRound');
    const maxRound = hasNumericValue(maxRoundRaw) ? Number(maxRoundRaw) : null;
    const minRound = toOptPosNum(readField(b, claimConfig, 'minRound'));
    const minDeposit = toOptPosNum(readField(b, claimConfig, 'minTopup', 'minDeposit'));
    const maxDeposit = toOptPosNum(readField(b, claimConfig, 'maxTopup', 'maxDeposit'));

    const startMs = parseDateTimeMs(readField(b, claimConfig, 'startDateTime'));
    const endMs = parseDateTimeMs(readField(b, claimConfig, 'endDateTime'));
    const inWindow =
      (startMs === null || nowMs >= startMs) && (endMs === null || nowMs <= endMs);

    const claimAmount = hasClaimAmount ? Number(b.amount) : 0;
    const isClaimableInWindow = hasClaimAmount && inWindow;
    const amountDisplay = isClaimableInWindow
      ? claimAmount > 0
        ? formatMoneyCompact(claimAmount)
        : '?'
      : '—';

    // Withdrawals & ANGPAO percent maxWithdraw
    const hideMinWithdraw = isTruthyFlag(claimConfig.minWithdrawTimeAmount);
    const minWithdrawal = hideMinWithdraw
      ? undefined
      : toOptPosNum(readField(b, claimConfig, 'minWithdraw', 'minWithdrawal'));

    const maxWithdrawal = toOptPosNum(readField(b, claimConfig, 'maxWithdraw', 'maxWithdrawal'));
    const transactionType = String(readField(b, claimConfig, 'transactionType') ?? '')
      .trim()
      .toUpperCase();
    let maxWithdrawalDisplay: string | undefined;
    if (maxWithdrawal !== undefined) {
      if (transactionType === 'ANGPAO' && maxWithdrawal > 0 && maxWithdrawal < 1) {
        maxWithdrawalDisplay = formatPercent(maxWithdrawal * 100);
      } else {
        maxWithdrawalDisplay = formatMoneyCompact(maxWithdrawal);
      }
    }

    // Turnover on account card: minBet when >= 0.01, and ratio is ONLY minWithdraw / amount when both > 0
    const rawMinBet = readField(b, claimConfig, 'minBet');
    const minBetNum = hasNumericValue(rawMinBet) ? Number(rawMinBet) : 0;
    const minBet = minBetNum >= 0.01 ? minBetNum : undefined;
    const turnoverRatio =
      minWithdrawal !== undefined && minWithdrawal > 0 && hasClaimAmount && claimAmount > 0
        ? minWithdrawal / claimAmount
        : undefined;

    // Detail line
    const displayDescriptionOnly = isTruthyFlag(claimConfig.displayDescriptionOnly);
    let detail = '';
    if (!displayDescriptionOnly) {
      const parts: string[] = [];
      if (minBet !== undefined) parts.push(`Bet ${formatMoneyCompact(minBet)}`);
      if (turnoverRatio !== undefined) parts.push(formatMultiplier(turnoverRatio));
      if (minWithdrawal !== undefined) parts.push(`Min ${formatMoneyCompact(minWithdrawal)}`);
      if (maxWithdrawalDisplay) parts.push(`Max ${maxWithdrawalDisplay}`);
      if (minDeposit !== undefined && maxDeposit !== undefined) {
        parts.push(`Dep ${formatMoneyCompact(minDeposit)}–${formatMoneyCompact(maxDeposit)}`);
      } else if (minDeposit !== undefined) {
        parts.push(`Dep ${formatMoneyCompact(minDeposit)}`);
      } else if (maxDeposit !== undefined) {
        parts.push(`Dep ≤${formatMoneyCompact(maxDeposit)}`);
      }
      if (minRound !== undefined) {
        const count = Math.trunc(minRound);
        parts.push(`${count} deposit${count === 1 ? '' : 's'}`);
      }
      if (maxRound !== null && maxRound > 0) {
        const count = Math.trunc(maxRound);
        const period = reset ? ` per ${reset.toLowerCase()}` : '';
        parts.push(`Limited to ${count} claim${count === 1 ? '' : 's'}${period}`);
      }
      const winStr = formatWindowRange(startMs, endMs);
      if (winStr) parts.push(winStr);
      detail = parts.join(' · ');
    }

    const slot = classifyAccountBonusSlot({
      name,
      claimCondition,
      reset,
      maxRound,
      minDeposit,
    });

    const view: BonusView = {
      name,
      amount: isClaimableInWindow ? claimAmount : 0,
      amountDisplay,
      minWithdrawal,
      maxWithdrawal,
      maxWithdrawalDisplay,
      minBet,
      turnoverRatio,
      minDeposit,
      isPercent: false,
      hasClaimAmount,
      inWindow,
      detail,
      dedupeKey: dedupeKey !== '|||' ? dedupeKey : undefined,
      slot,
    };

    availableBonuses.push(view);

    // Only in-window claimable rows can light a slot tile
    if (isClaimableInWindow) {
      switch (slot) {
        case 'commission':
          commissionList.push(view);
          break;
        case 'share':
          shareList.push(view);
          break;
        case 'referral':
          referralList.push(view);
          break;
        case 'newMember':
          newList.push(view);
          break;
        case 'rebate':
          rebateList.push(view);
          break;
      }
    }
  }

  // Sort available bonuses: in-window claimable rows first, then by higher amount, then name
  availableBonuses.sort((a, b) => {
    const aActive = a.inWindow && a.hasClaimAmount ? 0 : 1;
    const bActive = b.inWindow && b.hasClaimAmount ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    if (b.amount !== a.amount) return b.amount - a.amount;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });

  const pickHighest = (list: BonusView[]): BonusView | undefined => {
    if (list.length === 0) return undefined;
    return list.reduce((best, cur) => (cur.amount > best.amount ? cur : best), list[0]);
  };

  const pickShare = (list: BonusView[]): BonusView | undefined => {
    if (list.length === 0) return undefined;
    return [...list].sort((a, b) => {
      const aDep = (a.minDeposit ?? 0) > 0 ? 1 : 0;
      const bDep = (b.minDeposit ?? 0) > 0 ? 1 : 0;
      if (aDep !== bDep) return aDep - bDep;
      if (b.amount !== a.amount) return b.amount - a.amount;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    })[0];
  };

  const commission = pickHighest(commissionList);
  const share = pickShare(shareList);
  const referral = pickHighest(referralList);
  const newMember = pickHighest(newList);
  const rebate = pickHighest(rebateList);

  const hasUnclaimed = availableBonuses.some((b) => Boolean(b.inWindow && b.hasClaimAmount));

  const hasData =
    cash > 0.001 ||
    hasUnclaimed ||
    Boolean(commission) ||
    Boolean(share) ||
    Boolean(referral) ||
    Boolean(newMember) ||
    Boolean(rebate) ||
    availableBonuses.length > 0;

  return {
    ok: true,
    domain,
    hasData,
    hasUnclaimed,
    cash,
    cashWalletName,
    cashMinWithdrawal,
    cashMaxWithdrawal,
    wallets,
    commission,
    share,
    referral,
    newMember,
    rebate,
    availableBonuses,
  };
}

export function filterAndSortSites(params: {
  allSites: CatalogSite[];
  searchQuery: string;
  mine: Set<string>;
  visited: Set<string>;
  mineOnly: boolean;
  notVisited: boolean;
  sortMode: SortMode;
  fetchMap: Map<string, AccountResult>;
}): CatalogSite[] {
  const q = params.searchQuery.trim().toLowerCase();
  const list = params.allSites.filter((site) => {
    if (params.mineOnly && !params.mine.has(site.domain)) return false;
    if (params.notVisited && params.visited.has(site.domain)) return false;
    if (q && !site.domain.toLowerCase().includes(q)) return false;
    return true;
  });

  switch (params.sortMode) {
    case SortMode.AZ:
      return [...list].sort((a, b) => a.domain.localeCompare(b.domain));
    case SortMode.ZA:
      return [...list].sort((a, b) => b.domain.localeCompare(a.domain));
    case SortMode.NEW:
      return [...list].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    case SortMode.BALANCE:
      return [...list].sort((a, b) => {
        const resA = params.fetchMap.get(a.domain);
        const resB = params.fetchMap.get(b.domain);
        const cashA = resA && resA.ok ? resA.cash : -1;
        const cashB = resB && resB.ok ? resB.cash : -1;
        if (cashB !== cashA) return cashB - cashA;
        return a.domain.localeCompare(b.domain);
      });
    case SortMode.DEFAULT:
    default:
      return list;
  }
}

export function isUsablePublicOffer(b: PublicBonus): boolean {
  if (b.kind !== BonusKind.UNSET) return true;
  return b.slot === BonusSlot.BIRTHDAY && b.amountDisplay === 'Available';
}

export function effectivePublicTurnover(b: PublicBonus): number | undefined {
  if (b.rollover !== undefined && b.rollover > 0) return b.rollover;
  if (
    b.kind !== BonusKind.PERCENT &&
    b.amount > 0 &&
    b.minWithdraw !== undefined &&
    b.minWithdraw > 0
  ) {
    return b.minWithdraw / b.amount;
  }
  return undefined;
}

function bonusKindRank(kind: BonusKind): number {
  switch (kind) {
    case BonusKind.FIXED:
      return 3;
    case BonusKind.PERCENT:
      return 2;
    case BonusKind.RANDOM:
      return 1;
    default:
      return 0;
  }
}

function compareStandardSlotOffer(a: PublicBonus, b: PublicBonus, slot: BonusSlot): number {
  if (slot === BonusSlot.DEPOSIT) {
    if (b.amount !== a.amount) return b.amount - a.amount;
    const aDep = a.minDeposit ?? 0;
    const bDep = b.minDeposit ?? 0;
    if (aDep !== bDep) return aDep - bDep;
    const aMax = a.maxWithdraw ?? 0;
    const bMax = b.maxWithdraw ?? 0;
    if (bMax !== aMax) return bMax - aMax;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  }

  // Non-deposit slots: no min deposit beats requiring a deposit
  const aRequiresDep = (a.minDeposit ?? 0) > 0 ? 1 : 0;
  const bRequiresDep = (b.minDeposit ?? 0) > 0 ? 1 : 0;
  if (aRequiresDep !== bRequiresDep) return aRequiresDep - bRequiresDep;

  // Fixed beats percent beats random beats unset
  const rankDiff = bonusKindRank(b.kind) - bonusKindRank(a.kind);
  if (rankDiff !== 0) return rankDiff;

  // Higher amount wins
  if (b.amount !== a.amount) return b.amount - a.amount;

  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}

export function pickBestSlotOffer(
  bonuses: PublicBonus[] | undefined,
  slot: BonusSlot,
  sort: BonusSort = BonusSort.LIST
): PublicBonus | undefined {
  if (!bonuses || bonuses.length === 0) return undefined;
  const pool = bonuses.filter((b) => b.slot === slot && isUsablePublicOffer(b));
  if (pool.length === 0) return undefined;

  return [...pool].sort((a, b) => {
    if (sort === BonusSort.ROLLOVER) {
      const ta = effectivePublicTurnover(a);
      const tb = effectivePublicTurnover(b);
      if (ta !== undefined && tb !== undefined && ta !== tb) return ta - tb;
      if (ta !== undefined && tb === undefined) return -1;
      if (ta === undefined && tb !== undefined) return 1;
    } else if (sort === BonusSort.CASHOUT) {
      const ma = a.maxWithdraw;
      const mb = b.maxWithdraw;
      if (ma !== undefined && mb !== undefined && mb !== ma) return mb - ma;
      if (ma !== undefined && mb === undefined) return -1;
      if (ma === undefined && mb !== undefined) return 1;
    }
    return compareStandardSlotOffer(a, b, slot);
  })[0];
}

export function getRepresentativeOffer(
  bonuses: PublicBonus[] | undefined,
  filters: BonusFinderFilters
): PublicBonus | undefined {
  if (!bonuses || bonuses.length === 0) return undefined;

  if (filters.sort === BonusSort.DEPOSIT_PCT) {
    return pickBestSlotOffer(bonuses, BonusSlot.DEPOSIT, filters.sort);
  }

  if (filters.focusSlot) {
    return pickBestSlotOffer(bonuses, filters.focusSlot, filters.sort);
  }

  const candidateSlots = filters.slots.length > 0 ? filters.slots : PRIMARY_BONUS_SLOTS;
  const winners = candidateSlots
    .map((slot) => pickBestSlotOffer(bonuses, slot, filters.sort))
    .filter((o): o is PublicBonus => o !== undefined);

  if (winners.length === 0) {
    return pickBestSlotOffer(bonuses, BonusSlot.OTHER, filters.sort);
  }

  if (filters.sort === BonusSort.ROLLOVER) {
    return [...winners].sort((a, b) => {
      const ta = effectivePublicTurnover(a);
      const tb = effectivePublicTurnover(b);
      if (ta !== undefined && tb !== undefined && ta !== tb) return ta - tb;
      if (ta !== undefined && tb === undefined) return -1;
      if (ta === undefined && tb !== undefined) return 1;
      return b.amount - a.amount;
    })[0];
  }

  if (filters.sort === BonusSort.CASHOUT) {
    return [...winners].sort((a, b) => {
      const ma = a.maxWithdraw;
      const mb = b.maxWithdraw;
      if (ma !== undefined && mb !== undefined && mb !== ma) return mb - ma;
      if (ma !== undefined && mb === undefined) return -1;
      if (ma === undefined && mb !== undefined) return 1;
      return b.amount - a.amount;
    })[0];
  }

  return [...winners].sort((a, b) => {
    if (b.amount !== a.amount) return b.amount - a.amount;
    const rankDiff = bonusKindRank(b.kind) - bonusKindRank(a.kind);
    if (rankDiff !== 0) return rankDiff;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  })[0];
}

export function normalizeSearchText(value: string): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/https?:\/\//g, ' ')
    .replace(/\bwww\./g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function bonusMatchesSearch(bonus: PublicBonus, query: string): boolean {
  const words = normalizeSearchText(query).split(' ').filter(Boolean);
  if (words.length === 0) return false;
  const normName = normalizeSearchText(bonus.name);
  return words.every((w) => normName.includes(w));
}

export function domainMatchesBonusSearch(
  domain: string,
  bonuses: PublicBonus[] | undefined,
  query: string
): boolean {
  const words = normalizeSearchText(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const normDomain = normalizeSearchText(domain);
  if (words.every((w) => normDomain.includes(w))) return true;
  if (bonuses && bonuses.some((b) => bonusMatchesSearch(b, query))) return true;
  return false;
}

export function isBonusValueFilterActive(f: BonusFinderFilters): boolean {
  return (
    f.kind !== BonusKind.ANY ||
    f.amountMin.trim() !== '' ||
    f.amountMax.trim() !== '' ||
    f.rollMin.trim() !== '' ||
    f.rollMax.trim() !== '' ||
    f.maxMin.trim() !== '' ||
    f.maxMax.trim() !== ''
  );
}

export function isBonusFilterActive(f: BonusFinderFilters): boolean {
  return f.slots.length > 0 || f.focusSlot !== null || isBonusValueFilterActive(f);
}

function parseOptionalNumber(s: string): number | null {
  const trimmed = s.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export function passesOfferValueFilter(b: PublicBonus, f: BonusFinderFilters): boolean {
  if (f.kind !== BonusKind.ANY && b.kind !== f.kind) return false;

  const amtMin = parseOptionalNumber(f.amountMin);
  const amtMax = parseOptionalNumber(f.amountMax);
  const rollMin = parseOptionalNumber(f.rollMin);
  const rollMax = parseOptionalNumber(f.rollMax);
  const maxMin = parseOptionalNumber(f.maxMin);
  const maxMax = parseOptionalNumber(f.maxMax);

  if (amtMin !== null && b.amount < amtMin) return false;
  if (amtMax !== null && b.amount > amtMax) return false;

  const turnover = effectivePublicTurnover(b);
  if (rollMin !== null && (turnover === undefined || turnover < rollMin)) return false;
  if (rollMax !== null && (turnover === undefined || turnover > rollMax)) return false;

  if (maxMin !== null && (b.maxWithdraw === undefined || b.maxWithdraw < maxMin)) return false;
  if (maxMax !== null && (b.maxWithdraw === undefined || b.maxWithdraw > maxMax)) return false;

  return true;
}

export function passesBonusFilter(b: PublicBonus, f: BonusFinderFilters): boolean {
  if (f.focusSlot && b.slot !== f.focusSlot) return false;
  if (f.slots.length > 0 && !f.slots.includes(b.slot)) return false;
  return passesOfferValueFilter(b, f);
}

export function countSlotOffers(
  allDomains: string[],
  cache: Record<string, PublicBonus[]>,
  sort: BonusSort = BonusSort.LIST
): Record<BonusSlot, number> {
  const counts: Record<BonusSlot, number> = {
    [BonusSlot.DEPOSIT]: 0,
    [BonusSlot.SIGNUP]: 0,
    [BonusSlot.SHARE]: 0,
    [BonusSlot.DAILY]: 0,
    [BonusSlot.BIRTHDAY]: 0,
    [BonusSlot.OTHER]: 0,
  };
  for (const domain of allDomains) {
    const bonuses = cache[domain];
    if (!bonuses || bonuses.length === 0) continue;
    for (const slot of PRIMARY_BONUS_SLOTS) {
      if (pickBestSlotOffer(bonuses, slot, sort)) {
        counts[slot] += 1;
      }
    }
  }
  return counts;
}

export function sortExpandedBonuses(
  bonuses: PublicBonus[],
  filters: BonusFinderFilters
): PublicBonus[] {
  const activeSlotSet = new Set(filters.slots);
  const slotGroup = (b: PublicBonus): number => {
    if (filters.focusSlot && b.slot === filters.focusSlot) return 0;
    if (activeSlotSet.has(b.slot)) return 1;
    return 2;
  };

  return [...bonuses].sort((a, b) => {
    const gDiff = slotGroup(a) - slotGroup(b);
    if (gDiff !== 0) return gDiff;

    if (filters.sort === BonusSort.ROLLOVER) {
      const ta = effectivePublicTurnover(a);
      const tb = effectivePublicTurnover(b);
      if (ta !== undefined && tb !== undefined && ta !== tb) return ta - tb;
      if (ta !== undefined && tb === undefined) return -1;
      if (ta === undefined && tb !== undefined) return 1;
    } else if (filters.sort === BonusSort.CASHOUT) {
      const ma = a.maxWithdraw;
      const mb = b.maxWithdraw;
      if (ma !== undefined && mb !== undefined && mb !== ma) return mb - ma;
      if (ma !== undefined && mb === undefined) return -1;
      if (ma === undefined && mb !== undefined) return 1;
    } else if (filters.sort === BonusSort.DEPOSIT_PCT) {
      const aDep = a.slot === BonusSlot.DEPOSIT ? 0 : 1;
      const bDep = b.slot === BonusSlot.DEPOSIT ? 0 : 1;
      if (aDep !== bDep) return aDep - bDep;
      if (b.amount !== a.amount) return b.amount - a.amount;
    } else if (filters.sort === BonusSort.AMOUNT) {
      if (b.amount !== a.amount) return b.amount - a.amount;
    }

    if (b.amount !== a.amount) return b.amount - a.amount;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}

function compareDomainsAsc(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function filterAndSortBonusDomains(params: {
  allDomains: string[];
  query: string;
  filters: BonusFinderFilters;
  cache: Record<string, PublicBonus[]>;
}): string[] {
  const { allDomains, query, filters, cache } = params;
  const valueFilterOn = isBonusValueFilterActive(filters);

  const list = allDomains.filter((domain) => {
    const bonuses = cache[domain];
    if (!domainMatchesBonusSearch(domain, bonuses, query)) return false;

    // Slot chips: domain passes ONLY when it has EVERY selected slot
    if (filters.slots.length > 0) {
      if (!bonuses) return false;
      const hasAllSlots = filters.slots.every(
        (slot) => pickBestSlotOffer(bonuses, slot, filters.sort) !== undefined
      );
      if (!hasAllSlots) return false;
    }

    // Focus + value filters
    if (valueFilterOn) {
      if (!bonuses) return false;
      if (filters.focusSlot) {
        const rep = pickBestSlotOffer(bonuses, filters.focusSlot, filters.sort);
        if (!rep || !passesOfferValueFilter(rep, filters)) return false;
      } else {
        const candidateSlots =
          filters.slots.length > 0 ? filters.slots : PRIMARY_BONUS_SLOTS;
        const slotReps = candidateSlots
          .map((slot) => pickBestSlotOffer(bonuses, slot, filters.sort))
          .filter((o): o is PublicBonus => o !== undefined);
        const passesSlotRep = slotReps.some((rep) => passesOfferValueFilter(rep, filters));
        if (!passesSlotRep) {
          if (filters.slots.length > 0) return false;
          const otherOffers = bonuses.filter((b) => b.slot === BonusSlot.OTHER);
          if (!otherOffers.some((b) => passesOfferValueFilter(b, filters))) return false;
        }
      }
    }

    return true;
  });

  if (filters.sort === BonusSort.LIST) return list;
  if (filters.sort === BonusSort.AZ) return [...list].sort(compareDomainsAsc);
  if (filters.sort === BonusSort.ZA) return [...list].sort((a, b) => compareDomainsAsc(b, a));

  // Metric sorts use 4-tier ranking:
  // 0: has metric value | 1: loaded with offers, no metric | 2: loaded empty | 3: not loaded
  const scoreDomain = (domain: string): { tier: number; metric: number } => {
    const bonuses = cache[domain];
    if (bonuses === undefined) return { tier: 3, metric: 0 };
    if (bonuses.length === 0) return { tier: 2, metric: 0 };

    if (filters.sort === BonusSort.OFFERS) {
      return { tier: 0, metric: bonuses.length };
    }

    const rep = getRepresentativeOffer(bonuses, filters);
    if (!rep) return { tier: 1, metric: 0 };

    if (filters.sort === BonusSort.DEPOSIT_PCT) {
      return rep.amount > 0 ? { tier: 0, metric: rep.amount } : { tier: 1, metric: 0 };
    }
    if (filters.sort === BonusSort.AMOUNT) {
      return rep.amount > 0 ? { tier: 0, metric: rep.amount } : { tier: 1, metric: 0 };
    }
    if (filters.sort === BonusSort.CASHOUT) {
      return rep.maxWithdraw !== undefined && rep.maxWithdraw > 0
        ? { tier: 0, metric: rep.maxWithdraw }
        : { tier: 1, metric: 0 };
    }
    if (filters.sort === BonusSort.ROLLOVER) {
      const turnover = effectivePublicTurnover(rep);
      return turnover !== undefined && turnover > 0
        ? { tier: 0, metric: turnover }
        : { tier: 1, metric: Number.MAX_SAFE_INTEGER };
    }

    return { tier: 1, metric: 0 };
  };

  const ascending = filters.sort === BonusSort.ROLLOVER;
  return [...list].sort((a, b) => {
    const sa = scoreDomain(a);
    const sb = scoreDomain(b);
    if (sa.tier !== sb.tier) return sa.tier - sb.tier;
    if (sa.tier === 0 && sa.metric !== sb.metric) {
      return ascending ? sa.metric - sb.metric : sb.metric - sa.metric;
    }
    return compareDomainsAsc(a, b);
  });
}

export function computeFetchDiffs(
  previousRows: AccountResult[],
  currentRows: AccountResult[]
): string[] {
  const prevMap = new Map<string, AccountResultOk>();
  for (const r of previousRows) {
    if (r.ok) prevMap.set(r.domain, r);
  }
  const diffs: string[] = [];
  for (const r of currentRows) {
    if (r.ok) {
      const prev = prevMap.get(r.domain);
      if (prev && Math.abs(prev.cash - r.cash) >= 0.01) {
        diffs.push(`${r.domain} balance ${formatMoney(prev.cash)} → ${formatMoney(r.cash)}`);
      }
    }
  }
  return diffs;
}

export const LATEST_CATALOGUE_URL =
  'https://intel.bestpokieslist.online/public/homepage-catalogue.json';

export interface LatestCatalogueRow {
  domain: string;
  group: string;
  addedAt: string;
  community: number;
  aliases: string[];
}

export interface ParsedLatestCatalogue {
  rows: LatestCatalogueRow[];
  domains: string[];
}

function compareAddedAtDesc(a: string, b: string): number {
  const timeA = Date.parse(a);
  const timeB = Date.parse(b);
  if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
    return timeB - timeA;
  }
  return b.localeCompare(a);
}

export function parseLatestCataloguePayload(payload: unknown): ParsedLatestCatalogue {
  const rawDomains =
    payload &&
    typeof payload === 'object' &&
    Array.isArray((payload as { domains?: unknown }).domains)
      ? ((payload as { domains: unknown[] }).domains as unknown[])
      : [];

  const rows: LatestCatalogueRow[] = [];
  for (const item of rawDomains) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const domain = typeof rec.domain === 'string' ? rec.domain.trim() : '';
    const addedAt = typeof rec.addedAt === 'string' ? rec.addedAt.trim() : '';
    if (!domain || !addedAt) continue;

    const group = typeof rec.group === 'string' ? rec.group : '';
    const community =
      typeof rec.community === 'number' && Number.isFinite(rec.community) ? rec.community : 0;
    const aliases = Array.isArray(rec.aliases)
      ? rec.aliases.filter((entry): entry is string => typeof entry === 'string')
      : [];

    rows.push({
      domain,
      group,
      addedAt,
      community,
      aliases,
    });
  }

  rows.sort((a, b) => compareAddedAtDesc(a.addedAt, b.addedAt));

  const seen = new Set<string>();
  const domains: string[] = [];
  for (const row of rows) {
    const normalized = normalizeDomain(row.domain);
    if (!isPublicDomain(normalized) || seen.has(normalized)) continue;
    seen.add(normalized);
    domains.push(normalized);
  }

  return { rows, domains };
}

export function mergeLatestDomainsIntoCustom(params: {
  existingDomains: string[];
  currentCustom: CatalogSite[];
  incomingDomains: string[];
  nowIso?: string;
}): { nextCustom: CatalogSite[]; addedCount: number } {
  const existingSet = new Set<string>();
  for (const domain of params.existingDomains) {
    const normalized = normalizeDomain(domain);
    if (normalized) existingSet.add(normalized);
  }
  for (const site of params.currentCustom) {
    const normalized = normalizeDomain(site.domain);
    if (normalized) existingSet.add(normalized);
  }

  const stamp = params.nowIso ?? new Date().toISOString();
  const appended: CatalogSite[] = [];
  for (const incoming of params.incomingDomains) {
    const normalized = normalizeDomain(incoming);
    if (!isPublicDomain(normalized) || existingSet.has(normalized)) continue;
    existingSet.add(normalized);
    appended.push({
      domain: normalized,
      group: SiteGroup.CUSTOM,
      addedAt: stamp,
    });
  }

  if (appended.length === 0) {
    return { nextCustom: params.currentCustom, addedCount: 0 };
  }

  return {
    nextCustom: [...params.currentCustom, ...appended],
    addedCount: appended.length,
  };
}

