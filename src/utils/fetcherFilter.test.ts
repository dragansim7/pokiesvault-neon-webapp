import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AccountResultOk, BonusView } from '../types';
import {
  countDirectorySlotSites,
  countFetcherSlotAccounts,
  DEFAULT_FETCHER_FILTERS,
  FetcherAmountKind,
  FetcherFocusSlot,
  FetcherSort,
  filterAndSortDirectorySites,
  filterAndSortFetcherAccounts,
  sampleRandomDomains,
} from './fetcherFilter';

function makeBonus(overrides: Partial<BonusView> & { name: string }): BonusView {
  return {
    amount: 10,
    amountDisplay: '$10',
    isPercent: false,
    hasClaimAmount: true,
    inWindow: true,
    ...overrides,
  };
}

function makeAccount(
  domain: string,
  overrides: Partial<AccountResultOk> = {}
): AccountResultOk {
  return {
    ok: true,
    domain,
    hasData: true,
    cash: 0,
    cashWalletName: 'Main',
    wallets: [],
    availableBonuses: [],
    ...overrides,
  };
}

describe('sampleRandomDomains', () => {
  it('returns at most 50 unique domains without mutating the source array', () => {
    const source = Array.from({ length: 120 }, (_, i) => `site${i + 1}.com`);
    const snapshot = [...source];
    let seed = 42;
    const deterministicRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const sample = sampleRandomDomains(source, 50, deterministicRng);
    assert.equal(sample.length, 50);
    assert.equal(new Set(sample).size, 50);
    assert.deepEqual(source, snapshot);
    for (const domain of sample) {
      assert.ok(source.includes(domain));
    }
  });

  it('deduplicates and returns all unique items when list has fewer than 50 domains', () => {
    const sample = sampleRandomDomains(['a.com', 'b.com', 'a.com', 'c.com'], 50, () => 0.5);
    assert.equal(sample.length, 3);
    assert.deepEqual([...sample].sort(), ['a.com', 'b.com', 'c.com']);
  });

  it('returns empty array for empty input or zero limit', () => {
    assert.deepEqual(sampleRandomDomains([], 50), []);
    assert.deepEqual(sampleRandomDomains(['a.com'], 0), []);
  });
});

