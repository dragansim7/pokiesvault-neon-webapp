import {
  AccountResult,
  BonusLoadErrorCode,
  EgressIpInfo,
  PhoneFormatHint,
  PublicBonus,
  SiteStatus,
} from '../types';

export async function fetchEgressIp(forceRefresh = false): Promise<{
  info: EgressIpInfo;
  merchantCacheCount: number;
}> {
  try {
    const res = await fetch(forceRefresh ? '/api/egress-ip?refresh=1' : '/api/egress-ip');
    if (!res.ok) throw new Error('egress_failed');
    const data = (await res.json()) as EgressIpInfo & { merchantCacheCount?: number };
    return {
      info: {
        ip: data.ip || 'Unavailable',
        isp: data.isp || 'Direct Network',
        asn: data.asn || '',
        countryCode: data.countryCode || '',
        city: data.city || '',
        pingMs: Number(data.pingMs || 0),
        activeMask: data.activeMask || 'Chrome 120.0 · Win10 x64',
        isCloudOrHosting: Boolean(data.isCloudOrHosting),
        isLoading: false,
        error: data.error,
      },
      merchantCacheCount: Number(data.merchantCacheCount || 0),
    };
  } catch {
    return {
      info: {
        ip: 'Unavailable',
        isp: 'Check network connection',
        asn: '',
        countryCode: '',
        city: '',
        pingMs: 0,
        activeMask: 'Chrome 120.0 · Win10 x64',
        isCloudOrHosting: false,
        isLoading: false,
        error: 'Could not resolve public IP',
      },
      merchantCacheCount: 0,
    };
  }
}

export async function clearServerMerchantCache(): Promise<number> {
  try {
    const res = await fetch('/api/cache/clear', { method: 'POST' });
    if (!res.ok) return 0;
    const data = (await res.json()) as { merchantCacheCount?: number };
    return Number(data.merchantCacheCount || 0);
  } catch {
    return 0;
  }
}

export async function fetchBulkStatuses(): Promise<Record<string, SiteStatus>> {
  try {
    const res = await fetch('/api/statuses');
    if (!res.ok) return {};
    const data = (await res.json()) as { statuses?: Record<string, SiteStatus> };
    return data.statuses ?? {};
  } catch {
    return {};
  }
}

export async function checkSingleSiteStatus(
  domain: string
): Promise<{ status: SiteStatus; ms: number }> {
  try {
    const res = await fetch('/api/check-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain }),
    });
    if (!res.ok) return { status: SiteStatus.DEAD, ms: 0 };
    const data = (await res.json()) as { status?: SiteStatus; ms?: number };
    return {
      status: data.status ?? SiteStatus.DEAD,
      ms: Number(data.ms ?? 0),
    };
  } catch {
    return { status: SiteStatus.DEAD, ms: 0 };
  }
}

export async function fetchCasinoAccountApi(
  domain: string,
  phone: string,
  password: string,
  signal?: AbortSignal,
  preferredPhoneFormat?: PhoneFormatHint
): Promise<{
  result: AccountResult;
  matchedPhoneFormat?: PhoneFormatHint;
  merchantCacheCount: number;
}> {
  try {
    const res = await fetch('/api/fetch-account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain,
        phone,
        password,
        ...(preferredPhoneFormat ? { preferredPhoneFormat } : {}),
      }),
      signal,
    });
    if (!res.ok) {
      return {
        result: { ok: false, domain, code: 'unreachable', message: 'Could not reach server' },
        merchantCacheCount: 0,
      };
    }
    const data = (await res.json()) as {
      result: AccountResult;
      matchedPhoneFormat?: PhoneFormatHint;
      merchantCacheCount?: number;
    };
    return {
      result: data.result,
      matchedPhoneFormat: data.matchedPhoneFormat,
      merchantCacheCount: Number(data.merchantCacheCount ?? 0),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      result: { ok: false, domain, code: 'unreachable', message: 'Could not reach site' },
      merchantCacheCount: 0,
    };
  }
}

export async function loadPublicPromotionsApi(
  domain: string,
  signal?: AbortSignal,
  options?: { force?: boolean }
): Promise<{
  ok: boolean;
  bonuses: PublicBonus[];
  errorCode?: BonusLoadErrorCode;
  errorMessage?: string;
  cached: boolean;
  fetchedAt: number;
  merchantCacheCount: number;
}> {
  try {
    const res = await fetch('/api/public-bonuses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain, force: Boolean(options?.force) }),
      signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        bonuses: [],
        errorCode: res.status === 429 ? 'rate_limited' : 'other',
        errorMessage: `Server returned HTTP ${res.status}`,
        cached: false,
        fetchedAt: 0,
        merchantCacheCount: 0,
      };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      bonuses?: PublicBonus[];
      errorCode?: BonusLoadErrorCode;
      errorMessage?: string;
      cached?: boolean;
      fetchedAt?: number;
      merchantCacheCount?: number;
    };
    const isOk = data.ok !== false;
    return {
      ok: isOk,
      bonuses: Array.isArray(data.bonuses) ? data.bonuses : [],
      errorCode: isOk ? undefined : data.errorCode ?? 'other',
      errorMessage: isOk ? undefined : data.errorMessage,
      cached: Boolean(data.cached),
      fetchedAt: Number(data.fetchedAt || Date.now()),
      merchantCacheCount: Number(data.merchantCacheCount ?? 0),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      ok: false,
      bonuses: [],
      errorCode: 'timeout',
      errorMessage: 'Network request failed',
      cached: false,
      fetchedAt: 0,
      merchantCacheCount: 0,
    };
  }
}

export async function syncServerSupervisorPolicy(
  commands: Array<{
    host: string;
    action: string;
    params?: Record<string, unknown>;
    resetAll?: boolean;
    baselinePolicy?: {
      pacingFloorMs?: number;
      backoffCurve?: number;
      retryBudget?: number;
    };
  }>
): Promise<boolean> {
  if (!commands.length) return true;
  try {
    const res = await fetch('/api/supervisor/policy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commands }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function requestSupervisorAdvice(
  payload: Record<string, unknown>,
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  status: 'idle' | 'ready' | 'advising' | 'offline' | 'budget_exhausted';
  reason?: string;
  decision?: unknown;
  costUsd: number;
  totalRunCostUsd: number;
}> {
  try {
    const res = await fetch('/api/supervisor/advise', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        status: 'offline',
        reason: `http_${res.status}`,
        costUsd: 0,
        totalRunCostUsd: 0,
      };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      status?: 'idle' | 'ready' | 'advising' | 'offline' | 'budget_exhausted';
      reason?: string;
      decision?: unknown;
      costUsd?: number;
      totalRunCostUsd?: number;
    };
    return {
      ok: Boolean(data.ok),
      status: data.status ?? 'offline',
      reason: data.reason,
      decision: data.decision,
      costUsd: Number(data.costUsd ?? 0),
      totalRunCostUsd: Number(data.totalRunCostUsd ?? 0),
    };
  } catch {
    return {
      ok: false,
      status: 'offline',
      reason: 'network_error',
      costUsd: 0,
      totalRunCostUsd: 0,
    };
  }
}

