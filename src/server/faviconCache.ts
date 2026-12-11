import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isPublicDomain, normalizeDomain } from '../utils/vaultLogic';
import { TtlCache } from '../utils/cacheUtils';

export const FAVICON_HIT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const FAVICON_MISS_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const FAVICON_MAX_BYTES = 512 * 1024; // 512 KB cap
export const FAVICON_MEMORY_MAX_ENTRIES = 2000;

const SAFE_RASTER_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

export interface CachedFaviconEntry {
  found: boolean;
  contentType: string;
  data: Buffer;
}

interface DiskFaviconMeta {
  domain: string;
  found: boolean;
  contentType: string;
  fetchedAt: number;
}

export function sanitizeFaviconContentType(rawHeader: string | null | undefined): string | null {
  if (!rawHeader) return null;
  const base = rawHeader.split(';')[0].trim().toLowerCase();
  if (!SAFE_RASTER_TYPES.has(base)) return null;
  return base === 'image/jpg' ? 'image/jpeg' : base;
}

export function isValidFaviconDomain(raw: string): string | null {
  const domain = normalizeDomain(raw);
  if (!domain || !isPublicDomain(domain)) return null;
  if (!/^[a-z0-9.-]+$/.test(domain) || domain.length > 253) return null;
  return domain;
}

export function resolveSafeCachePaths(
  baseDir: string,
  domain: string
): { binPath: string; metaPath: string } {
  const resolvedBase = path.resolve(baseDir);
  const hash = crypto.createHash('sha256').update(domain).digest('hex');
  const binPath = path.resolve(resolvedBase, `${hash}.bin`);
  const metaPath = path.resolve(resolvedBase, `${hash}.meta.json`);
  const boundary = resolvedBase + path.sep;
  if (!binPath.startsWith(boundary) || !metaPath.startsWith(boundary)) {
    throw new Error('Invalid favicon cache path');
  }
  return { binPath, metaPath };
}

export function sniffImageContentType(buf: Buffer): string | null {
  if (buf.length < 4) return null;
  // PNG: 89 50 4E 47
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: 47 49 46 38
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return 'image/gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  // ICO: 00 00 01 00
  if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return 'image/x-icon';
  }
  return null;
}

export interface FaviconFetchDeps {
  userAgent: string;
  assertSafePublicHost: (host: string) => Promise<boolean>;
  fetchFn?: typeof fetch;
}

export class FaviconCacheStore {
  private readonly cacheDir: string;
  private readonly memory = new TtlCache<CachedFaviconEntry>({
    defaultTtlMs: FAVICON_HIT_TTL_MS,
    maxEntries: FAVICON_MEMORY_MAX_ENTRIES,
  });
  private dirReady: Promise<void> | null = null;

  constructor(cacheDir: string) {
    this.cacheDir = path.resolve(cacheDir);
  }

  private async ensureDir(): Promise<void> {
    if (!this.dirReady) {
      this.dirReady = fs.mkdir(this.cacheDir, { recursive: true }).then(() => undefined);
    }
    return this.dirReady;
  }

  private async readFromDisk(domain: string): Promise<CachedFaviconEntry | null> {
    try {
      const { binPath, metaPath } = resolveSafeCachePaths(this.cacheDir, domain);
      const rawMeta = await fs.readFile(metaPath, 'utf8');
      const meta = JSON.parse(rawMeta) as DiskFaviconMeta;
      if (meta.domain !== domain || typeof meta.fetchedAt !== 'number') return null;

      const ttl = meta.found ? FAVICON_HIT_TTL_MS : FAVICON_MISS_TTL_MS;
      if (Date.now() - meta.fetchedAt > ttl) return null;

      if (!meta.found) {
        return { found: false, contentType: '', data: Buffer.alloc(0) };
      }

      const contentType = sanitizeFaviconContentType(meta.contentType);
      if (!contentType) return null;

      const data = await fs.readFile(binPath);
      if (data.length === 0 || data.length > FAVICON_MAX_BYTES) return null;

      return { found: true, contentType, data };
    } catch {
      return null;
    }
  }