describe('countFetcherSlotAccounts & filterAndSortFetcherAccounts', () => {
  const commBonus = makeBonus({
    name: 'Weekly Commission',
    amount: 45,
    amountDisplay: '$45',
    maxWithdrawal: 300,
    turnoverRatio: 3,
    slot: 'commission',
  });
  const shareBonus = makeBonus({
    name: 'Telegram Share Bonus',
    amount: 12,
    amountDisplay: '$12',
    maxWithdrawal: 100,
    turnoverRatio: 5,
    slot: 'share',
  });
  const refBonus = makeBonus({
    name: 'Downline Referral',
    amount: 25,
    amountDisplay: '$25',
    maxWithdrawal: 250,
    turnoverRatio: 2,
    slot: 'referral',
  });
  const welcomePct = makeBonus({
    name: 'Welcome 100% Match',
    amount: 100,
    amountDisplay: '100%',
    isPercent: true,
    maxWithdrawal: 500,
    turnoverRatio: 8,
    slot: 'newMember',
  });
  const rebateBonus = makeBonus({
    name: 'Daily Rebate',
    amount: 8,
    amountDisplay: '$8',
    turnoverRatio: 1,
    slot: 'rebate',
  });
  const otherBonus = makeBonus({
    name: 'VIP Mystery Drop',
    amount: 60,
    amountDisplay: '$60',
    maxWithdrawal: 600,
    turnoverRatio: 4,
    slot: null,
  });

  const rows: AccountResultOk[] = [
    makeAccount('alpha10.com', {
      cash: 85,
      cashMaxWithdrawal: 1000,
      commission: commBonus,
      availableBonuses: [commBonus],
    }),
    makeAccount('beta2.com', {
      cash: 15,
      share: shareBonus,
      referral: refBonus,
      availableBonuses: [shareBonus, refBonus],
    }),
    makeAccount('gamma.com', {
      cash: 0,
      newMember: welcomePct,
      rebate: rebateBonus,
      availableBonuses: [welcomePct, rebateBonus, otherBonus],
    }),
  ];

  it('counts accounts per slot accurately', () => {
    const counts = countFetcherSlotAccounts(rows);
    assert.equal(counts[FetcherFocusSlot.ALL], 3);
    assert.equal(counts[FetcherFocusSlot.CASH], 2);
    assert.equal(counts[FetcherFocusSlot.COMMISSION], 1);
    assert.equal(counts[FetcherFocusSlot.SHARE], 1);
    assert.equal(counts[FetcherFocusSlot.REFERRAL], 1);
    assert.equal(counts[FetcherFocusSlot.NEW_MEMBER], 1);
    assert.equal(counts[FetcherFocusSlot.REBATE], 1);
    assert.equal(counts[FetcherFocusSlot.OTHER], 1);
  });

  it('filters by each focus slot and amount kind', () => {
    const onlyComm = filterAndSortFetcherAccounts({
      rows,
      query: '',
      filters: { ...DEFAULT_FETCHER_FILTERS, focusSlot: FetcherFocusSlot.COMMISSION },
    });
    assert.deepEqual(
      onlyComm.map((r) => r.domain),
      ['alpha10.com']
    );

    const onlyPercent = filterAndSortFetcherAccounts({
      rows,
      query: '',
      filters: { ...DEFAULT_FETCHER_FILTERS, kind: FetcherAmountKind.PERCENT },
    });
    assert.deepEqual(
      onlyPercent.map((r) => r.domain),
      ['gamma.com']
    );

    const cashPercent = filterAndSortFetcherAccounts({
      rows,
      query: '',
      filters: {
        ...DEFAULT_FETCHER_FILTERS,
        focusSlot: FetcherFocusSlot.CASH,
        kind: FetcherAmountKind.PERCENT,
      },
    });
    assert.deepEqual(cashPercent, []);
  });

  it('matches search against domain and bonus titles', () => {
    const byTitle = filterAndSortFetcherAccounts({
      rows,
      query: 'mystery drop',
      filters: DEFAULT_FETCHER_FILTERS,
    });
    assert.deepEqual(
      byTitle.map((r) => r.domain),
      ['gamma.com']
    );

    const byDomain = filterAndSortFetcherAccounts({
      rows,
      query: 'https://www.beta2.com/',
      filters: DEFAULT_FETCHER_FILTERS,
    });
    assert.deepEqual(
      byDomain.map((r) => r.domain),
      ['beta2.com']
    );
  });

  it('sorts by AMOUNT, CASHOUT, ROLLOVER, OFFERS, AZ, and ZA', () => {
    const byAmount = filterAndSortFetcherAccounts({
      rows,
      query: '',
      filters: { ...DEFAULT_FETCHER_FILTERS, sort: FetcherSort.AMOUNT },
    });
    // gamma (100% -> 100), alpha10 (cash 85), beta2 (referral 25)
    assert.deepEqual(
      byAmount.map((r) => r.domain),
      ['gamma.com', 'alpha10.com', 'beta2.com']
    );

    const byCashAmount = filterAndSortFetcherAccounts({
      rows,
      query: '',
      filters: {
        ...DEFAULT_FETCHER_FILTERS,
        focusSlot: FetcherFocusSlot.CASH,
        sort: FetcherSort.AMOUNT,
      },
    });
    assert.deepEqual(
      byCashAmount.map((r) => r.domain),
      ['alpha10.com', 'beta2.com']
    );

    const byCashout = filterAndSortFetcherAccounts({
      rows,
      query: '',
      filters: { ...DEFAULT_FETCHER_FILTERS, sort: FetcherSort.CASHOUT },
    });
    // alpha10 (1000), gamma (600), beta2 (250)
    assert.deepEqual(
      byCashout.map((r) => r.domain),
      ['alpha10.com', 'gamma.com', 'beta2.com']
    );

    const byRollover = filterAndSortFetcherAccounts({
      rows,
      query: '',
      filters: { ...DEFAULT_FETCHER_FILTERS, sort: FetcherSort.ROLLOVER },
    });
    // gamma (rebate 1x), beta2 (referral 2x), alpha10 (commission 3x)
    assert.deepEqual(
      byRollover.map((r) => r.domain),
      ['gamma.com', 'beta2.com', 'alpha10.com']
    );

    const byOffers = filterAndSortFetcherAccounts({
      rows,
      query: '',
      filters: { ...DEFAULT_FETCHER_FILTERS, sort: FetcherSort.OFFERS },
    });
    // beta2 (2 bonuses + cash = 3), gamma (3 bonuses = 3) -> tiebreak AZ: beta2 then gamma, then alpha10 (1 bonus + cash = 2)
    assert.deepEqual(
      byOffers.map((r) => r.domain),
      ['beta2.com', 'gamma.com', 'alpha10.com']
    );

    const za = filterAndSortFetcherAccounts({
      rows,
      query: '',
      filters: { ...DEFAULT_FETCHER_FILTERS, sort: FetcherSort.ZA },
    });
    assert.deepEqual(
      za.map((r) => r.domain),
      ['gamma.com', 'beta2.com', 'alpha10.com']
    );
  });

  it('filters and sorts Directory sites alongside fetched accounts, ranking matched accounts above unfetched domains', () => {
    const sites = [
      { domain: 'unfetched.com', group: 'CUSTOM' as never, addedAt: '2026-01-01' },
      { domain: 'beta2.com', group: 'CUSTOM' as never, addedAt: '2026-01-02' },
      { domain: 'alpha10.com', group: 'CUSTOM' as never, addedAt: '2026-01-03' },
      { domain: 'gamma.com', group: 'CUSTOM' as never, addedAt: '2026-01-04' },
    ];
    const fetchMap = new Map(rows.map((r) => [r.domain, r]));

    const counts = countDirectorySlotSites(sites, fetchMap);
    assert.equal(counts[FetcherFocusSlot.ALL], 4);
    assert.equal(counts[FetcherFocusSlot.CASH], 2);
    assert.equal(counts[FetcherFocusSlot.COMMISSION], 1);
    assert.equal(counts[FetcherFocusSlot.OTHER], 1);

    // Highest amount puts fetched accounts with amounts above unfetched sites
    const byAmount = filterAndSortDirectorySites({
      sites,
      fetchMap,
      query: '',
      filters: { ...DEFAULT_FETCHER_FILTERS, sort: FetcherSort.AMOUNT },
    });
    assert.deepEqual(
      byAmount.map((s) => s.domain),
      ['gamma.com', 'alpha10.com', 'beta2.com', 'unfetched.com']
    );

    // Focus on COMMISSION filters out unfetched & non-commission domains
    const onlyComm = filterAndSortDirectorySites({
      sites,
      fetchMap,
      query: '',
      filters: { ...DEFAULT_FETCHER_FILTERS, focusSlot: FetcherFocusSlot.COMMISSION },
    });
    assert.deepEqual(
      onlyComm.map((s) => s.domain),
      ['alpha10.com']
    );

    // Search matches unfetched domain name too
    const searchUnfetched = filterAndSortDirectorySites({
      sites,
      fetchMap,
      query: 'unfetched',
      filters: DEFAULT_FETCHER_FILTERS,
    });
    assert.deepEqual(
      searchUnfetched.map((s) => s.domain),
      ['unfetched.com']
    );
  });
});
