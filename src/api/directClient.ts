import {
  AccountResult,
  BonusLoadErrorCode,
  EgressIpInfo,
  PhoneFormatHint,
  PublicBonus,
} from '../types';
import {
  buildPhoneCandidates,
  classifyFailure,
  isPublicDomain,
  normalizeDomain,
  parsePublicPromotions,
  parseSyncUser,
} from '../utils/vaultLogic';
import {
  classifyPhoneFormat,
  orderPhoneCandidates,
  parseRetryAfterMs,
} from '../utils/fetchReliability';

const STORAGE_KEY_MERCHANT_IDS = 'pokies_vault_merchant_ids_v1';
const DIRECT_REQUEST_TIMEOUT_MS = 12000;
const MERCHANT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedMerchantRecord {
  host: string;
  merchantId: string;
  savedAt: number;
}

const memoryMerchantCache = new Map<string, CachedMerchantRecord>();

function loadStoredMerchantRecord(domain: string): CachedMerchantRecord | null {
  const key = normalizeDomain(domain);
  const mem = memoryMerchantCache.get(key);
  if (mem && Date.now() - mem.savedAt < MERCHANT_CACHE_TTL_MS) {
    return mem;
  }
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_MERCHANT_IDS);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedMerchantRecord>;
    const rec = map[key];
    if (rec && rec.merchantId && Date.now() - rec.savedAt < MERCHANT_CACHE_TTL_MS) {
      memoryMerchantCache.set(key, rec);
      return rec;
    }
  } catch {
    // ignore storage read errors
  }
  return null;
}

function saveStoredMerchantRecord(domain: string, host: string, merchantId: string): void {
  const key = normalizeDomain(domain);
  if (!key || !merchantId) return;
  const rec: CachedMerchantRecord = {
    host: normalizeDomain(host) || key,
    merchantId,
    savedAt: Date.now(),
  };
  memoryMerchantCache.set(key, rec);
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_MERCHANT_IDS);
    const map = raw ? (JSON.parse(raw) as Record<string, CachedMerchantRecord>) : {};
    map[key] = rec;
    window.localStorage.setItem(STORAGE_KEY_MERCHANT_IDS, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function clearDirectMerchantCache(): void {
  memoryMerchantCache.clear();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(STORAGE_KEY_MERCHANT_IDS);
    } catch {
      // ignore
    }
  }
}

export function getDirectMerchantCacheCount(): number {
  if (memoryMerchantCache.size > 0) return memoryMerchantCache.size;
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_MERCHANT_IDS);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, CachedMerchantRecord>;
    return Object.keys(map).length;
  } catch {
    return 0;
  }
}

function mergeTimeoutSignal(
  parentSignal?: AbortSignal,
  timeoutMs = DIRECT_REQUEST_TIMEOUT_MS
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);

  const onParentAbort = () => {
    controller.abort(parentSignal?.reason ?? new DOMException('Aborted', 'AbortError'));
  };

  if (parentSignal) {
    if (parentSignal.aborted) {
      onParentAbort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    },
  };
}

function isParentAborted(signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted);
}

function isInvalidMerchantMessage(json: Record<string, unknown>): boolean {
  const data =
    json.data && typeof json.data === 'object' ? (json.data as Record<string, unknown>) : null;
  const msg = String(data?.message ?? json.message ?? '').toLowerCase();
  return msg.includes('invalid merchant') || msg.includes('merchant not found');
}

function waitAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Resolves the device's own public IP directly from the browser (Wi-Fi / mobile data)
 * without routing through the hosted server.
 */
