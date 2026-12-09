import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearDirectMerchantCache,
  fetchCasinoAccountDirect,
  loadPublicPromotionsDirect,
} from './directClient';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

test('loadPublicPromotionsDirect loads promotions directly over CORS without hitting the server', async () => {
  clearDirectMerchantCache();
  const urlsCalled: string[] = [];

  const mockFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    urlsCalled.push(url);
    return jsonResponse({
      status: 'SUCCESS',
      data: {
        promotions: [
          {
            id: '1',
            name: 'New Register Free $25',
            claimCondition: 'FREE',
            bonusFixed: 25,
            maxRound: 1,
          },
        ],
      },
    });
  }) as typeof fetch;

  const res = await loadPublicPromotionsDirect('directok.com', undefined, mockFetch);
  assert.equal(res.ok, true);
  assert.equal(res.bonuses.length, 1);
  assert.equal(res.bonuses[0].amount, 25);
  assert.deepEqual(urlsCalled, ['https://directok.com/api/v1/index.php']);
});

test('loadPublicPromotionsDirect resolves merchantId via /api/resolve-merchant only on Invalid Merchant and retries directly', async () => {
  clearDirectMerchantCache();
  const calls: Array<{ url: string; body: string }> = [];

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = String(init?.body ?? '');
    calls.push({ url, body });

    if (url === '/api/resolve-merchant') {
      return jsonResponse({ ok: true, host: 'needid.com', merchantId: '888', merchantCacheCount: 1 });
    }
    if (body.includes('merchantId=888')) {
      return jsonResponse({
        status: 'SUCCESS',
        data: {
          promotions: [{ id: '9', name: 'Birthday Bonus', bonusFixed: 50 }],
        },
      });
    }
    return jsonResponse({
      status: 'ERROR',
      data: { message: 'Invalid Merchant.' },
    });
  }) as typeof fetch;

  const res = await loadPublicPromotionsDirect('needid.com', undefined, mockFetch);
  assert.equal(res.ok, true);
  assert.equal(res.bonuses.length, 1);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, 'https://needid.com/api/v1/index.php');
  assert.equal(calls[1].url, '/api/resolve-merchant');
  assert.equal(calls[2].url, 'https://needid.com/api/v1/index.php');
  assert.equal(calls[2].body.includes('merchantId=888'), true);
});

test('fetchCasinoAccountDirect signs in and syncs balances directly without sending credentials to the server', async () => {
  clearDirectMerchantCache();
  const calls: Array<{ url: string; body: string }> = [];

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = String(init?.body ?? '');
    calls.push({ url, body });

    if (body.includes('module=%2Fusers%2Flogin')) {
      return jsonResponse({
        status: 'SUCCESS',
        data: { id: 'u1', token: 'tok-xyz' },
      });
    }
    if (body.includes('module=%2Fusers%2FsyncData')) {
      return jsonResponse({
        status: 'SUCCESS',
        data: {
          cash: 42.5,
          wallets: [{ id: 'w1', name: 'Main', balance: 42.5 }],
          availableBonuses: [],
        },
      });
    }
    return jsonResponse({ status: 'ERROR', data: { message: 'Unexpected' } });
  }) as typeof fetch;

  const { result, matchedPhoneFormat } = await fetchCasinoAccountDirect(
    'directlogin.com',
    '0412345678',
    'secret123',
    undefined,
    'local_04',
    mockFetch
  );

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.cash, 42.5);
  }
  assert.equal(matchedPhoneFormat, 'local_04');
  assert.equal(
    calls.every((c) => c.url === 'https://directlogin.com/api/v1/index.php'),
    true
  );
});

test('fetchCasinoAccountDirect classifies browser TypeError as unreachable and 403 HTML as captcha/WAF', async () => {
  clearDirectMerchantCache();

  const corsFailFetch = (async () => {
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;

  const corsRes = await fetchCasinoAccountDirect(
    'nocors.com',
    '0412345678',
    'secret123',
    undefined,
    undefined,
    corsFailFetch
  );
  assert.equal(corsRes.result.ok, false);
  if (!corsRes.result.ok) {
    assert.equal(corsRes.result.code, 'unreachable');
  }

  const cfFetch = (async () =>
    new Response('<html>Just a moment...</html>', { status: 403 })) as typeof fetch;

  const cfRes = await fetchCasinoAccountDirect(
    'cfblocked.com',
    '0412345678',
    'secret123',
    undefined,
    undefined,
    cfFetch
  );
  assert.equal(cfRes.result.ok, false);
  if (!cfRes.result.ok) {
    assert.equal(cfRes.result.code, 'captcha');
  }
});
