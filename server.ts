import express from 'express';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  buildPhoneCandidates,
  classifyFailure,
  isPublicDomain,
  normalizeDomain,
  parsePublicPromotions,
  parseSyncUser,
} from './src/utils/vaultLogic';
import {
  BonusLoadErrorCode,
  EgressIpInfo,
  PhoneFormatHint,
  PublicBonus,
  SiteStatus,
} from './src/types';
import {
  BONUS_FRESH_TTL_MS,
  EGRESS_IP_TTL_MS,
  STATUS_FEED_TTL_MS,
  TtlCache,
} from './src/utils/cacheUtils';
import {
  classifyPhoneFormat,
  DEFAULT_HOST_PACING_MS,
  orderPhoneCandidates,
  parseRetryAfterMs,
} from './src/utils/fetchReliability';
import {
  extractMerchantId,
  PUBLIC_BONUS_CACHE_MAX_ENTRIES,
} from './src/utils/bonusReliability';
import {
  AdvisorRequestBody,
  ServerSupervisorAdvisor,
  ServerSupervisorPolicyStore,
} from './src/server/supervisorAdvisor';
import { FaviconCacheStore } from './src/server/faviconCache';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ACTIVE_BROWSER_MASK = 'Chrome 120.0 · Win10 x64';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const SEC_CH_UA = '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"';

interface ResolvedMerchant {
  host: string;
  merchantId: string;
  supported: boolean;
  resolvedAt: number;
  failureCode?:
    | 'dns_unreachable'
    | 'cloudflare'
    | 'rate_limited'
    | 'empty_response'
    | 'empty_or_http_error'
    | 'blocked';
  failureMessage?: string;
}

class BonusLoadError extends Error {
  readonly code: BonusLoadErrorCode;
  constructor(code: BonusLoadErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const MAX_HOST_MAP_ENTRIES = 2000;
const merchantCache = new Map<string, ResolvedMerchant>();
const cookieJar = new Map<string, Map<string, string>>();
const hostLastRequestTs = new Map<string, number>();
const faviconCache = new FaviconCacheStore(path.resolve(__dirname, '.cache', 'favicons'));

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, maxEntries = MAX_HOST_MAP_ENTRIES): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

const serverSupervisorPolicy = new ServerSupervisorPolicyStore();
const serverSupervisorAdvisor = new ServerSupervisorAdvisor();
const statusesCache = new TtlCache<Record<string, SiteStatus>>({
  defaultTtlMs: STATUS_FEED_TTL_MS,
  maxEntries: 4,
});
const egressIpCache = new TtlCache<EgressIpInfo>({
  defaultTtlMs: EGRESS_IP_TTL_MS,
  maxEntries: 4,
});
const publicBonusCache = new TtlCache<PublicBonus[]>({
  defaultTtlMs: BONUS_FRESH_TTL_MS,
  maxEntries: PUBLIC_BONUS_CACHE_MAX_ENTRIES,
});

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80')
    );
  }
  return true;
}

async function checkPublicHost(host: string): Promise<'safe' | 'dns_fail' | 'blocked'> {
  const normalized = normalizeDomain(host);
  if (!isPublicDomain(normalized)) return 'blocked';
  try {
    const records = await dns.lookup(normalized, { all: true });
    if (!records.length) return 'dns_fail';
    return records.every((rec) => !isPrivateIp(rec.address)) ? 'safe' : 'blocked';
  } catch {
    return 'dns_fail';
  }
}

async function assertSafePublicHost(host: string): Promise<boolean> {
  return (await checkPublicHost(host)) === 'safe';
}

