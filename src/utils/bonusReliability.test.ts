import test from 'node:test';
import assert from 'node:assert/strict';
import { BonusLoadFailure, DomainCheck, SiteStatus } from '../types';
import {
  extractMerchantId,
  isThrottleLikeBonusError,
  partitionBonusLoadDomains,
  summarizeBonusFailures,
} from './bonusReliability';

test('extractMerchantId matches standard JS assignments and JSON-quoted keys', () => {
  assert.equal(extractMerchantId(`var MERCHANTID = '4821';`), '4821');
  assert.equal(extractMerchantId(`{"merchantId":"9910","name":"Demo"}`), '9910');
  assert.equal(extractMerchantId(`window.merchant_id = 773;`), '773');
  assert.equal(extractMerchantId(`<html><body>No id here</body></html>`), '');
});

test('isThrottleLikeBonusError flags empty_response, rate_limited, and cloudflare only', () => {
  assert.equal(isThrottleLikeBonusError('empty_response'), true);
  assert.equal(isThrottleLikeBonusError('rate_limited'), true);
  assert.equal(isThrottleLikeBonusError('cloudflare'), true);
  assert.equal(isThrottleLikeBonusError('dns_unreachable'), false);
  assert.equal(isThrottleLikeBonusError('unsupported'), false);
  assert.equal(isThrottleLikeBonusError('timeout'), false);
  assert.equal(isThrottleLikeBonusError(undefined), false);
});

test('partitionBonusLoadDomains skips fresh domains and known DEAD sites unless forced', () => {
  const now = 1_000_000;
  const domains = ['fresh.com', 'dead.com', 'live.com', 'unknown.com'];
  const bonusMeta = { 'fresh.com': now - 5 * 60 * 1000 };
  const bonusCache = { 'fresh.com': [] };
  const intelChecks: Record<string, DomainCheck> = {
    'dead.com': { status: SiteStatus.DEAD, ms: 0, timestamp: now },
    'live.com': { status: SiteStatus.LIVE, ms: 120, timestamp: now },
  };
  const siteStatuses: Record<string, SiteStatus> = {};

  const normal = partitionBonusLoadDomains({
    domains,
    bonusMeta,
    bonusCache,
    intelChecks,
    siteStatuses,
    nowMs: now,
  });
  assert.deepEqual(normal.skippedFresh, ['fresh.com']);
  assert.deepEqual(normal.skippedDead, ['dead.com']);
  assert.deepEqual(normal.toFetch, ['live.com', 'unknown.com']);

  const forced = partitionBonusLoadDomains({
    domains,
    bonusMeta,
    bonusCache,
    intelChecks,
    siteStatuses,
    force: true,
    nowMs: now,
  });
  assert.deepEqual(forced.toFetch, domains);
  assert.deepEqual(forced.skippedFresh, []);
  assert.deepEqual(forced.skippedDead, []);
});

test('summarizeBonusFailures categorizes throttled, dead, unsupported, and other counts', () => {
  const failures: Record<string, BonusLoadFailure> = {
    'a.com': { code: 'empty_response', message: 'Empty', at: 1 },
    'b.com': { code: 'rate_limited', message: '429', at: 2 },
    'c.com': { code: 'cloudflare', message: 'CF', at: 3 },
    'd.com': { code: 'dns_unreachable', message: 'DNS', at: 4 },
    'e.com': { code: 'timeout', message: 'Timeout', at: 5 },
    'f.com': { code: 'unsupported', message: 'No feed', at: 6 },
    'g.com': { code: 'other', message: 'Misc', at: 7 },
  };

  assert.deepEqual(summarizeBonusFailures(failures), {
    total: 7,
    throttled: 3,
    dead: 2,
    unsupported: 1,
    other: 1,
  });

  assert.deepEqual(summarizeBonusFailures(failures, new Set(['a.com', 'd.com'])), {
    total: 2,
    throttled: 1,
    dead: 1,
    unsupported: 0,
    other: 0,
  });
});
