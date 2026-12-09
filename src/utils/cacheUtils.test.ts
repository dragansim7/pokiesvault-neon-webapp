import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountResult } from '../types';
import {
  BONUS_FRESH_TTL_MS,
  formatRelativeAge,
  mergeAccountResults,
  partitionStaleBonusDomains,
  TtlCache,
} from './cacheUtils';

test('TtlCache hits before expiry, misses after expiry, and supports getStale', () => {
  const cache = new TtlCache<string>({ defaultTtlMs: 1000, maxEntries: 3 });
  const t0 = 10_000;

  cache.set('a', 'alpha', t0);
  const hit = cache.get('a', t0 + 999);
  assert.ok(hit);
  assert.equal(hit.value, 'alpha');
  assert.equal(hit.fetchedAt, t0);
  assert.equal(hit.fresh, true);

  assert.equal(cache.get('a', t0 + 1000), undefined);

  const stale = cache.getStale('a', t0 + 5000);
  assert.ok(stale);
  assert.equal(stale.value, 'alpha');
  assert.equal(stale.fresh, false);
});

test('TtlCache enforces maxEntries FIFO eviction and clear()', () => {
  const cache = new TtlCache<number>({ defaultTtlMs: 60_000, maxEntries: 2 });
  const t0 = 1000;

  cache.set('k1', 1, t0);
  cache.set('k2', 2, t0);
  cache.set('k3', 3, t0);

  assert.equal(cache.size, 2);
  assert.equal(cache.get('k1', t0), undefined);
  assert.equal(cache.get('k2', t0)?.value, 2);
  assert.equal(cache.get('k3', t0)?.value, 3);

  cache.clear();
  assert.equal(cache.size, 0);
});

test('TtlCache.coalesce deduplicates concurrent loaders and clears after failure', async () => {
  const cache = new TtlCache<string>({ defaultTtlMs: 60_000 });
  let calls = 0;

  const loader = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return `result-${calls}`;
  };

  const [r1, r2, r3] = await Promise.all([
    cache.coalesce('same-key', loader),
    cache.coalesce('same-key', loader),
    cache.coalesce('same-key', loader),
  ]);

  assert.equal(calls, 1);
  assert.equal(r1, 'result-1');
  assert.equal(r2, 'result-1');
  assert.equal(r3, 'result-1');

  // After rejection, next call should run fresh
  let failCalls = 0;
  await assert.rejects(
    cache.coalesce('err-key', async () => {
      failCalls += 1;
      throw new Error('boom');
    }),
    /boom/
  );
  const recovered = await cache.coalesce('err-key', async () => {
    failCalls += 1;
    return 'recovered';
  });
  assert.equal(failCalls, 2);
  assert.equal(recovered, 'recovered');
});

test('partitionStaleBonusDomains skips fresh (<30m) cached domains and fetches stale or legacy ones', () => {
  const now = 1_700_000_000_000;
  const bonusCache: Record<string, unknown[]> = {
    'fresh.com': [{ id: '1' }],
    'stale.com': [{ id: '2' }],
    'legacy.com': [{ id: '3' }],
  };
  const bonusMeta: Record<string, number> = {
    'fresh.com': now - 10 * 60 * 1000, // 10m ago
    'stale.com': now - BONUS_FRESH_TTL_MS, // exactly 30m ago -> stale
    'orphan-meta.com': now - 1 * 60 * 1000, // meta exists but no cache entry
  };

  const { toFetch, skipped } = partitionStaleBonusDomains(
    ['fresh.com', 'stale.com', 'legacy.com', 'unloaded.com', 'orphan-meta.com'],
    bonusMeta,
    bonusCache,
    now
  );

  assert.deepEqual(skipped, ['fresh.com']);
  assert.deepEqual(toFetch, ['stale.com', 'legacy.com', 'unloaded.com', 'orphan-meta.com']);
});

test('mergeAccountResults updates checked domains without dropping untouched cached rows', () => {
  const previous: AccountResult[] = [
    {
      ok: true,
      domain: 'alpha.com',
      hasData: true,
      cash: 25,
      cashWalletName: 'Main',
      wallets: [],
      availableBonuses: [],
      fetchedAt: 100,
    },
    {
      ok: true,
      domain: 'beta.com',
      hasData: true,
      cash: 50,
      cashWalletName: 'Main',
      wallets: [],
      availableBonuses: [],
      fetchedAt: 100,
    },
  ];

  const incoming: AccountResult[] = [
    {
      ok: true,
      domain: 'https://BETA.COM/',
      hasData: true,
      cash: 77.5,
      cashWalletName: 'Main',
      wallets: [],
      availableBonuses: [],
      fetchedAt: 200,
    },
    {
      ok: false,
      domain: 'gamma.com',
      code: 'invalid_login',
      message: 'Wrong password',
      fetchedAt: 200,
    },
  ];

  const merged = mergeAccountResults(previous, incoming);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].domain, 'alpha.com');
  assert.equal(merged[0].ok && merged[0].cash, 25);

  const beta = merged.find((r) => r.domain.toLowerCase().includes('beta.com'));
  assert.ok(beta && beta.ok);
  assert.equal(beta.cash, 77.5);
  assert.equal(beta.fetchedAt, 200);

  const gamma = merged.find((r) => r.domain === 'gamma.com');
  assert.ok(gamma && !gamma.ok);
});

test('formatRelativeAge formats compact human-readable ages safely', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatRelativeAge(undefined, now), '');
  assert.equal(formatRelativeAge(0, now), '');
  assert.equal(formatRelativeAge(Number.NaN, now), '');
  assert.equal(formatRelativeAge(now - 15_000, now), 'just now');
  assert.equal(formatRelativeAge(now - 12 * 60_000, now), '12m ago');
  assert.equal(formatRelativeAge(now - 2 * 3_600_000, now), '2h ago');
  assert.equal(formatRelativeAge(now - 3 * 86_400_000, now), '3d ago');
});