function getCookieHeader(host: string): string {
  const key = normalizeDomain(host);
  const bag = cookieJar.get(key);
  if (!bag || bag.size === 0) return '';
  return Array.from(bag.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function saveResponseCookies(host: string, res: Response): void {
  const key = normalizeDomain(host);
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const rawList = typeof getSetCookie === 'function' ? getSetCookie.call(res.headers) : [];
  if (!rawList.length) return;
  let bag = cookieJar.get(key);
  if (!bag) {
    bag = new Map<string, string>();
    setBoundedMap(cookieJar, key, bag);
  }
  for (const raw of rawList) {
    const first = raw.split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) {
      bag.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
    }
  }
}

function resetHostCookieJar(host: string): void {
  const key = normalizeDomain(host);
  if (key) {
    cookieJar.delete(key);
  }
}

async function paceHost(host: string, minGapMs?: number): Promise<void> {
  const key = normalizeDomain(host);
  const policyFloor = serverSupervisorPolicy.getHostPolicy(key).pacingFloorMs;
  const effectiveGapMs =
    typeof minGapMs === 'number'
      ? Math.max(60, Math.min(minGapMs, policyFloor))
      : Math.max(60, policyFloor || DEFAULT_HOST_PACING_MS);
  const now = Date.now();
  const last = hostLastRequestTs.get(key) ?? 0;
  const elapsed = now - last;
  if (elapsed < effectiveGapMs) {
    const jitter = 50 + Math.floor(Math.random() * 70);
    await new Promise((r) => setTimeout(r, effectiveGapMs - elapsed + jitter));
  }
  setBoundedMap(hostLastRequestTs, key, Date.now());
}

function documentHeaders(host: string): Record<string, string> {
  const cookie = getCookieHeader(host);
  return {
    'User-Agent': USER_AGENT,
    Accept:
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'Accept-Language': 'en-AU,en;q=0.9',
    'Sec-CH-UA': SEC_CH_UA,
    'Sec-CH-UA-Mobile': '?0',
    'Sec-CH-UA-Platform': '"Windows"',
    'Upgrade-Insecure-Requests': '1',
    ...(cookie ? { Cookie: cookie } : {}),
  };
}

function ajaxHeaders(host: string): Record<string, string> {
  const cookie = getCookieHeader(host);
  return {
    'User-Agent': USER_AGENT,
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'en-AU,en;q=0.9',
    Origin: `https://${host}`,
    Referer: `https://${host}/`,
    'X-Requested-With': 'XMLHttpRequest',
    'Sec-CH-UA': SEC_CH_UA,
    'Sec-CH-UA-Mobile': '?0',
    'Sec-CH-UA-Platform': '"Windows"',
    ...(cookie ? { Cookie: cookie } : {}),
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 10000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isCloudProviderName(text: string): boolean {
  const lower = text.toLowerCase();
  const keywords = [
    'google',
    'gcp',
    'amazon',
    'aws',
    'microsoft',
    'azure',
    'digitalocean',
    'linode',
    'vultr',
    'hetzner',
    'ovh',
    'choopa',
    'datacenter',
    'hosting',
  ];
  return keywords.some((k) => lower.includes(k));
}

async function fetchEgressIpInfo(): Promise<EgressIpInfo> {
  // 1. ipwho.is
  try {
    const t0 = Date.now();
    const res = await fetchWithTimeout(
      'https://ipwho.is/',
      { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
      5000
    );
    const pingMs = Math.max(1, Date.now() - t0);
    if (res.ok) {
      const json = (await res.json()) as Record<string, unknown>;
      if (json.success !== false && typeof json.ip === 'string' && json.ip.trim()) {
        const conn = (json.connection ?? {}) as Record<string, unknown>;
        const security = (json.security ?? {}) as Record<string, unknown>;
        const asnNum = Number(conn.asn ?? 0);
        const asnStr = asnNum > 0 ? `AS${asnNum}` : '';
        const ispRaw = String(conn.isp || conn.org || '').trim();
        const orgRaw = String(conn.org || '').trim();
        const ispLabel = ispRaw || orgRaw || 'Direct Network';
        const isCloud = Boolean(security.hosting) || isCloudProviderName(`${ispLabel} ${orgRaw}`);
        return {
          ip: json.ip.trim(),
          isp: ispLabel,
          asn: asnStr,
          countryCode: String(json.country_code ?? '').trim(),
          city: String(json.city ?? '').trim(),
          pingMs,
          activeMask: ACTIVE_BROWSER_MASK,
          isCloudOrHosting: isCloud,
          isLoading: false,
        };
      }
    }
  } catch {
    // fallback to next endpoint
  }

  // 2. ipapi.co
  try {
    const t0 = Date.now();
    const res = await fetchWithTimeout(
      'https://ipapi.co/json/',
      { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
      5000
    );
    const pingMs = Math.max(1, Date.now() - t0);
    if (res.ok) {
      const json = (await res.json()) as Record<string, unknown>;
      if (!json.error && typeof json.ip === 'string' && json.ip.trim()) {
        const orgRaw = String(json.org ?? '')
          .replace(/^AS\d+\s*/, '')
          .trim();
        const ispLabel = orgRaw || 'Direct Network';
        return {
          ip: json.ip.trim(),
          isp: ispLabel,
          asn: String(json.asn ?? '').trim(),
          countryCode: String(json.country_code ?? '').trim(),
          city: String(json.city ?? '').trim(),
          pingMs,
          activeMask: ACTIVE_BROWSER_MASK,
          isCloudOrHosting: isCloudProviderName(ispLabel),
          isLoading: false,
        };
      }
    }
  } catch {
    // fallback to next endpoint
  }

  // 3. api.ipify.org
  try {
    const t0 = Date.now();
    const res = await fetchWithTimeout(
      'https://api.ipify.org?format=json',
      { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
      5000
    );
    const pingMs = Math.max(1, Date.now() - t0);
    if (res.ok) {
      const json = (await res.json()) as Record<string, unknown>;
      if (typeof json.ip === 'string' && json.ip.trim()) {
        return {
          ip: json.ip.trim(),
          isp: 'Direct Egress',
          asn: '',
          countryCode: '',
          city: '',
          pingMs,
          activeMask: ACTIVE_BROWSER_MASK,
          isCloudOrHosting: false,
          isLoading: false,
        };
      }
    }
  } catch {
    // offline
  }

  return {
    ip: 'Unavailable',
    isp: 'Check network connection',
    asn: '',
    countryCode: '',
    city: '',
    pingMs: 0,
    activeMask: ACTIVE_BROWSER_MASK,
    isCloudOrHosting: false,
    isLoading: false,
    error: 'Could not resolve public IP',
  };
}

async function resolveMerchantEndpoint(domain: string): Promise<ResolvedMerchant> {
  const now = Date.now();
  const cached = merchantCache.get(domain);
  if (cached && cached.supported && now - cached.resolvedAt < 30 * 60 * 1000) {
    return cached;
  }

  let currentUrl = `https://${domain}/`;
  let resolved: ResolvedMerchant = {
    host: domain,
    merchantId: '',
    supported: false,
    resolvedAt: now,
  };

  for (let hop = 0; hop < 2; hop++) {
    const parsedUrl = new URL(currentUrl);
    const hostCheck = await checkPublicHost(parsedUrl.hostname);
    if (hostCheck !== 'safe') {
      resolved = {
        ...resolved,
        supported: false,
        resolvedAt: Date.now(),
        failureCode: hostCheck === 'dns_fail' ? 'dns_unreachable' : 'blocked',
        failureMessage:
          hostCheck === 'dns_fail'
            ? 'Domain is down or unreachable (DNS failed)'
            : 'Blocked host',
      };
      break;
    }

    await paceHost(parsedUrl.hostname);
    const res = await fetchWithTimeout(
      currentUrl,
      {
        method: 'GET',
        headers: documentHeaders(parsedUrl.hostname),
        redirect: 'follow',
      },
      10000
    );

    const finalHost = new URL(res.url || currentUrl).hostname.toLowerCase() || domain;
    saveResponseCookies(finalHost, res);
    const html = await res.text();

    const merchantId = extractMerchantId(html);
    const supported =
      Boolean(merchantId) || html.includes('api/v1/index.php') || html.includes('wallet/app.js');

    let failureCode: ResolvedMerchant['failureCode'];
    let failureMessage: string | undefined;
    if (!supported) {
      const isCloudflareBlock =
        res.status === 403 ||
        res.status === 503 ||
        /cf-browser-verification|just a moment|attention required|suspected phishing|challenge-platform/i.test(
          html
        );
      if (res.status === 429) {
        failureCode = 'rate_limited';
        failureMessage = 'Rate limited (HTTP 429)';
      } else if (isCloudflareBlock) {
        failureCode = 'cloudflare';
        failureMessage = 'Blocked by Cloudflare / WAF';
      } else if (res.status >= 400) {
        failureCode = 'empty_or_http_error';
        failureMessage = `Site returned HTTP ${res.status}`;
      } else if (html.trim().length < 50) {
        failureCode = 'empty_response';
        failureMessage = 'Site returned an empty response (possible IP cooldown)';
      }
    }

    resolved = {
      host: finalHost,
      merchantId,
      supported,
      resolvedAt: Date.now(),
      failureCode,
      failureMessage,
    };

    if (supported) break;

    const metaMatch = html.match(/url\s*=\s*['"]?(https?:\/\/[^'"\s>]+)/i);
    const jsMatch = html.match(/(?:window\.)?location(?:\.href)?\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
    const nextUrl = metaMatch?.[1] ?? jsMatch?.[1];
    if (!nextUrl) break;
    currentUrl = nextUrl;
  }

  if (resolved.supported && resolved.merchantId) {
    setBoundedMap(merchantCache, domain, resolved);
  }
  return resolved;
}

async function postCasinoApi(
  host: string,
  params: Record<string, string>
): Promise<Record<string, unknown>> {
  const safe = await assertSafePublicHost(host);
  if (!safe) throw new Error('blocked-host');

  const endpointPath = params.module || '/api/v1/index.php';
  if (
    serverSupervisorPolicy.isEndpointQuarantined(host, endpointPath) ||
    serverSupervisorPolicy.isEndpointQuarantined(host, '/api/v1/index.php')
  ) {
    throw new Error('endpoint-quarantined');
  }

  await paceHost(host);

  const hostPolicy = serverSupervisorPolicy.getHostPolicy(host);
  const maxAttempts = Math.max(1, Math.min(3, hostPolicy.retryBudget));
  const backoffCurve = Math.max(1, Math.min(4, hostPolicy.backoffCurve));

  const form = new URLSearchParams(params);
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchWithTimeout(
        `https://${host}/api/v1/index.php`,
        {
          method: 'POST',
          headers: ajaxHeaders(host),
          body: form.toString(),
          redirect: 'follow',
        },
        12000
      );
      saveResponseCookies(host, res);
      if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
        if (attempt < maxAttempts) {
          const retryWaitMs =
            parseRetryAfterMs(res.headers.get('retry-after')) ??
            Math.round(600 * Math.pow(backoffCurve, attempt));
          await new Promise((r) => setTimeout(r, Math.min(5000, retryWaitMs)));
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
      lastError = err instanceof Error ? err : new Error(String(err));
      if (
        lastError.message === 'rate-limited' ||
        lastError.message === 'cloudflare-blocked' ||
        lastError.message === 'endpoint-quarantined'
      ) {
        throw lastError;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, Math.round(350 * Math.pow(backoffCurve, attempt - 1))));
      }
    }
  }
  throw lastError ?? new Error('timeout');
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, merchantCacheCount: merchantCache.size });
  });

  app.get('/api/favicon', async (req, res) => {
    const rawDomain = typeof req.query.domain === 'string' ? req.query.domain : '';
    const entry = await faviconCache.getOrFetch(rawDomain, {
      userAgent: USER_AGENT,
      assertSafePublicHost,
    });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    if (!entry) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).end();
    }
    if (!entry.found || entry.data.length === 0) {
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.status(404).end();
    }
    res.setHeader('Content-Type', entry.contentType);
    res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    return res.status(200).send(entry.data);
  });

  app.get('/api/egress-ip', async (req, res) => {
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    if (!force) {
      const hit = egressIpCache.get('egress');
      if (hit) {
        return res.json({
          ...hit.value,
          merchantCacheCount: merchantCache.size,
          cached: true,
          fetchedAt: hit.fetchedAt,
        });
      }
    }
    const info = await egressIpCache.coalesce('egress', () => fetchEgressIpInfo());
    const now = Date.now();
    if (!info.error) {
      egressIpCache.set('egress', info, now);
    }
    return res.json({
      ...info,
      merchantCacheCount: merchantCache.size,
      cached: false,
      fetchedAt: now,
    });
  });

  app.post('/api/cache/clear', (_req, res) => {
    merchantCache.clear();
    cookieJar.clear();
    hostLastRequestTs.clear();
    publicBonusCache.clear();
    statusesCache.clear();
    egressIpCache.clear();
    serverSupervisorPolicy.resetToBaseline();
    res.json({ ok: true, merchantCacheCount: 0 });
  });

  app.post('/api/supervisor/policy', (req, res) => {
    const commands = Array.isArray(req.body?.commands) ? req.body.commands : [];
    const results = commands.map((cmd: Record<string, unknown>) =>
      serverSupervisorPolicy.applyCommand(
        {
          host: String(cmd?.host ?? '*'),
          action: String(cmd?.action ?? '') as never,
          params: (cmd?.params as Record<string, unknown>) ?? {},
          resetAll: Boolean(cmd?.resetAll),
          baselinePolicy: cmd?.baselinePolicy as
            | { pacingFloorMs?: number; backoffCurve?: number; retryBudget?: number }
            | undefined,
        },
        resetHostCookieJar
      )
    );
    res.json({
      ok: true,
      applied: results.filter((r: { applied: boolean }) => r.applied).length,
      serverConcurrency: serverSupervisorPolicy.getServerConcurrency(),
    });
  });

  app.post('/api/supervisor/advise', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body ?? {}) as AdvisorRequestBody;
    const outcome = await serverSupervisorAdvisor.advise(body, process.env.GEMINI_API_KEY);
    return res.json(outcome);
  });

  app.get('/api/statuses', async (req, res) => {
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    if (!force) {
      const hit = statusesCache.get('statuses');
      if (hit) {
        return res.json({
          statuses: hit.value,
          cached: true,
          fetchedAt: hit.fetchedAt,
        });
      }
    }

    try {
      const map = await statusesCache.coalesce('statuses', async () => {
        const response = await fetchWithTimeout(
          'https://intel.bestpokieslist.online/public/statuses',
          { headers: { Accept: 'application/json', 'User-Agent': USER_AGENT } },
          6000
        );
        if (!response.ok) {
          throw new Error(`statuses_http_${response.status}`);
        }
        const payload = (await response.json()) as unknown;
        const arr = Array.isArray(payload)
          ? payload
          : ((payload as Record<string, unknown>)?.domains as unknown[]) ??
            ((payload as Record<string, unknown>)?.statuses as unknown[]) ??
            [];
        const nextMap: Record<string, SiteStatus> = {};
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const domain = normalizeDomain(String(rec.domain ?? ''));
          if (!isPublicDomain(domain)) continue;
          const raw = String(rec.status ?? '').toLowerCase();
          if (raw === 'live' || raw === 'up' || raw === 'ok') nextMap[domain] = SiteStatus.LIVE;
          else if (raw === 'slow') nextMap[domain] = SiteStatus.SLOW;
          else if (raw === 'redirect') nextMap[domain] = SiteStatus.REDIRECT;
          else if (raw === 'dead' || raw === 'down') nextMap[domain] = SiteStatus.DEAD;
          else nextMap[domain] = SiteStatus.UNKNOWN;
        }
        return nextMap;
      });

      const fetchedAt = statusesCache.set('statuses', map);
      return res.json({ statuses: map, cached: false, fetchedAt });
    } catch {
      const stale = statusesCache.getStale('statuses');
      if (stale) {
        return res.json({
          statuses: stale.value,
          cached: true,
          stale: true,
          fetchedAt: stale.fetchedAt,
        });
      }
      return res.json({ statuses: {}, cached: false, fetchedAt: Date.now() });
    }
  });

  app.post('/api/check-status', async (req, res) => {
    const rawDomain = typeof req.body?.domain === 'string' ? req.body.domain : '';
    const domain = normalizeDomain(rawDomain);
    if (!isPublicDomain(domain)) {
      return res.status(400).json({ domain, status: SiteStatus.DEAD, ms: 0 });
    }
    const safe = await assertSafePublicHost(domain);
    if (!safe) {
      return res.json({ domain, status: SiteStatus.DEAD, ms: 0 });
    }

    const started = Date.now();
    try {
      await paceHost(domain, 60);
      const response = await fetchWithTimeout(
        `https://${domain}/`,
        {
          method: 'GET',
          headers: documentHeaders(domain),
          redirect: 'manual',
        },
        6500
      );
      const ms = Math.max(1, Date.now() - started);
      const code = response.status;
      let status = SiteStatus.DEAD;
      if (code >= 300 && code < 400) {
        status = SiteStatus.REDIRECT;
      } else if ((code >= 200 && code < 400) || code === 403 || code === 429) {
        status = ms > 2800 ? SiteStatus.SLOW : SiteStatus.LIVE;
      }
      return res.json({ domain, status, ms });
    } catch {
      return res.json({
        domain,
        status: SiteStatus.DEAD,
        ms: Math.max(1, Date.now() - started),
      });
    }
  });

  app.post('/api/resolve-merchant', async (req, res) => {
    const rawDomain = typeof req.body?.domain === 'string' ? req.body.domain : '';
    const domain = normalizeDomain(rawDomain);
    if (!isPublicDomain(domain)) {
      return res.status(400).json({
        ok: false,
        domain,
        host: domain,
        merchantId: '',
        merchantCacheCount: merchantCache.size,
      });
    }
    try {
      const endpoint = await resolveMerchantEndpoint(domain);
      return res.json({
        ok: Boolean(endpoint.merchantId),
        domain,
        host: endpoint.host || domain,
        merchantId: endpoint.merchantId || '',
        merchantCacheCount: merchantCache.size,
      });
    } catch {
      return res.json({
        ok: false,
        domain,
        host: domain,
        merchantId: '',
        merchantCacheCount: merchantCache.size,
      });
    }
  });

  app.post('/api/public-bonuses', async (req, res) => {
    const rawDomain = typeof req.body?.domain === 'string' ? req.body.domain : '';
    const force = Boolean(req.body?.force);
    const domain = normalizeDomain(rawDomain);
    if (!isPublicDomain(domain)) {
      return res.status(400).json({
        ok: false,
        domain,
        bonuses: [],
        cached: false,
        fetchedAt: Date.now(),
        merchantCacheCount: merchantCache.size,
      });
    }

    if (!force) {
      const hit = publicBonusCache.get(domain);
      if (hit) {
        return res.json({
          ok: true,
          domain,
          bonuses: hit.value,
          cached: true,
          fetchedAt: hit.fetchedAt,
          merchantCacheCount: merchantCache.size,
        });
      }
    }

    try {
      const bonuses = await publicBonusCache.coalesce(domain, async () => {
        const cachedMerchant = merchantCache.get(domain);
        let targetHost = cachedMerchant?.host || domain;
        let merchantId = cachedMerchant?.merchantId || '';

        let json: Record<string, unknown> | null = null;
        try {
          json = await postCasinoApi(targetHost, {
            module: '/merchants/getPublicInfo',
            merchantId,
            accessId: '',
            accessToken: '',
            walletIsAdmin: '',
          });
        } catch {
          json = null;
        }

        const errData =
          json?.data && typeof json.data === 'object'
            ? (json.data as Record<string, unknown>)
            : null;
        const errMsg = String(errData?.message ?? json?.message ?? '').toLowerCase();
        const needsMerchantResolve =
          !json ||
          (json.status !== 'SUCCESS' &&
            (errMsg.includes('invalid merchant') || errMsg.includes('merchant not found')));

        if (needsMerchantResolve) {
          const endpoint = await resolveMerchantEndpoint(domain);
          if (!endpoint.merchantId) {
            if (endpoint.failureCode === 'rate_limited') {
              throw new BonusLoadError(
                'rate_limited',
                endpoint.failureMessage || 'Rate limited (HTTP 429)'
              );
            }
            if (endpoint.failureCode === 'cloudflare') {
              throw new BonusLoadError(
                'cloudflare',
                endpoint.failureMessage || 'Blocked by Cloudflare / WAF'
              );
            }
            if (endpoint.failureCode === 'empty_response') {
              throw new BonusLoadError(
                'empty_response',
                endpoint.failureMessage || 'Site returned an empty response'
              );
            }
            if (
              endpoint.failureCode === 'dns_unreachable' ||
              endpoint.failureCode === 'empty_or_http_error'
            ) {
              throw new BonusLoadError(
                'dns_unreachable',
                endpoint.failureMessage || 'Domain is down or unreachable'
              );
            }
            throw new BonusLoadError('unsupported', 'No public bonus feed found on homepage');
          }
          targetHost = endpoint.host;
          merchantId = endpoint.merchantId;
          json = await postCasinoApi(targetHost, {
            module: '/merchants/getPublicInfo',
            merchantId,
            accessId: '',
            accessToken: '',
            walletIsAdmin: '',
          });
        }

        if (!json || json.status !== 'SUCCESS' || !json.data || typeof json.data !== 'object') {
          throw new BonusLoadError('unsupported', 'Public promotions feed did not return data');
        }
        const dataObj = json.data as Record<string, unknown>;
        const promos = Array.isArray(dataObj.promotions) ? dataObj.promotions : [];
        return parsePublicPromotions(promos);
      });

      const fetchedAt = publicBonusCache.set(domain, bonuses);
      return res.json({
        ok: true,
        domain,
        bonuses,
        cached: false,
        fetchedAt,
        merchantCacheCount: merchantCache.size,
      });
    } catch (err) {
      let errorCode: BonusLoadErrorCode = 'other';
      let errorMessage = 'Could not load promotions';
      if (err instanceof BonusLoadError) {
        errorCode = err.code;
        errorMessage = err.message;
      } else if (err instanceof Error) {
        const msg = err.message.toLowerCase();
        if (msg === 'rate-limited') {
          errorCode = 'rate_limited';
          errorMessage = 'Rate limited (HTTP 429)';
        } else if (msg === 'cloudflare-blocked') {
          errorCode = 'cloudflare';
          errorMessage = 'Blocked by Cloudflare / WAF';
        } else if (msg === 'empty-response') {
          errorCode = 'empty_response';
          errorMessage = 'Site returned an empty response';
        } else if (err.name === 'AbortError' || msg.includes('timeout') || msg.includes('abort')) {
          errorCode = 'timeout';
          errorMessage = 'Request timed out';
        } else if (msg.includes('enotfound') || msg.includes('econn') || msg.includes('fetch failed')) {
          errorCode = 'dns_unreachable';
          errorMessage = 'Domain is down or unreachable';
        }
      }
      return res.json({
        ok: false,
        domain,
        bonuses: [],
        errorCode,
        errorMessage,
        cached: false,
        fetchedAt: Date.now(),
        merchantCacheCount: merchantCache.size,
      });
    }
  });

  app.post('/api/fetch-account', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawDomain = typeof req.body?.domain === 'string' ? req.body.domain : '';
    const phoneRaw = typeof req.body?.phone === 'string' ? req.body.phone : '';
    const passwordRaw = typeof req.body?.password === 'string' ? req.body.password : '';
    const rawPreferredFormat = req.body?.preferredPhoneFormat;
    const preferredPhoneFormat: PhoneFormatHint | undefined =
      rawPreferredFormat === 'local_04' ||
      rawPreferredFormat === 'intl_61' ||
      rawPreferredFormat === 'raw'
        ? rawPreferredFormat
        : undefined;

    const domain = normalizeDomain(rawDomain);
    if (!isPublicDomain(domain)) {
      return res.json({
        result: { ok: false, domain, code: 'other', message: 'Enter a real site domain' },
        merchantCacheCount: merchantCache.size,
      });
    }

    const phoneCandidates = orderPhoneCandidates(
      buildPhoneCandidates(phoneRaw),
      preferredPhoneFormat
    );
    if (!phoneCandidates.length) {
      return res.json({
        result: {
          ok: false,
          domain,
          code: 'other',
          message: 'Enter the mobile number you use on these sites',
        },
        merchantCacheCount: merchantCache.size,
      });
    }

    const passwordTrimmed = passwordRaw.trim();
    if (passwordTrimmed.length < 4 || passwordTrimmed.length > 64) {
      return res.json({
        result: { ok: false, domain, code: 'other', message: 'Password should be 4–64 characters' },
        merchantCacheCount: merchantCache.size,
      });
    }

    const passwordCandidates = Array.from(new Set([passwordTrimmed, passwordRaw]));

    try {
      const endpoint = await resolveMerchantEndpoint(domain);
      if (!endpoint.supported) {
        if (
          endpoint.failureCode === 'dns_unreachable' ||
          endpoint.failureCode === 'empty_or_http_error' ||
          endpoint.failureCode === 'empty_response'
        ) {
          return res.json({
            result: {
              ok: false,
              domain,
              code: 'unreachable',
              message: endpoint.failureMessage || 'Domain is down or unreachable',
            },
            merchantCacheCount: merchantCache.size,
          });
        }
        if (endpoint.failureCode === 'rate_limited') {
          return res.json({
            result: {
              ok: false,
              domain,
              code: 'rate_limited',
              message: endpoint.failureMessage || 'Rate limited (HTTP 429)',
            },
            merchantCacheCount: merchantCache.size,
          });
        }
        if (endpoint.failureCode === 'cloudflare') {
          return res.json({
            result: {
              ok: false,
              domain,
              code: 'captcha',
              message: endpoint.failureMessage || 'Blocked by Cloudflare / WAF',
            },
            merchantCacheCount: merchantCache.size,
          });
        }
        if (endpoint.failureCode === 'blocked') {
          return res.json({
            result: {
              ok: false,
              domain,
              code: 'other',
              message: endpoint.failureMessage || 'Blocked host',
            },
            merchantCacheCount: merchantCache.size,
          });
        }
        return res.json({
          result: {
            ok: false,
            domain,
            code: 'unsupported',
            message: 'Landing page or no wallet login found on homepage',
          },
          merchantCacheCount: merchantCache.size,
        });
      }

      let loginJson: Record<string, unknown> | null = null;
      let matchedMobile = '';
      let lastErrorMsg = 'Could not sign in';

      outer: for (const mobile of phoneCandidates) {
        for (const password of passwordCandidates) {
          const attempt = await postCasinoApi(endpoint.host, {
            module: '/users/login',
            merchantId: endpoint.merchantId,
            accessId: '',
            accessToken: '',
            walletIsAdmin: '',
            mobile,
            password,
          });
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
            return res.json({ result: classified, merchantCacheCount: merchantCache.size });
          }
        }
      }

      if (!loginJson) {
        return res.json({
          result: classifyFailure(domain, lastErrorMsg),
          merchantCacheCount: merchantCache.size,
        });
      }

      const loginData =
        loginJson.data && typeof loginJson.data === 'object'
          ? (loginJson.data as Record<string, unknown>)
          : {};
      const accessId = String(loginData.id ?? '');
      const accessToken = String(loginData.token ?? '');
      if (!accessId || !accessToken) {
        return res.json({
          result: {
            ok: false,
            domain,
            code: 'other',
            message: 'Sign-in did not return a session',
          },
          merchantCacheCount: merchantCache.size,
        });
      }

      const syncJson = await postCasinoApi(endpoint.host, {
        module: '/users/syncData',
        merchantId: endpoint.merchantId,
        accessId,
        accessToken,
        walletIsAdmin: '',
        background: '1',
      });

      if (syncJson.status !== 'SUCCESS') {
        const sData =
          syncJson.data && typeof syncJson.data === 'object'
            ? (syncJson.data as Record<string, unknown>)
            : null;
        const msg = String(sData?.message ?? 'Signed in, but balances did not load');
        return res.json({
          result: classifyFailure(domain, msg),
          merchantCacheCount: merchantCache.size,
        });
      }

      const userObj =
        syncJson.data && typeof syncJson.data === 'object'
          ? (syncJson.data as Record<string, unknown>)
          : {};

      return res.json({
        result: parseSyncUser(domain, userObj),
        matchedPhoneFormat: matchedMobile ? classifyPhoneFormat(matchedMobile) : undefined,
        merchantCacheCount: merchantCache.size,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not reach site';
      return res.json({
        result: classifyFailure(domain, message),
        merchantCacheCount: merchantCache.size,
      });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : undefined,
      },
      appType: 'spa',
    });

    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    app.use(vite.middlewares);
  }

  const port = 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Pokies Vault running on http://0.0.0.0:${port}`);
  });
}

startServer();
