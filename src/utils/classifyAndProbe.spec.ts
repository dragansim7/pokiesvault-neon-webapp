import { describe, expect, it } from 'vitest';
import {
  classifyFailure,
  classifyResponseBody,
  resolveNextSiteStatus,
} from './vaultLogic';
import {
  computeNextProbeAt,
  normalizeManualCheckMap,
  partitionManualCheckDomains,
  PROBE_SCHEDULE_MS,
  recordManualCheckFlag,
} from './fetchReliability';

describe('classifyFailure & classifyResponseBody soft-block accuracy', () => {
  it('classifies >=95% of injected soft-block, truncated JSON, empty body, and challenge interstitial cases', () => {
    const cases: Array<{
      name: string;
      status: number;
      body: string;
      contentType?: string;
      expected: 'soft_block' | 'captcha' | 'rate_limited' | 'ok';
    }> = [
      { name: '200 empty body', status: 200, body: '', expected: 'soft_block' },
      { name: '200 whitespace only', status: 200, body: '   \n\t  ', expected: 'soft_block' },
      { name: '200 truncated JSON obj', status: 200, body: '{"status":"SUCCESS","data":{"prom', expected: 'soft_block' },
      { name: '200 truncated JSON array', status: 200, body: '[{"id":1,', expected: 'soft_block' },
      { name: '200 HTML interstitial', status: 200, body: '<!DOCTYPE html><html><body>Wait</body></html>', contentType: 'text/html', expected: 'soft_block' },
      { name: '200 plain text deny', status: 200, body: 'Access Denied - temporarily unavailable', expected: 'soft_block' },
      { name: '200 JS redirect html', status: 200, body: '<html><script>location.reload()</script></html>', expected: 'soft_block' },
      { name: '200 malformed JSON tail', status: 200, body: '{"status":"SUCCESS"}}trailing', expected: 'soft_block' },
      { name: '200 non-object json', status: 200, body: '[]', expected: 'soft_block' },
      { name: '200 Cloudflare Just a moment interstitial', status: 200, body: '<html><title>Just a moment...</title><div id="challenge-platform"></div></html>', expected: 'soft_block' },
      { name: '403 Cloudflare challenge', status: 403, body: '<html>cf-browser-verification</html>', expected: 'captcha' },
      { name: '503 Cloudflare attention required', status: 503, body: '<html>Attention Required! Cloudflare</html>', expected: 'captcha' },
      { name: '403 generic WAF', status: 403, body: 'Forbidden', expected: 'captcha' },
      { name: '429 rate limit', status: 429, body: 'Too Many Requests', expected: 'rate_limited' },
      { name: '200 valid promotions JSON', status: 200, body: '{"status":"SUCCESS","data":{"promotions":[]}}', expected: 'ok' },
      { name: '200 valid user sync JSON', status: 200, body: '{"status":"SUCCESS","data":{"cash":25,"wallet":[],"bonus":[]}}', expected: 'ok' },
      { name: '200 partial truncated UTF8', status: 200, body: '{"status":"SUCCESS","data":', expected: 'soft_block' },
      { name: '200 turnstile check', status: 200, body: '<div class="turnstile">Verify you are human</div>', expected: 'soft_block' },
      { name: '200 ddos-guard interstitial', status: 200, body: '<html>Checking your browser - ddos-guard</html>', expected: 'soft_block' },
      { name: '200 html content type even with braces', status: 200, body: '<html>{not json}</html>', contentType: 'text/html; charset=utf-8', expected: 'soft_block' },
    ];

    let correct = 0;
    for (const c of cases) {
      const res = classifyResponseBody({
        status: c.status,
        body: c.body,
        contentType: c.contentType,
      });
      if (res.kind === c.expected) correct += 1;
    }

    const accuracy = correct / cases.length;
    expect(accuracy).toBeGreaterThanOrEqual(0.95);
  });

  it('classifies empty-response and bad-json error strings as soft_block in classifyFailure', () => {
    expect(classifyFailure('9au.com', 'empty-response').code).toBe('soft_block');
    expect(classifyFailure('9au.com', 'bad-json').code).toBe('soft_block');
    expect(classifyFailure('9au.com', 'Unexpected end of JSON input').code).toBe('soft_block');
    expect(classifyFailure('9au.com', 'cf-browser-verification').code).toBe('captcha');
    expect(classifyFailure('9au.com', 'rate-limited').code).toBe('rate_limited');
  });

  it('prevents a single soft failure from overwriting a previously LIVE status until 2 consecutive soft failures occur', () => {
    expect(
      resolveNextSiteStatus({
        previousStatus: 'LIVE',
        incomingStatus: 'DEAD',
        isSoftFailure: true,
        consecutiveSoftFailures: 1,
      })
    ).toBe('LIVE');

    expect(
      resolveNextSiteStatus({
        previousStatus: 'LIVE',
        incomingStatus: 'DEAD',
        isSoftFailure: true,
        consecutiveSoftFailures: 2,
      })
    ).toBe('DEAD');
  });
});

