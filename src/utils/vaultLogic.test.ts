import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BonusFinderFilters, BonusKind, BonusSlot, BonusSort, PublicBonus } from '../types';
import {
  countSlotOffers,
  effectivePublicTurnover,
  filterAndSortBonusDomains,
  getRepresentativeOffer,
  parsePublicPromotions,
  parseSyncUser,
  pickBestSlotOffer,
  sortExpandedBonuses,
} from './vaultLogic';

const BASE_FILTERS: BonusFinderFilters = {
  slots: [],
  focusSlot: null,
  kind: BonusKind.ANY,
  amountMin: '',
  amountMax: '',
  rollMin: '',
  rollMax: '',
  maxMin: '',
  maxMax: '',
  sort: BonusSort.LIST,
};

describe('Surface A: parsePublicPromotions', () => {
  it('strips HTML & &nbsp;, reads row before claimConfig, and classifies all 5 slots + OTHER', () => {
    const promos = parsePublicPromotions([
      {
        id: 'b1',
        name: '<b>VIP&nbsp;Birthday</b> Gift',
        bonusFixed: 0,
        claimCondition: 'FREE',
      },
      {
        id: 'd1',
        name: '1st Deposit Welcome 50.5%',
        claimCondition: 'DEPOSIT',
        maxRound: 1,
        bonus: 50.5,
        minTopup: 20,
        maxWithdraw: 500,
        rollover: 5,
      },
      {
        id: 'd-excl',
        name: 'Daily Welcome Deposit 80%',
        claimCondition: 'DEPOSIT',
        maxRound: 1,
        bonus: 80,
      },
      {
        id: 's1',
        name: 'New Register Free Chip',
        claimConfig: JSON.stringify({
          claimCondition: 'FREE',
          maxRound: 1,
          bonusFixed: 15,
          minWithdraw: 60,
          maxWithdraw: 100,
        }),
      },
      {
        id: 'sh1',
        name: 'Telegram Share Bonus',
        claimCondition: 'CUSTOM',
        bonusFixed: 10,
        minWithdraw: 50,
      },
      {
        id: 'sh-downline',
        name: 'Downline Dep Referral Bonus',
        claimCondition: 'CUSTOM',
        bonusFixed: 25,
      },
      {
        id: 'dy1',
        name: 'Daily Login Chip',
        claimCondition: 'FREE',
        reset: 'DAILY',
        bonusFixed: 5,
        minWithdraw: 25,
        rollover: 0,
        minTopup: -5,
      },
      {
        id: 'o1',
        name: 'Mystery Box',
        bonusRandom: JSON.stringify({ min: 5, max: 30 }),
      },
      {
        id: 'o2',
        name: 'Mystery Unset',
        bonusFixed: 0,
        bonus: 0,
      },
    ]);

    const byId = new Map(promos.map((p) => [p.id, p]));

    // 1. Birthday with bonusFixed 0 -> Available
    assert.equal(byId.get('b1')?.name, 'VIP Birthday Gift');
    assert.equal(byId.get('b1')?.slot, BonusSlot.BIRTHDAY);
    assert.equal(byId.get('b1')?.amountDisplay, 'Available');

    // 2. Signup Deposit -> DEPOSIT slot with decimal percent
    assert.equal(byId.get('d1')?.slot, BonusSlot.DEPOSIT);
    assert.equal(byId.get('d1')?.kind, BonusKind.PERCENT);
    assert.equal(byId.get('d1')?.amountDisplay, '50.5%');
    assert.equal(byId.get('d1')?.minDeposit, 20);
    // Daily deposit excluded from Signup Deposit
    assert.equal(byId.get('d-excl')?.slot, BonusSlot.OTHER);

    // 3. Signup Free read from claimConfig JSON string
    assert.equal(byId.get('s1')?.slot, BonusSlot.SIGNUP);
    assert.equal(byId.get('s1')?.kind, BonusKind.FIXED);
    assert.equal(byId.get('s1')?.amountDisplay, '$15');

    // 4. Invite / Share vs Downline Dep exclusion
    assert.equal(byId.get('sh1')?.slot, BonusSlot.SHARE);
    assert.equal(byId.get('sh1')?.amountDisplay, '$10');
    assert.equal(byId.get('sh-downline')?.slot, BonusSlot.OTHER);

    // 5. Daily Free & non-positive bounds dropped
    assert.equal(byId.get('dy1')?.slot, BonusSlot.DAILY);
    assert.equal(byId.get('dy1')?.rollover, undefined);
    assert.equal(byId.get('dy1')?.minDeposit, undefined);
    assert.equal(effectivePublicTurnover(byId.get('dy1')!), 5); // 25 / 5

    // 6. OTHER: random JSON string & unset
    assert.equal(byId.get('o1')?.slot, BonusSlot.OTHER);
    assert.equal(byId.get('o1')?.kind, BonusKind.RANDOM);
    assert.equal(byId.get('o1')?.amount, 30);
    assert.equal(byId.get('o1')?.amountDisplay, '$5–$30');
    assert.equal(byId.get('o2')?.kind, BonusKind.UNSET);
    assert.equal(byId.get('o2')?.amountDisplay, '—');
  });

  it('picks best offer per slot consistently for tiles and sorts', () => {
    const bonuses: PublicBonus[] = [
      {
        id: 'dep1',
        name: 'Welcome 100% A',
        slot: BonusSlot.DEPOSIT,
        kind: BonusKind.PERCENT,
        amount: 100,
        amountDisplay: '100%',
        minDeposit: 50,
        rollover: 10,
        maxWithdraw: 500,
      },
      {
        id: 'dep2',
        name: 'Welcome 100% B',
        slot: BonusSlot.DEPOSIT,
        kind: BonusKind.PERCENT,
        amount: 100,
        amountDisplay: '100%',
        minDeposit: 20,
        rollover: 2,
        maxWithdraw: 300,
      },
      {
        id: 'sh-dep',
        name: 'Share Big With Dep',
        slot: BonusSlot.SHARE,
        kind: BonusKind.FIXED,
        amount: 50,
        amountDisplay: '$50',
        minDeposit: 10,
        maxWithdraw: 400,
      },
      {
        id: 'sh-free',
        name: 'Share No Dep',
        slot: BonusSlot.SHARE,
        kind: BonusKind.FIXED,
        amount: 10,
        amountDisplay: '$10',
        maxWithdraw: 100,
      },
    ];

    // Deposit: same percent -> lower minDeposit wins
    assert.equal(pickBestSlotOffer(bonuses, BonusSlot.DEPOSIT, BonusSort.AMOUNT)?.id, 'dep2');
    // Deposit under CASHOUT sort -> higher maxWithdraw wins
    assert.equal(pickBestSlotOffer(bonuses, BonusSlot.DEPOSIT, BonusSort.CASHOUT)?.id, 'dep1');
    // Share: no-deposit beats larger deposit offer
    assert.equal(pickBestSlotOffer(bonuses, BonusSlot.SHARE, BonusSort.AMOUNT)?.id, 'sh-free');
    // Share under CASHOUT sort -> higher maxWithdraw wins
    assert.equal(pickBestSlotOffer(bonuses, BonusSlot.SHARE, BonusSort.CASHOUT)?.id, 'sh-dep');

    // Representative offer under DEPOSIT_PCT matches DEPOSIT tile offer
    const filters: BonusFinderFilters = { ...BASE_FILTERS, sort: BonusSort.DEPOSIT_PCT };
    assert.equal(
      getRepresentativeOffer(bonuses, filters)?.id,
      pickBestSlotOffer(bonuses, BonusSlot.DEPOSIT, BonusSort.DEPOSIT_PCT)?.id
    );
  });

  it('filters with AND slot chips, Focus, normalized search, and 4-tier numeric-aware sort', () => {
    const cache: Record<string, PublicBonus[]> = {
      'site10.com': [
        {
          id: '1',
          name: 'Welcome 100%',
          slot: BonusSlot.DEPOSIT,
          kind: BonusKind.PERCENT,
          amount: 100,
          amountDisplay: '100%',
          rollover: 3,
          maxWithdraw: 200,
        },
        {
          id: '2',
          name: 'Free Register $20',
          slot: BonusSlot.SIGNUP,
          kind: BonusKind.FIXED,
          amount: 20,
          amountDisplay: '$20',
          rollover: 10,
          maxWithdraw: 80,
        },
      ],
      'site2.com': [
        {
          id: '3',
          name: 'Welcome 100% Special',
          slot: BonusSlot.DEPOSIT,
          kind: BonusKind.PERCENT,
          amount: 100,
          amountDisplay: '100%',
          rollover: 5,
          maxWithdraw: 500,
        },
      ],
      'loaded-no-metric.com': [
        {
          id: '4',
          name: 'Birthday Gift',
          slot: BonusSlot.BIRTHDAY,
          kind: BonusKind.UNSET,
          amount: 0,
          amountDisplay: 'Available',
        },
      ],
      'empty.com': [],
    };
    const allDomains = [
      'notloaded.com',
      'empty.com',
      'loaded-no-metric.com',
      'site10.com',
      'site2.com',
    ];

    // Counts
    const counts = countSlotOffers(allDomains, cache);
    assert.equal(counts[BonusSlot.DEPOSIT], 2);
    assert.equal(counts[BonusSlot.SIGNUP], 1);
    assert.equal(counts[BonusSlot.BIRTHDAY], 1);

    // 4-tier ranking + numeric-aware tie-break (site2.com before site10.com on equal 100%)
    const byDeposit = filterAndSortBonusDomains({
      allDomains,
      query: '',
      filters: { ...BASE_FILTERS, sort: BonusSort.DEPOSIT_PCT },
      cache,
    });
    assert.deepEqual(byDeposit, [
      'site2.com',
      'site10.com',
      'loaded-no-metric.com',
      'empty.com',
      'notloaded.com',
    ]);

    // AND slot filter: both DEPOSIT and SIGNUP -> only site10.com
    const andFiltered = filterAndSortBonusDomains({
      allDomains,
      query: '',
      filters: { ...BASE_FILTERS, slots: [BonusSlot.DEPOSIT, BonusSlot.SIGNUP] },
      cache,
    });
    assert.deepEqual(andFiltered, ['site10.com']);

    // Focus limits range filters to that slot
    const focusFiltered = filterAndSortBonusDomains({
      allDomains,
      query: '',
      filters: { ...BASE_FILTERS, focusSlot: BonusSlot.SIGNUP, amountMin: '15' },
      cache,
    });
    assert.deepEqual(focusFiltered, ['site10.com']);

    // Search strips https://, www., punctuation and matches multi-word title
    const searchTitle = filterAndSortBonusDomains({
      allDomains,
      query: 'welcome special',
      filters: BASE_FILTERS,
      cache,
    });
    assert.deepEqual(searchTitle, ['site2.com']);

    const searchDomain = filterAndSortBonusDomains({
      allDomains,
      query: 'https://www.site10.com/',
      filters: BASE_FILTERS,
      cache,
    });
    assert.deepEqual(searchDomain, ['site10.com']);

    // Expanded sort puts focused slot first
    const expanded = sortExpandedBonuses(cache['site10.com'], {
      ...BASE_FILTERS,
      focusSlot: BonusSlot.SIGNUP,
    });
    assert.equal(expanded[0].slot, BonusSlot.SIGNUP);
  });
});