  private async writeToDisk(domain: string, entry: CachedFaviconEntry): Promise<void> {
    try {
      await this.ensureDir();
      const { binPath, metaPath } = resolveSafeCachePaths(this.cacheDir, domain);
      const meta: DiskFaviconMeta = {
        domain,
        found: entry.found,
        contentType: entry.contentType,
        fetchedAt: Date.now(),
      };
      if (entry.found && entry.data.length > 0) {
        await fs.writeFile(binPath, entry.data);
      }
      await fs.writeFile(metaPath, JSON.stringify(meta), 'utf8');
    } catch {
      // Disk cache is best-effort; memory cache still serves requests
    }
  }

  private async tryFetchImage(
    url: string,
    userAgent: string,
    fetchFn: typeof fetch,
    timeoutMs: number
  ): Promise<CachedFaviconEntry | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(url, {
        method: 'GET',
        headers: {
          'User-Agent': userAgent,
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/x-icon,image/*;q=0.8',
        },
        redirect: 'follow',
        signal: controller.signal,
      });

      // Strictly require HTTP 200 (Google S2 returns 404 with a default globe PNG)
      if (res.status !== 200) return null;

      const contentLengthHeader = res.headers.get('content-length');
      if (contentLengthHeader) {
        const declared = Number(contentLengthHeader);
        if (Number.isFinite(declared) && declared > FAVICON_MAX_BYTES) return null;
      }

      const arr = await res.arrayBuffer();
      if (arr.byteLength < 32 || arr.byteLength > FAVICON_MAX_BYTES) return null;

      const data = Buffer.from(arr);
      const headerType = sanitizeFaviconContentType(res.headers.get('content-type'));
      const sniffedType = sniffImageContentType(data);
      const contentType = sniffedType ?? headerType;
      if (!contentType) return null;

      return { found: true, contentType, data };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async getOrFetch(
    rawDomain: string,
    deps: FaviconFetchDeps
  ): Promise<CachedFaviconEntry | null> {
    const domain = isValidFaviconDomain(rawDomain);
    if (!domain) return null;

    const memHit = this.memory.get(domain);
    if (memHit) return memHit.value;

    return this.memory.coalesce(domain, async () => {
      const diskHit = await this.readFromDisk(domain);
      if (diskHit) {
        this.memory.set(
          domain,
          diskHit,
          Date.now(),
          diskHit.found ? FAVICON_HIT_TTL_MS : FAVICON_MISS_TTL_MS
        );
        return diskHit;
      }

      const fetchFn = deps.fetchFn ?? fetch;

      // 1. Primary: bestpokieslist Intel favicon store (pre-crawled for this catalogue)
      let result = await this.tryFetchImage(
        `https://intel.bestpokieslist.online/favicon/${encodeURIComponent(domain)}`,
        deps.userAgent,
        fetchFn,
        4500
      );

      // 2. Fallback: Google S2 (strictly HTTP 200 only — skips 404 default globe)
      if (!result) {
        result = await this.tryFetchImage(
          `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`,
          deps.userAgent,
          fetchFn,
          3500
        );
      }

      // 3. Final fallback: direct site /favicon.ico (only after SSRF-safe public host check)
      if (!result && (await deps.assertSafePublicHost(domain))) {
        result = await this.tryFetchImage(
          `https://${domain}/favicon.ico`,
          deps.userAgent,
          fetchFn,
          3500
        );
      }

      const entry: CachedFaviconEntry =
        result ?? { found: false, contentType: '', data: Buffer.alloc(0) };

      const ttl = entry.found ? FAVICON_HIT_TTL_MS : FAVICON_MISS_TTL_MS;
      this.memory.set(domain, entry, Date.now(), ttl);
      await this.writeToDisk(domain, entry);
      return entry;
    });
  }

  clearMemory(): void {
    this.memory.clear();
  }
}