describe('ManualCheckFlag probe schedule & dueOnly re-entry', () => {
  it('follows the exact 5m -> 15m -> 1h -> 6h -> daily schedule', () => {
    const base = 1_700_000_000_000;
    expect(computeNextProbeAt(1, base) - base).toBe(PROBE_SCHEDULE_MS[0]); // 5m
    expect(computeNextProbeAt(2, base) - base).toBe(PROBE_SCHEDULE_MS[1]); // 15m
    expect(computeNextProbeAt(3, base) - base).toBe(PROBE_SCHEDULE_MS[2]); // 1h
    expect(computeNextProbeAt(4, base) - base).toBe(PROBE_SCHEDULE_MS[3]); // 6h
    expect(computeNextProbeAt(5, base) - base).toBe(PROBE_SCHEDULE_MS[4]); // 24h
    expect(computeNextProbeAt(9, base) - base).toBe(PROBE_SCHEDULE_MS[4]); // capped daily
  });

  it('re-enters benched hosts into queue when dueOnly is true and nextProbeAt <= nowMs', () => {
    const t0 = 1_700_000_000_000;
    const flag1 = recordManualCheckFlag(undefined, 'Cloudflare challenge', t0);
    expect(flag1.flaggedCount).toBe(1);
    expect(flag1.nextProbeAt).toBe(t0 + 5 * 60 * 1000);

    const map = { 'blocked.com': flag1 };

    // Before 5m: stays skipped
    const before = partitionManualCheckDomains(['ok.com', 'blocked.com'], map, {
      dueOnly: true,
      nowMs: t0 + 4 * 60 * 1000,
    });
    expect(before.toFetch).toEqual(['ok.com']);
    expect(before.skippedManual).toEqual(['blocked.com']);
    expect(before.dueProbes).toEqual([]);

    // At 5m: re-enters queue automatically
    const atDue = partitionManualCheckDomains(['ok.com', 'blocked.com'], map, {
      dueOnly: true,
      nowMs: t0 + 5 * 60 * 1000,
    });
    expect(atDue.toFetch).toEqual(['ok.com', 'blocked.com']);
    expect(atDue.skippedManual).toEqual([]);
    expect(atDue.dueProbes).toEqual(['blocked.com']);

    // Respects single-domain bypassManualSkip even before due
    const bypass = partitionManualCheckDomains(['blocked.com'], map, {
      bypassSkip: true,
      dueOnly: true,
      nowMs: t0 + 1000,
    });
    expect(bypass.toFetch).toEqual(['blocked.com']);
  });

  it('normalizes legacy 2-field ManualCheckFlag records cleanly', () => {
    const t0 = 1_700_000_000_000;
    const normalized = normalizeManualCheckMap(
      { 'Legacy.COM': { reason: 'CAPTCHA', flaggedAt: t0 } },
      t0
    );
    expect(normalized['legacy.com']).toEqual({
      reason: 'CAPTCHA',
      flaggedAt: t0,
      flaggedCount: 1,
      lastProbeAt: null,
      nextProbeAt: t0 + 5 * 60 * 1000,
    });
  });
});
