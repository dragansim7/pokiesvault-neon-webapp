import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  FaviconCacheStore,
  isValidFaviconDomain,
  resolveSafeCachePaths,
  sanitizeFaviconContentType,
  sniffImageContentType,
} from './faviconCache';

const FAKE_PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 0x2a),
]);

describe('faviconCache security & caching', () => {
  it('validates public domains and rejects private, localhost, and traversal inputs', () => {
    assert.equal(isValidFaviconDomain('https://WWW.Yes68.vip/promo'), 'yes68.vip');
    assert.equal(isValidFaviconDomain('localhost'), null);
    assert.equal(isValidFaviconDomain('127.0.0.1'), null);
    assert.equal(isValidFaviconDomain('169.254.169.254'), null);
    assert.equal(isValidFaviconDomain('../etc/passwd'), null);
    assert.equal(isValidFaviconDomain(''), null);
  });

  it('allows safe raster image MIME types and blocks SVG/HTML/JS', () => {
    assert.equal(sanitizeFaviconContentType('image/png; charset=utf-8'), 'image/png');
    assert.equal(sanitizeFaviconContentType('image/jpg'), 'image/jpeg');
    assert.equal(sanitizeFaviconContentType('image/x-icon'), 'image/x-icon');
    assert.equal(sanitizeFaviconContentType('image/svg+xml'), null);
    assert.equal(sanitizeFaviconContentType('text/html'), null);
    assert.equal(sanitizeFaviconContentType('application/javascript'), null);
  });

  it('sniffs PNG/JPEG/ICO signatures and confines disk cache paths inside baseDir', () => {
    assert.equal(sniffImageContentType(FAKE_PNG), 'image/png');
    assert.equal(sniffImageContentType(Buffer.from('<html>not image</html>')), null);

    const base = path.join(os.tmpdir(), 'pv-favicon-boundary-test');
    const { binPath, metaPath } = resolveSafeCachePaths(base, 'yes68.vip');
    assert.ok(binPath.startsWith(path.resolve(base) + path.sep));
    assert.ok(metaPath.startsWith(path.resolve(base) + path.sep));
  });

  it('fetches from Intel primary, persists to disk, and serves subsequent reads without re-fetching', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pv-fav-'));
    try {
      let fetchCalls = 0;
      const mockFetch = (async () => {
        fetchCalls += 1;
        return new Response(FAKE_PNG, {
          status: 200,
          headers: { 'content-type': 'image/png' },
        });
      }) as unknown as typeof fetch;

      const store1 = new FaviconCacheStore(tmpDir);
      const first = await store1.getOrFetch('yes68.vip', {
        userAgent: 'test-agent',
        assertSafePublicHost: async () => true,
        fetchFn: mockFetch,
      });

      assert.ok(first?.found);
      assert.equal(first?.contentType, 'image/png');
      assert.equal(fetchCalls, 1);

      // Fresh store instance (simulating server restart) should hit disk cache with 0 fetches
      const store2 = new FaviconCacheStore(tmpDir);
      const second = await store2.getOrFetch('yes68.vip', {
        userAgent: 'test-agent',
        assertSafePublicHost: async () => true,
        fetchFn: mockFetch,
      });

      assert.ok(second?.found);
      assert.equal(second?.contentType, 'image/png');
      assert.equal(fetchCalls, 1);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