export async function fetchBrowserEgressIp(fetchImpl: typeof fetch = fetch): Promise<EgressIpInfo> {
  const activeMask = 'Direct browser (This device)';

  try {
    const t0 = Date.now();
    const { signal, cleanup } = mergeTimeoutSignal(undefined, 5000);
    try {
      const res = await fetchImpl('https://ipwho.is/', {
        mode: 'cors',
        credentials: 'omit',
        signal,
      });
      const pingMs = Math.max(1, Date.now() - t0);
      if (res.ok) {
        const json = (await res.json()) as Record<string, unknown>;
        if (json.success !== false && typeof json.ip === 'string' && json.ip.trim()) {
          const conn = (json.connection ?? {}) as Record<string, unknown>;
          const security = (json.security ?? {}) as Record<string, unknown>;
          const asnNum = Number(conn.asn ?? 0);
          const asnStr = asnNum > 0 ? `AS${asnNum}` : '';
          const ispRaw = String(conn.isp || conn.org || '').trim();
          return {
            ip: json.ip.trim(),
            isp: ispRaw || 'Local Device Network',
            asn: asnStr,
            countryCode: String(json.country_code ?? '').trim(),
            city: String(json.city ?? '').trim(),
            pingMs,
            activeMask,
            isCloudOrHosting: Boolean(security.hosting),
            isLoading: false,
          };
        }
      }
    } finally {
      cleanup();
    }
  } catch {
    // fallback to ipify
  }

  try {
    const t0 = Date.now();
    const { signal, cleanup } = mergeTimeoutSignal(undefined, 5000);
    try {
      const res = await fetchImpl('https://api64.ipify.org?format=json', {
        mode: 'cors',
        credentials: 'omit',
        signal,
      });
      const pingMs = Math.max(1, Date.now() - t0);
      if (res.ok) {
        const json = (await res.json()) as Record<string, unknown>;
        if (typeof json.ip === 'string' && json.ip.trim()) {
          return {
            ip: json.ip.trim(),
            isp: 'Local Device Network',
            asn: '',
            countryCode: '',
            city: '',
            pingMs,
            activeMask,
            isCloudOrHosting: false,
            isLoading: false,
          };
        }
      }
    } finally {
      cleanup();
    }
  } catch {
    // offline or blocked
  }

  return {
    ip: 'Unavailable',
    isp: 'Could not detect device IP',
    asn: '',
    countryCode: '',
    city: '',
    pingMs: 0,
    activeMask,
    isCloudOrHosting: false,
    isLoading: false,
    error: 'Could not resolve device IP',
  };
}

/**
 * Calls a casino site's /api/v1/index.php directly from the browser using a
 * CORS-safelisted simple POST request (Content-Type: application/x-www-form-urlencoded).
 */
export async function postDirectCasinoApi(
  host: string,
  params: Record<string, string>,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<Record<string, unknown>> {
  const form = new URLSearchParams(params);
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (isParentAborted(signal)) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const { signal: reqSignal, cleanup } = mergeTimeoutSignal(signal, DIRECT_REQUEST_TIMEOUT_MS);
    try {
      const res = await fetchImpl(`https://${host}/api/v1/index.php`, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: reqSignal,
      });

      if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
        if (attempt < 2) {
          const retryWaitMs = parseRetryAfterMs(res.headers.get('retry-after')) ?? 1200 * attempt;
          cleanup();
          await waitAbortable(retryWaitMs, signal);
          continue;
        }
        if (res.status === 429) throw new Error('rate-limited');
      }

      const text = (await res.text()).trim();
      if (res.status === 403 && !text.startsWith('{')) {
        throw new Error('cloudflare-blocked');
      }
      if (!text) throw new Error('empty-response');
      if (!text.startsWith('{')) throw new Error('bad-json');
      return JSON.parse(text) as Record<string, unknown>;
    } catch (err) {
      if (isParentAborted(signal)) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        lastError = new Error('timeout');
      } else if (err instanceof TypeError) {
        // Browser network failure, DNS error, TLS error, or CORS rejection
        lastError = new Error('cors-or-unreachable');
        throw lastError;
      } else {
        lastError = err instanceof Error ? err : new Error(String(err));
      }

      if (
        lastError.message === 'rate-limited' ||
        lastError.message === 'cloudflare-blocked' ||
        lastError.message === 'cors-or-unreachable'
      ) {
        throw lastError;
      }

      if (attempt < 2) {
        await waitAbortable(450 * attempt, signal);
      }
    } finally {
      cleanup();
    }
  }

  throw lastError ?? new Error('timeout');
}

/**
 * Optional read-only helper used ONLY when a site's direct API explicitly replies
 * "Invalid Merchant." (needs numeric merchantId scraped from homepage HTML).
 * Never sends any phone number or password to the server.
 */
