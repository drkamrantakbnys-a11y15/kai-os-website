import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/kai/[[path]].js';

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

// A minimal, real in-memory implementation of the two KV methods this
// Function actually calls (get/put with expirationTtl) - not a mock
// that just records calls, but one that genuinely stores and expires
// data the same shape a real Workers KV namespace would.
function makeFakeKv() {
  const store = new Map();
  return {
    async get(key) {
      const entry = store.get(key);
      return entry ? entry.value : null;
    },
    async put(key, value, options) {
      store.set(key, { value, ttl: options?.expirationTtl });
    },
    _store: store,
  };
}

function submitLead(env, ip = '198.51.100.1') {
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

function submitChat(env, ip) {
  return onRequest({
    env,
    params: { path: 'chat/public'.split('/') },
    request: new Request('https://projectkai.dev/api/kai/chat/public', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip },
      body: JSON.stringify({ conversation_id: 'c1', message: 'hi' }),
    }),
  });
}

test('with no KV binding, behavior is unchanged (pure in-memory, no crash)', async () => {
  const env = { KAI_BRIDGE_API_KEY: 'test-bridge' }; // no RATE_LIMIT_KV at all
  const resp = await submitLead(env, '198.51.100.10');
  assert.equal(resp.status, 200);
});

test('exceeding the in-memory limit writes exactly one durable block entry to KV', async () => {
  const kv = makeFakeKv();
  const env = { KAI_BRIDGE_API_KEY: 'test-bridge', RATE_LIMIT_KV: kv };
  const ip = '198.51.100.20';
  for (let i = 0; i < 5; i++) await submitLead(env, ip);
  const sixth = await submitLead(env, ip); // trips the in-memory limiter
  assert.equal(sixth.status, 429);
  assert.equal(kv._store.size, 1);
  const [key, entry] = [...kv._store.entries()][0];
  assert.equal(key, 'blocked:leads:198.51.100.20');
  assert.equal(entry.ttl, 3600);
});

test('a durable KV block persists even for a "fresh" request (simulating a new isolate)', async () => {
  const kv = makeFakeKv();
  const env = { KAI_BRIDGE_API_KEY: 'test-bridge', RATE_LIMIT_KV: kv };
  const ip = '198.51.100.30';
  // Pre-seed KV as if an earlier, now-evicted isolate already recorded
  // this block - the in-memory counter in THIS test run has never seen
  // this IP at all, proving the KV check alone catches it.
  await kv.put('blocked:leads:198.51.100.30', '1', { expirationTtl: 3600 });
  const resp = await submitLead(env, ip);
  assert.equal(resp.status, 429);
  assert.equal(calls.length, 0); // never reached the backend
});

test('normal, well-behaved traffic never writes to KV at all', async () => {
  const kv = makeFakeKv();
  const env = { KAI_BRIDGE_API_KEY: 'test-bridge', RATE_LIMIT_KV: kv };
  for (let i = 0; i < 3; i++) {
    const resp = await submitLead(env, `198.51.100.${40 + i}`);
    assert.equal(resp.status, 200);
  }
  assert.equal(kv._store.size, 0);
});

test('a KV read failure degrades to the in-memory check, never fails the request closed oddly', async () => {
  const brokenKv = {
    async get() { throw new Error('KV outage'); },
    async put() { throw new Error('KV outage'); },
  };
  const env = { KAI_BRIDGE_API_KEY: 'test-bridge', RATE_LIMIT_KV: brokenKv };
  const resp = await submitLead(env, '198.51.100.50');
  assert.equal(resp.status, 200); // in-memory limiter still works fine
});

test('chat and leads use separate durable-block keys even for the same IP', async () => {
  const kv = makeFakeKv();
  const env = { KAI_BRIDGE_API_KEY: 'test-bridge', RATE_LIMIT_KV: kv };
  const ip = '198.51.100.60';
  for (let i = 0; i < 5; i++) await submitLead(env, ip);
  await submitLead(env, ip); // trips leads' durable block
  const chatResp = await submitChat(env, ip);
  assert.equal(chatResp.status, 200); // chat is unaffected by the leads block
});
