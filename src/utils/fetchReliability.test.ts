import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPhoneFormat,
  orderCredentialSlots,
  orderPhoneCandidates,
  parseRetryAfterMs,
  partitionManualCheckDomains,
} from './fetchReliability';

test('classifyPhoneFormat and orderPhoneCandidates prioritize the saved working format', () => {
  assert.equal(classifyPhoneFormat('0412345678'), 'local_04');
  assert.equal(classifyPhoneFormat('61412345678'), 'intl_61');
  assert.equal(classifyPhoneFormat('12345678'), 'raw');

  const candidates = ['0412345678', '61412345678'];
  assert.deepEqual(orderPhoneCandidates(candidates, 'intl_61'), ['61412345678', '0412345678']);
  assert.deepEqual(orderPhoneCandidates(candidates, 'local_04'), ['0412345678', '61412345678']);
  assert.deepEqual(orderPhoneCandidates(candidates, undefined), ['0412345678', '61412345678']);
});

test('orderCredentialSlots moves the previously working credential slot first', () => {
  const creds = [
    { slot: 0, phone: '0400000001', password: 'p1' },
    { slot: 1, phone: '0400000002', password: 'p2' },
    { slot: 2, phone: '0400000003', password: 'p3' },
  ];
  const ordered = orderCredentialSlots(creds, 2);
  assert.deepEqual(
    ordered.map((c) => c.slot),
    [2, 0, 1]
  );
  assert.deepEqual(
    orderCredentialSlots(creds, undefined).map((c) => c.slot),
    [0, 1, 2]
  );
});

test('parseRetryAfterMs parses seconds and HTTP dates with safe caps', () => {
  const now = Date.UTC(2026, 11, 7, 12, 0, 0);
  assert.equal(parseRetryAfterMs(null, now), null);
  assert.equal(parseRetryAfterMs('', now), null);
  assert.equal(parseRetryAfterMs('invalid', now), null);
  assert.equal(parseRetryAfterMs('2', now, 5000), 2000);
  assert.equal(parseRetryAfterMs('120', now, 5000), 5000);
  assert.equal(parseRetryAfterMs('0', now, 5000), 250);

  const futureDate = new Date(now + 3000).toUTCString();
  assert.equal(parseRetryAfterMs(futureDate, now, 5000), 3000);

  const farFutureDate = new Date(now + 60_000).toUTCString();
  assert.equal(parseRetryAfterMs(farFutureDate, now, 5000), 5000);
});

test('partitionManualCheckDomains auto-skips flagged CAPTCHA/WAF sites unless bypassed', () => {
  const flags = {
    'captcha-site.com': {
      reason: 'Site asked for a captcha',
      flaggedAt: 1000,
      flaggedCount: 1,
      lastProbeAt: null,
      nextProbeAt: 301_000,
    },
    'cf-site.com': {
      reason: 'Blocked by Cloudflare / WAF',
      flaggedAt: 2000,
      flaggedCount: 1,
      lastProbeAt: null,
      nextProbeAt: 302_000,
    },
  };

  const partitioned = partitionManualCheckDomains(
    ['ok-site.com', 'captcha-site.com', 'cf-site.com', 'other.com'],
    flags,
    false
  );
  assert.deepEqual(partitioned.toFetch, ['ok-site.com', 'other.com']);
  assert.deepEqual(partitioned.skippedManual, ['captcha-site.com', 'cf-site.com']);

  const bypassed = partitionManualCheckDomains(['captcha-site.com'], flags, true);
  assert.deepEqual(bypassed.toFetch, ['captcha-site.com']);
  assert.deepEqual(bypassed.skippedManual, []);
});