async function resolveMerchantIdHelper(
  domain: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<{ host: string; merchantId: string; merchantCacheCount: number } | null> {
  try {
    const res = await fetchImpl('/api/resolve-merchant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain }),
      signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      host?: string;
      merchantId?: string;
      merchantCacheCount?: number;
    };
    if (data.ok && data.merchantId) {
      const host = normalizeDomain(data.host || domain) || domain;
      saveStoredMerchantRecord(domain, host, data.merchantId);
      return {
        host,
        merchantId: data.merchantId,
        merchantCacheCount: Number(data.merchantCacheCount ?? getDirectMerchantCacheCount()),
      };
    }
    return null;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return null;
  }
}

function mapDirectBonusError(err: unknown): { code: BonusLoadErrorCode; message: string } {
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  if (msg === 'rate-limited') {
    return { code: 'rate_limited', message: 'Rate limited (HTTP 429)' };
  }
  if (msg === 'cloudflare-blocked') {
    return { code: 'cloudflare', message: 'Blocked by Cloudflare / WAF' };
  }
  if (msg === 'empty-response') {
    return { code: 'empty_response', message: 'Site returned an empty response' };
  }
  if (msg === 'timeout') {
    return { code: 'timeout', message: 'Request timed out' };
  }
  if (msg === 'cors-or-unreachable') {
    return { code: 'dns_unreachable', message: 'Unreachable or blocked by browser CORS' };
  }
  if (msg === 'bad-json') {
    return { code: 'unsupported', message: 'No public bonus feed found' };
  }
  return { code: 'other', message: 'Could not load promotions' };
}

/**
 * Loads public promotions directly from the user's device network (mobile data / Wi-Fi).
 */
export async function loadPublicPromotionsDirect(
  rawDomain: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  bonuses: PublicBonus[];
  errorCode?: BonusLoadErrorCode;
  errorMessage?: string;
  cached: boolean;
  fetchedAt: number;
  merchantCacheCount: number;
}> {
  const domain = normalizeDomain(rawDomain);
  if (!isPublicDomain(domain)) {
    return {
      ok: false,
      bonuses: [],
      errorCode: 'other',
      errorMessage: 'Invalid domain',
      cached: false,
      fetchedAt: Date.now(),
      merchantCacheCount: getDirectMerchantCacheCount(),
    };
  }

  const cachedRec = loadStoredMerchantRecord(domain);
  let targetHost = cachedRec?.host || domain;
  let merchantId = cachedRec?.merchantId || '';
  let merchantCacheCount = getDirectMerchantCacheCount();

  try {
    let json = await postDirectCasinoApi(
      targetHost,
      {
        module: '/merchants/getPublicInfo',
        merchantId,
        accessId: '',
        accessToken: '',
        walletIsAdmin: '',
      },
      signal,
      fetchImpl
    );

    if (json.status !== 'SUCCESS' && isInvalidMerchantMessage(json)) {
      const resolved = await resolveMerchantIdHelper(domain, signal, fetchImpl);
      if (resolved) {
        targetHost = resolved.host;
        merchantId = resolved.merchantId;
        merchantCacheCount = resolved.merchantCacheCount;
        json = await postDirectCasinoApi(
          targetHost,
          {
            module: '/merchants/getPublicInfo',
            merchantId,
            accessId: '',
            accessToken: '',
            walletIsAdmin: '',
          },
          signal,
          fetchImpl
        );
      }
    }

    if (json.status !== 'SUCCESS' || !json.data || typeof json.data !== 'object') {
      return {
        ok: false,
        bonuses: [],
        errorCode: 'unsupported',
        errorMessage: isInvalidMerchantMessage(json)
          ? 'Merchant ID could not be resolved'
          : 'Public promotions feed did not return data',
        cached: false,
        fetchedAt: Date.now(),
        merchantCacheCount,
      };
    }

    const dataObj = json.data as Record<string, unknown>;
    const promos = Array.isArray(dataObj.promotions) ? dataObj.promotions : [];
    return {
      ok: true,
      bonuses: parsePublicPromotions(promos),
      cached: false,
      fetchedAt: Date.now(),
      merchantCacheCount,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    const mapped = mapDirectBonusError(err);
    return {
      ok: false,
      bonuses: [],
      errorCode: mapped.code,
      errorMessage: mapped.message,
      cached: false,
      fetchedAt: Date.now(),
      merchantCacheCount,
    };
  }
}

/**
 * Signs in and syncs account wallet/bonuses directly from the user's device network
 * (mobile data / Wi-Fi). Credentials never leave the browser to this app's server.
 */
export async function fetchCasinoAccountDirect(
  rawDomain: string,
  phoneRaw: string,
  passwordRaw: string,
  signal?: AbortSignal,
  preferredPhoneFormat?: PhoneFormatHint,
  fetchImpl: typeof fetch = fetch
): Promise<{
  result: AccountResult;
  matchedPhoneFormat?: PhoneFormatHint;
  merchantCacheCount: number;
}> {
  const domain = normalizeDomain(rawDomain);
  let merchantCacheCount = getDirectMerchantCacheCount();

  if (!isPublicDomain(domain)) {
    return {
      result: { ok: false, domain, code: 'other', message: 'Enter a real site domain' },
      merchantCacheCount,
    };
  }

  const phoneCandidates = orderPhoneCandidates(buildPhoneCandidates(phoneRaw), preferredPhoneFormat);
  if (!phoneCandidates.length) {
    return {
      result: {
        ok: false,
        domain,
        code: 'other',
        message: 'Enter the mobile number you use on these sites',
      },
      merchantCacheCount,
    };
  }

  const passwordTrimmed = passwordRaw.trim();
  if (passwordTrimmed.length < 4 || passwordTrimmed.length > 64) {
    return {
      result: { ok: false, domain, code: 'other', message: 'Password should be 4–64 characters' },
      merchantCacheCount,
    };
  }

  const passwordCandidates = Array.from(new Set([passwordTrimmed, passwordRaw]));
  const cachedRec = loadStoredMerchantRecord(domain);
  let targetHost = cachedRec?.host || domain;
  let merchantId = cachedRec?.merchantId || '';
  let attemptedMerchantResolve = false;

  try {
    let loginJson: Record<string, unknown> | null = null;
    let matchedMobile = '';
    let lastErrorMsg = 'Could not sign in';

    outer: for (const mobile of phoneCandidates) {
      for (const password of passwordCandidates) {
        let attempt = await postDirectCasinoApi(
          targetHost,
          {
            module: '/users/login',
            merchantId,
            accessId: '',
            accessToken: '',
            walletIsAdmin: '',
            mobile,
            password,
          },
          signal,
          fetchImpl
        );

        if (
          attempt.status !== 'SUCCESS' &&
          isInvalidMerchantMessage(attempt) &&
          !attemptedMerchantResolve
        ) {
          attemptedMerchantResolve = true;
          const resolved = await resolveMerchantIdHelper(domain, signal, fetchImpl);
          if (resolved) {
            targetHost = resolved.host;
            merchantId = resolved.merchantId;
            merchantCacheCount = resolved.merchantCacheCount;
            attempt = await postDirectCasinoApi(
              targetHost,
              {
                module: '/users/login',
                merchantId,
                accessId: '',
                accessToken: '',
                walletIsAdmin: '',
                mobile,
                password,
              },
              signal,
              fetchImpl
            );
          } else {
            return {
              result: {
                ok: false,
                domain,
                code: 'unsupported',
                message: 'Site requires a Merchant ID that could not be resolved',
              },
              merchantCacheCount,
            };
          }
        }

        if (attempt.status === 'SUCCESS') {
          loginJson = attempt;
          matchedMobile = mobile;
          break outer;
        }

        const errData =
          attempt.data && typeof attempt.data === 'object'
            ? (attempt.data as Record<string, unknown>)
            : null;
        lastErrorMsg = String(errData?.message ?? attempt.message ?? 'Could not sign in');
        const classified = classifyFailure(domain, lastErrorMsg);
        if (classified.code !== 'invalid_login') {
          return { result: classified, merchantCacheCount };
        }
      }
    }

    if (!loginJson) {
      return {
        result: classifyFailure(domain, lastErrorMsg),
        merchantCacheCount,
      };
    }

    const loginData =
      loginJson.data && typeof loginJson.data === 'object'
        ? (loginJson.data as Record<string, unknown>)
        : {};
    const accessId = String(loginData.id ?? '');
    const accessToken = String(loginData.token ?? '');
    if (!accessId || !accessToken) {
      return {
        result: {
          ok: false,
          domain,
          code: 'other',
          message: 'Sign-in did not return a session',
        },
        merchantCacheCount,
      };
    }

    const syncJson = await postDirectCasinoApi(
      targetHost,
      {
        module: '/users/syncData',
        merchantId,
        accessId,
        accessToken,
        walletIsAdmin: '',
        background: '1',
      },
      signal,
      fetchImpl
    );

    if (syncJson.status !== 'SUCCESS') {
      const sData =
        syncJson.data && typeof syncJson.data === 'object'
          ? (syncJson.data as Record<string, unknown>)
          : null;
      const msg = String(sData?.message ?? 'Signed in, but balances did not load');
      return {
        result: classifyFailure(domain, msg),
        merchantCacheCount,
      };
    }

    const userObj =
      syncJson.data && typeof syncJson.data === 'object'
        ? (syncJson.data as Record<string, unknown>)
        : {};

    return {
      result: parseSyncUser(domain, userObj),
      matchedPhoneFormat: matchedMobile ? classifyPhoneFormat(matchedMobile) : undefined,
      merchantCacheCount,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    const rawMsg = err instanceof Error ? err.message : 'Could not reach site';
    if (rawMsg === 'cloudflare-blocked') {
      return {
        result: {
          ok: false,
          domain,
          code: 'captcha',
          message: 'Blocked by Cloudflare / WAF',
        },
        merchantCacheCount,
      };
    }
    if (rawMsg === 'cors-or-unreachable') {
      return {
        result: {
          ok: false,
          domain,
          code: 'unreachable',
          message: 'Unreachable or blocked by browser CORS (try Server proxy)',
        },
        merchantCacheCount,
      };
    }
    return {
      result: classifyFailure(domain, rawMsg),
      merchantCacheCount,
    };
  }
}
