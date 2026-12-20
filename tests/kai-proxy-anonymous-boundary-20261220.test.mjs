import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest, safeErrorCode } from '../functions/api/kai/[[path]].js';

// Part 9.6b (2026-12-20): what an anonymous visitor can learn about the private backend through /api/kai/*.
const PASS = 'correct horse battery staple';
const env = { KAI_BRIDGE_API_KEY: 'test-bridge', KAI_CONTROL_PASSPHRASE: PASS };
let calls; let upstream;
const originalFetch = globalThis.fetch;
test.beforeEach(() => { calls = []; upstream = () => new Response('{"ok":true}');
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return upstream(url); }; });
test.after(() => { globalThis.fetch = originalFetch; });
const req = (path, { method = 'GET', headers = {}, body } = {}, e = env) => onRequest({ env: e, params: { path: path.split('/') },
  request: new Request('https://projectkai.dev/api/kai/' + path, { method, headers: { 'content-type': 'application/json',
    'CF-Connecting-IP': '198.51.100.' + Math.floor(Math.random() * 200), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }) });
const LEAKS = ['Tunnel', 'Access', 'Traceback', 'backend_bridge', 'KAI_BRIDGE', 'RED', 'summary'];

test('anonymous health: answered locally, the backend is never contacted, nothing private in the body', async () => {
  upstream = () => new Response(JSON.stringify({ summary: { GREEN: 3, RED: 2 }, total_checks: 5 }));
  const r = await req('health'); const text = await r.text();
  assert.equal(r.status, 200); assert.equal(calls.length, 0);
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ['available', 'mode', 'private_detail', 'service']);
  for (const leak of LEAKS) assert.ok(!text.includes(leak), leak);
});

test('owner health with the passphrase still reaches the backend and gets its full answer', async () => {
  upstream = () => new Response(JSON.stringify({ summary: { GREEN: 3, RED: 2 }, total_checks: 5 }));
  const d = await (await req('health', { headers: { 'X-KAI-Control-Passphrase': PASS } })).json();
  assert.equal(calls.length, 1); assert.equal(d.summary.RED, 2);
});

test('backend down: an anonymous status call cannot tell (same 200 answer, no backend call)', async () => {
  upstream = () => { throw new Error('connect ECONNREFUSED'); };
  for (const path of ['health', 'system/status', 'control/status']) {
    const r = await req(path); assert.equal(r.status, 200, path);
  }
  assert.equal(calls.length, 0);
});

test('anonymous lead submission: an unreachable backend gives a fixed code, no tunnel or configuration wording', async () => {
  upstream = () => { throw new Error('connect ECONNREFUSED'); };
  const r = await req('leads', { method: 'POST', body: { name: 'A', email: 'a@example.com', message: 'hi', consent: true } });
  const text = await r.text();
  assert.equal(r.status, 503); assert.equal(JSON.parse(text).error, 'service_unavailable');
  for (const leak of LEAKS) assert.ok(!text.includes(leak), leak);
});

test('anonymous lead submission: an upstream error keeps its status and a short code, never its message text', async () => {
  upstream = () => new Response(JSON.stringify({ error: 'Traceback (most recent call last): File "/srv/app.py"', detail: 'db at 10.0.0.5' }), { status: 500 });
  let r = await req('leads', { method: 'POST', body: { name: 'A', email: 'a@example.com', message: 'hi', consent: true } });
  let text = await r.text();
  assert.equal(r.status, 500); assert.deepEqual(JSON.parse(text), { status: 'error', error: 'upstream_error' });
  upstream = () => new Response(JSON.stringify({ error: 'rate_limited', retry: 'internal' }), { status: 429 });
  r = await req('leads', { method: 'POST', body: { name: 'A', email: 'a@example.com', message: 'hi', consent: true } });
  assert.deepEqual(await r.json(), { status: 'error', error: 'rate_limited' });
});

test('missing bridge key: anonymous gets a fixed code, the owner gets the configuration reason', async () => {
  const noKey = { KAI_CONTROL_PASSPHRASE: PASS };
  const anon = await (await req('leads', { method: 'POST', body: { name: 'A' } }, noKey)).json();
  assert.equal(anon.error, 'service_unavailable'); assert.equal(anon.reason, undefined);
  const owner = await (await req('control/status', { headers: { 'X-KAI-Control-Passphrase': PASS } }, noKey)).json();
  assert.match(owner.reason, /KAI_BRIDGE_API_KEY/);
});

test('authenticated Founder routes keep the backend error text (master session, passphrase control)', async () => {
  upstream = () => new Response(JSON.stringify({ error: 'decision must be one of approve, reject' }), { status: 400 });
  const r = await req('master/proposals/a-1/approve', { method: 'POST', headers: { 'X-KAI-Master-Session': 's' }, body: {} });
  assert.equal(r.status, 400); assert.match((await r.json()).error, /decision must be one of/);
});

test('safeErrorCode keeps only short machine codes', () => {
  assert.equal(safeErrorCode('rate_limited'), 'rate_limited');
  for (const bad of ['Bad Thing', '<script>', 'x'.repeat(49), undefined, 42, null]) assert.equal(safeErrorCode(bad), 'upstream_error');
});
