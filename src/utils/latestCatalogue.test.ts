import assert from 'node:assert/strict';
import test from 'node:test';
import { SiteGroup } from '../types';
import {
  LATEST_CATALOGUE_URL,
  mergeLatestDomainsIntoCustom,
  parseLatestCataloguePayload,
} from './vaultLogic';

test('LATEST_CATALOGUE_URL points to the public homepage catalogue endpoint', () => {
  assert.equal(
    LATEST_CATALOGUE_URL,
    'https://intel.bestpokieslist.online/public/homepage-catalogue.json'
  );
});

test('parseLatestCataloguePayload handles missing or non-array domains safely', () => {
  assert.deepEqual(parseLatestCataloguePayload(null), { rows: [], domains: [] });
  assert.deepEqual(parseLatestCataloguePayload({}), { rows: [], domains: [] });
  assert.deepEqual(parseLatestCataloguePayload({ domains: 'not-an-array' }), {
    rows: [],
    domains: [],
  });
});

test('parseLatestCataloguePayload filters invalid rows, applies defaults, sorts newest first, normalizes, and deduplicates', () => {
  const payload = {
    generatedAt: '2026-04-06T04:00:00.000Z',
    domains: [
      {
        domain: 'HTTPS://WWW.OlderSite.com/promo?ref=1',
        addedAt: '2026-04-01T10:00:00.000Z',
        group: 'Group A',
        community: 5,
        aliases: ['older.example.com', 123],
      },
      {
        domain: 'newest-site.com',
        addedAt: '2026-04-05T12:00:00.000Z',
      },
      {
        // Duplicate after normalization, older than first occurrence
        domain: 'https://newest-site.com/home',
        addedAt: '2026-04-02T09:00:00.000Z',
      },
      {
        // Non-public hostnames must be dropped
        domain: 'http://localhost:3000',
        addedAt: '2026-04-06T00:00:00.000Z',
      },
      {
        domain: '192.168.1.1',
        addedAt: '2026-04-06T00:00:00.000Z',
      },
      {
        // Missing addedAt -> dropped
        domain: 'missing-date.com',
      },
      {
        // Missing domain -> dropped
        addedAt: '2026-04-06T00:00:00.000Z',
      },
      null,
    ],
  };

  const parsed = parseLatestCataloguePayload(payload);

  // Kept rows must be sorted by addedAt descending and carry defaults for missing fields
  assert.equal(parsed.rows.length, 5);
  assert.equal(parsed.rows[0].addedAt, '2026-04-06T00:00:00.000Z');
  const newestRow = parsed.rows.find((r) => r.domain === 'newest-site.com');
  assert.ok(newestRow);
  assert.equal(newestRow.group, '');
  assert.equal(newestRow.community, 0);
  assert.deepEqual(newestRow.aliases, []);

  const olderRow = parsed.rows.find((r) => r.domain.includes('OlderSite'));
  assert.ok(olderRow);
  assert.equal(olderRow.group, 'Group A');
  assert.equal(olderRow.community, 5);
  assert.deepEqual(olderRow.aliases, ['older.example.com']);

  // Final normalized public domains: newest first, deduplicated, non-public dropped
  assert.deepEqual(parsed.domains, ['newest-site.com', 'oldersite.com']);
});

test('mergeLatestDomainsIntoCustom preserves existing entries untouched and appends new ones at the end with current timestamp', () => {
  const existingCustom = [
    { domain: 'alpha.com', group: SiteGroup.BEST, addedAt: '2025-01-01T00:00:00.000Z' },
    { domain: 'beta.com', group: SiteGroup.CUSTOM, addedAt: 'Imported' },
  ];

  const nowIso = '2026-04-06T09:30:00.000Z';
  const result = mergeLatestDomainsIntoCustom({
    existingDomains: ['alpha.com', 'beta.com'],
    currentCustom: existingCustom,
    incomingDomains: ['gamma.com', 'ALPHA.COM', 'delta.com', 'gamma.com'],
    nowIso,
  });

  assert.equal(result.addedCount, 2);
  assert.deepEqual(result.nextCustom, [
    { domain: 'alpha.com', group: SiteGroup.BEST, addedAt: '2025-01-01T00:00:00.000Z' },
    { domain: 'beta.com', group: SiteGroup.CUSTOM, addedAt: 'Imported' },
    { domain: 'gamma.com', group: SiteGroup.CUSTOM, addedAt: nowIso },
    { domain: 'delta.com', group: SiteGroup.CUSTOM, addedAt: nowIso },
  ]);

  // Existing objects remain untouched in place
  assert.strictEqual(result.nextCustom[0], existingCustom[0]);
  assert.strictEqual(result.nextCustom[1], existingCustom[1]);
});

test('mergeLatestDomainsIntoCustom returns 0 added and original array when all incoming domains already exist', () => {
  const existingCustom = [
    { domain: 'alpha.com', group: SiteGroup.CUSTOM, addedAt: '2025-01-01T00:00:00.000Z' },
  ];

  const result = mergeLatestDomainsIntoCustom({
    existingDomains: ['alpha.com'],
    currentCustom: existingCustom,
    incomingDomains: ['alpha.com'],
    nowIso: '2026-04-06T09:30:00.000Z',
  });

  assert.equal(result.addedCount, 0);
  assert.strictEqual(result.nextCustom, existingCustom);
});
