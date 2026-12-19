import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/kai/[[path]].js';

const env = { KAI_BRIDGE_API_KEY: 'test-bridge', CF_ACCESS_CLIENT_ID: 'test-id', CF_ACCESS_CLIENT_SECRET: 'test-secret' };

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

function request(path, { method = 'GET', headers = {}, body } = {}) {
  return onRequest({
    env,
    params: { path: path.split('/') },
    request: new Request('https://projectkai.dev/api/kai/' + path, {
      method, headers: { 'content-type': 'application/json', ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  });
}

test('a master-session header on the request is forwarded upstream', async () => {
  await request('master/report', { headers: { 'X-KAI-Master-Session': 'real-session-id' } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.headers.get('X-KAI-Master-Session'), 'real-session-id');
});

test('no master-session header: answered 401 at the edge, nothing forwarded (2026-12-18)', async () => {
  const r = await request('master/report');
  assert.equal(r.status, 401);
  assert.equal((await r.json()).error, 'session_required');
  assert.equal(calls.length, 0);
});

test('the real bridge key and CF-Access headers are still attached for master paths', async () => {
  await request('master/login', { method: 'POST', body: { pin: '123456' } });
  assert.equal(calls[0].init.headers.get('Authorization'), 'Bearer test-bridge');
  assert.equal(calls[0].init.headers.get('CF-Access-Client-Id'), 'test-id');
});

test('master/login POST is proxied to the real backend path unchanged', async () => {
  await request('master/login', { method: 'POST', body: { pin: '123456' } });
  assert.equal(calls[0].url, 'https://api.projectkai.dev/api/master/login');
});

test('a dynamic lead-action path (uuid lead_id) is proxied with the master session forwarded', async () => {
  await request('master/leads/550e8400-e29b-41d4-a716-446655440000/convert', {
    method: 'POST',
    headers: { 'X-KAI-Master-Session': 'sess-1' },
    body: { pin: '123456' },
  });
  assert.equal(calls[0].url, 'https://api.projectkai.dev/api/master/leads/550e8400-e29b-41d4-a716-446655440000/convert');
  assert.equal(calls[0].init.headers.get('X-KAI-Master-Session'), 'sess-1');
});

test('a dynamic proposal-action path (kebab task_id) is proxied correctly', async () => {
  await request('master/proposals/demo-task-1/approve', { method: 'POST', headers: { 'X-KAI-Master-Session': 'sess-1' }, body: { pin: '123456' } });   // session needed since 2026-12-19
  assert.equal(calls[0].url, 'https://api.projectkai.dev/api/master/proposals/demo-task-1/approve');
});

test('an unrecognized lead action verb is rejected with 404, never reaches the backend', async () => {
  const resp = await request('master/leads/550e8400-e29b-41d4-a716-446655440000/wipe', { method: 'POST', body: { pin: '123456' } });
  assert.equal(resp.status, 404);
  assert.equal(calls.length, 0);
});

test('master/leads/export is proxied to its own exact path, distinct from the dynamic action route', async () => {
  await request('master/leads/export', { method: 'POST', headers: { 'X-KAI-Master-Session': 'sess-1' }, body: { pin: '123456' } });   // session needed since 2026-12-19
  assert.equal(calls[0].url, 'https://api.projectkai.dev/api/master/leads/export');
});

test('a master-session header is dropped on a public route even if a client actually sends one', async () => {
  // Stronger than "the real kai.astro code never sends this header" --
  // forwarding is gated on the route's CATEGORY (only "MASTER"), not
  // merely on whether the header happens to be present. Even a client
  // that deliberately attaches X-KAI-Master-Session to a public-chat
  // request never gets it forwarded upstream.
  // Part 7 (2026-12-14): chat/public is now answered by the hosted gateway and makes no upstream call at all,
  // so the forwarding check moves to `leads`, a public route that still reaches the backend.
  await request('leads', {
    method: 'POST',
    headers: { 'X-KAI-Master-Session': 'should-never-forward' },
    body: { name: 'n', email: 'n@example.com', message: 'hi' },
  });
  assert.equal(calls[0].init.headers.get('X-KAI-Master-Session'), null);
  calls.length = 0;
  await request('chat/public', { method: 'POST', headers: { 'X-KAI-Master-Session': 'x' }, body: { message: 'hi' } });
  assert.equal(calls.length, 0);
});
