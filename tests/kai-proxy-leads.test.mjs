import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/kai/[[path]].js';

const env = { KAI_BRIDGE_API_KEY: 'test-bridge' };

let calls;
const originalFetch = globalThis.fetch;
test.beforeEach(() => {
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response('{"status":"success"}');
  };
});
test.after(() => { globalThis.fetch = originalFetch; });

function submitLead(ip = '203.0.113.1') {
  return onRequest({
    env,
    params: { path: 'leads'.split('/') },
    request: new Request('https://projectkai.dev/api/kai/leads', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip },
      body: JSON.stringify({ email: 'person@example.com', message: 'hi', consent_given: true }),
    }),
  });
}

test('a lead submission is proxied to the real backend path', async () => {
  const resp = await submitLead();
  assert.equal(resp.status, 200);
  assert.equal(calls[0].url, 'https://api.projectkai.dev/api/leads');
});

test('the 6th lead submission from the same IP within the window is rate limited', async () => {
  const ip = '203.0.113.5';
  for (let i = 0; i < 5; i++) {
    const resp = await submitLead(ip);
    assert.equal(resp.status, 200);
  }
  const sixth = await submitLead(ip);
  assert.equal(sixth.status, 429);
  const body = await sixth.json();
  assert.equal(body.error, 'rate_limited');
});

test('different IPs are rate limited independently', async () => {
  for (let i = 0; i < 5; i++) await submitLead('203.0.113.10');
  const otherIpResp = await submitLead('203.0.113.11');
  assert.equal(otherIpResp.status, 200);
});

test('an oversized lead body is rejected before reaching the backend', async () => {
  const resp = await onRequest({
    env,
    params: { path: 'leads'.split('/') },
    request: new Request('https://projectkai.dev/api/kai/leads', {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'CF-Connecting-IP': '203.0.113.20',
        'content-length': String(5 * 1024),
      },
      body: JSON.stringify({ email: 'person@example.com', message: 'x'.repeat(5000), consent_given: true }),
    }),
  });
  assert.equal(resp.status, 413);
  assert.equal(calls.length, 0); // never reached the backend
});

test('the chat rate limiter and the leads rate limiter are independent counters', async () => {
  const ip = '203.0.113.30';
  for (let i = 0; i < 5; i++) await submitLead(ip);
  // Leads is now rate-limited for this IP, but chat must be unaffected.
  const chatResp = await onRequest({
    env,
    params: { path: 'chat/public'.split('/') },
    request: new Request('https://projectkai.dev/api/kai/chat/public', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip },
      body: JSON.stringify({ conversation_id: 'c1', message: 'hi' }),
    }),
  });
  assert.equal(chatResp.status, 200);
});
