import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AccountResult,
  BonusKind,
  BonusMode,
  BonusSlot,
  DomainCheck,
  DomainLoginHint,
  ManualCheckFlag,
  PublicBonus,
  SiteGroup,
  SiteStatus,
  SortMode,
  VaultState,
  ViewMode,
} from '../types';
import {
  computeIntelCounts,
  filterIntelDomains,
  purgeDomainsFromVault,
} from './domainState';

test('computeIntelCounts and filterIntelDomains accurately filter by clicked status block and search text', () => {
  const domains = ['up1.com', 'down1.com', 'down2.com', 'slow1.com', 'redir1.com', 'unknown1.com'];
  const intelChecks: Record<string, DomainCheck> = {
    'up1.com': { status: SiteStatus.LIVE, ms: 120, timestamp: 1000 },
    'down1.com': { status: SiteStatus.DEAD, ms: 0, timestamp: 1000 },
    'down2.com': { status: SiteStatus.DEAD, ms: 0, timestamp: 1000 },
    'slow1.com': { status: SiteStatus.SLOW, ms: 3200, timestamp: 1000 },
    'redir1.com': { status: SiteStatus.REDIRECT, ms: 150, timestamp: 1000 },
  };
  const siteStatuses: Record<string, SiteStatus> = {};

  const counts = computeIntelCounts(domains, intelChecks, siteStatuses);
  assert.deepEqual(counts, { total: 6, up: 1, slow: 1, redirect: 1, down: 2 });

  // Filter by Down block
  const downOnly = filterIntelDomains({
    domains,
    query: '',
    statusFilter: SiteStatus.DEAD,
    intelChecks,
    siteStatuses,
  });
  assert.deepEqual(downOnly, ['down1.com', 'down2.com']);

  // Combine Down block + search query
  const downSearch = filterIntelDomains({
    domains,
    query: 'down2',
    statusFilter: SiteStatus.DEAD,
    intelChecks,
    siteStatuses,
  });
  assert.deepEqual(downSearch, ['down2.com']);

  // Clearing status filter returns full list
  const all = filterIntelDomains({
    domains,
    query: '',
    statusFilter: null,
    intelChecks,
    siteStatuses,
  });
  assert.equal(all.length, 6);
});

test('purgeDomainsFromVault completely removes selected domains from every state slice with zero stale leftovers', () => {
  const vaultState: VaultState = {
    visited: ['keep.com', 'drop.com'],
    mine: ['keep.com', 'drop.com'],
    custom: [
      { domain: 'keep.com', group: SiteGroup.CUSTOM, addedAt: 'Now' },
      { domain: 'drop.com', group: SiteGroup.CUSTOM, addedAt: 'Now' },
    ],
    phone: '',
    password: '',
    fallbacks: [],
    lastFetch: {
      timestamp: 1234,
      rows: [
        {
          ok: true,
          domain: 'keep.com',
          hasData: true,
          cash: 50,
          cashWalletName: 'Main',
          wallets: [],
          availableBonuses: [],
        },
        {
          ok: false,
          domain: 'drop.com',
          code: 'unreachable',
          message: 'Down',
        },
      ],
    },
    viewMode: ViewMode.GROUPS,
    notVisited: false,
    wallets: false,
    mineOnly: false,
    sortMode: SortMode.DEFAULT,
    bonusMode: BonusMode.NONE,
    themeId: 'vault',
  };

  const currentFetchRows: AccountResult[] = [...(vaultState.lastFetch?.rows ?? [])];
  const intelChecks: Record<string, DomainCheck> = {
    'keep.com': { status: SiteStatus.LIVE, ms: 90, timestamp: 1 },
    'drop.com': { status: SiteStatus.DEAD, ms: 0, timestamp: 1 },
  };
  const siteStatuses: Record<string, SiteStatus> = {
    'keep.com': SiteStatus.LIVE,
    'drop.com': SiteStatus.DEAD,
  };
  const sampleBonus: PublicBonus = {
    id: '1',
    name: 'Free $10',
    slot: BonusSlot.SIGNUP,
    kind: BonusKind.FIXED,
    amount: 10,
    amountDisplay: '$10',
  };
  const bonusCache: Record<string, PublicBonus[]> = {
    'keep.com': [sampleBonus],
    'drop.com': [sampleBonus],
  };
  const bonusMeta: Record<string, number> = {
    'keep.com': 5000,
    'drop.com': 5000,
  };
  const loginHints: Record<string, DomainLoginHint> = {
    'keep.com': { phoneFormat: 'local_04', credSlot: 0, updatedAt: 5000 },
    'drop.com': { phoneFormat: 'intl_61', credSlot: 1, updatedAt: 5000 },
  };
  const manualCheckDomains: Record<string, ManualCheckFlag> = {
    'keep.com': {
      reason: 'Requires CAPTCHA',
      flaggedAt: 5000,
      flaggedCount: 1,
      lastProbeAt: null,
      nextProbeAt: 305_000,
    },
    'drop.com': {
      reason: 'Blocked by Cloudflare / WAF',
      flaggedAt: 5000,
      flaggedCount: 1,
      lastProbeAt: null,
      nextProbeAt: 305_000,
    },
  };

  const purged = purgeDomainsFromVault({
    domainsToRemove: ['https://DROP.COM/'],
    vaultState,
    currentFetchRows,
    intelChecks,
    siteStatuses,
    bonusCache,
    bonusMeta,
    loginHints,
    manualCheckDomains,
  });

  assert.deepEqual(
    purged.vaultState.custom.map((s) => s.domain),
    ['keep.com']
  );
  assert.deepEqual(purged.vaultState.mine, ['keep.com']);
  assert.deepEqual(purged.vaultState.visited, ['keep.com']);
  assert.deepEqual(
    purged.vaultState.lastFetch?.rows.map((r) => r.domain),
    ['keep.com']
  );
  assert.deepEqual(
    purged.currentFetchRows.map((r) => r.domain),
    ['keep.com']
  );
  assert.deepEqual(Object.keys(purged.intelChecks), ['keep.com']);
  assert.deepEqual(Object.keys(purged.siteStatuses), ['keep.com']);
  assert.deepEqual(Object.keys(purged.bonusCache), ['keep.com']);
  assert.deepEqual(Object.keys(purged.bonusMeta), ['keep.com']);
  assert.deepEqual(Object.keys(purged.loginHints), ['keep.com']);
  assert.deepEqual(Object.keys(purged.manualCheckDomains), ['keep.com']);
});