describe('Surface B: parseSyncUser (claimable account money)', () => {
  const NOW = Date.parse('2026-06-15T12:00:00Z');

  it('sums wallets over 0.001 when user.cash is 0, and prefers positive user.cash', () => {
    const summed = parseSyncUser(
      'sum.com',
      {
        cash: 0,
        minWithdraw: 50,
        maxWithdraw: 1000,
        wallet: [
          { id: '1', name: 'Main', balance: 12.5 },
          { id: '2', name: 'Slots', balance: 7.5 },
          { id: '3', name: 'Dust', balance: 0.0005 },
        ],
        bonus: [],
      },
      NOW
    );
    assert.equal(summed.cash, 20);
    assert.equal(summed.cashMinWithdrawal, 50);
    assert.equal(summed.cashMaxWithdrawal, 1000);

    const direct = parseSyncUser(
      'direct.com',
      {
        cash: 45,
        wallet: [{ id: '1', name: 'Main', balance: 10 }],
        bonus: [],
      },
      NOW
    );
    assert.equal(direct.cash, 45);
  });

  it('never lights tiles from advertised bonusFixed/bonus/bonusRandom without amount, and handles 0 -> "?"', () => {
    const res = parseSyncUser(
      'test.com',
      {
        cash: 0,
        bonus: [
          {
            id: 'adv1',
            name: 'New Register Free Chip',
            claimCondition: 'FREE',
            bonusFixed: 50,
            bonus: 100,
            bonusRandom: { min: 10, max: 50 },
          },
          {
            id: 'drop1',
            name: 'Hidden If Missing Amount',
            claimConfig: { showIfAmount: 1 },
            bonusFixed: 25,
          },
          {
            id: 'zero1',
            name: 'Share Bonus',
            claimCondition: 'FREE',
            amount: 0,
          },
        ],
      },
      NOW
    );

    // Advertised-only bonus must NOT light newMember
    assert.equal(res.newMember, undefined);
    // showIfAmount == 1 with missing amount is dropped completely
    assert.equal(res.availableBonuses.some((b) => b.name === 'Hidden If Missing Amount'), false);
    // amount: 0 lights share with "?" and triggers unclaimed
    assert.equal(res.share?.amountDisplay, '?');
    assert.equal(res.hasUnclaimed, true);
  });

  it('dedupes on 4-tuple, enforces time window, minWithdrawTimeAmount, ANGPAO %, turnover, priority, and detail', () => {
    const res = parseSyncUser(
      'full.com',
      {
        cash: 10,
        bonus: [
          // Same template id 't1' with different angpaoId -> both kept
          {
            id: 't1',
            angpaoId: 'a1',
            name: 'Share Commission Bonus',
            amount: 12,
            minBet: 24,
            minWithdraw: 60,
            maxWithdraw: 0.5,
            transactionType: 'ANGPAO',
          },
          {
            id: 't1',
            angpaoId: 'a2',
            name: 'Share Commission Bonus',
            amount: 18,
            minBet: 36,
            minWithdraw: 90,
            maxWithdraw: 0.5,
            transactionType: 'ANGPAO',
          },
          // Exact 4-tuple duplicate of a2 -> dropped
          {
            id: 't1',
            angpaoId: 'a2',
            name: 'Share Commission Bonus',
            amount: 999,
          },
          // Daily rebate beats share
          {
            id: 'r1',
            name: 'Daily Share Cashback Rebate',
            reset: 'DAILY',
            amount: 8,
            minWithdraw: 40,
            claimConfig: { minWithdrawTimeAmount: 1 },
          },
          // Downline deposit goes to referral, not share
          {
            id: 'ref1',
            name: 'Downline Deposit Referral',
            amount: 15,
            minTopup: 30,
            maxTopup: 100,
            minRound: 2,
            maxRound: 1,
            reset: 'DAILY',
            minWithdraw: 45,
            maxWithdraw: 200,
          },
          // Share: no-deposit $5 beats deposit $20
          {
            id: 'sh1',
            name: 'Telegram Share',
            claimCondition: 'FREE',
            amount: 5,
            minWithdraw: 25,
          },
          {
            id: 'sh2',
            name: 'Facebook Share',
            claimCondition: 'FREE',
            amount: 20,
            minTopup: 10,
          },
          // Out-of-window welcome bonus -> does not light newMember, grey with '—' at bottom
          {
            id: 'new-expired',
            name: 'Sign Up Free Chip',
            claimCondition: 'FREE',
            amount: 30,
            startDateTime: '2026-06-01T00:00:00Z',
            endDateTime: '2026-06-10T00:00:00Z',
            claimConfig: { displayDescriptionOnly: 1 },
          },
        ],
      },
      NOW
    );

    // Dedupe kept both a1 & a2 and dropped duplicate 999 -> highest commission is 18
    assert.equal(res.commission?.amount, 18);
    assert.equal(res.commission?.maxWithdrawalDisplay, '50%');
    assert.equal(res.commission?.minBet, 36);
    assert.equal(res.commission?.turnoverRatio, 5); // 90 / 18

    // Daily rebate matched before share, and minWithdrawTimeAmount hid minWithdrawal
    assert.equal(res.rebate?.amount, 8);
    assert.equal(res.rebate?.minWithdrawal, undefined);
    assert.equal(res.rebate?.turnoverRatio, undefined);

    // Referral captured downline deposit & built detail line
    assert.equal(res.referral?.amount, 15);
    assert.equal(res.referral?.turnoverRatio, 3); // 45 / 15
    assert.ok(res.referral?.detail?.includes('3×'));
    assert.ok(res.referral?.detail?.includes('Min $45'));
    assert.ok(res.referral?.detail?.includes('Max $200'));
    assert.ok(res.referral?.detail?.includes('Dep $30–$100'));
    assert.ok(res.referral?.detail?.includes('2 deposits'));
    assert.ok(res.referral?.detail?.includes('Limited to 1 claim per daily'));

    // Share picked no-deposit $5 over $20 with minTopup
    assert.equal(res.share?.amount, 5);

    // Out-of-window welcome bonus did NOT light newMember, is last, has '—', and blank detail
    assert.equal(res.newMember, undefined);
    const expiredRow = res.availableBonuses.find((b) => b.name === 'Sign Up Free Chip');
    assert.equal(expiredRow?.inWindow, false);
    assert.equal(expiredRow?.amountDisplay, '—');
    assert.equal(expiredRow?.detail, '');
    assert.equal(res.availableBonuses[res.availableBonuses.length - 1].name, 'Sign Up Free Chip');
  });
});
