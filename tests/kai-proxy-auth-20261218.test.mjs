import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/kai/[[path]].js';
import { KNOWLEDGE as PUBLIC_KNOWLEDGE } from '../lib/public-kai/knowledge.js';

const env = { KAI_BRIDGE_API_KEY: 'test-bridge', KAI_CONTROL_PASSPHRASE: 'correct horse battery staple' };
let calls;
const originalFetch = globalThis.fetch;
test.beforeEach(() => { calls = []; globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response('{"ok":true}'); }; });
test.after(() => { globalThis.fetch = originalFetch; });

function req(path, { method = 'GET', headers = {}, body } = {}) {
  return onRequest({ env, params: { path: path.split('/') }, request: new Request('https://projectkai.dev/api/kai/' + path, {
    method, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '203.0.113.' + Math.floor(Math.random() * 200), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}) }) });
}

test('control: wrong, empty, prefix and longer passphrases are refused; nothing reaches the backend', async () => {
  for (const p of ['', 'correct', 'correct horse battery stapl', 'correct horse battery staple!', 'CORRECT HORSE BATTERY STAPLE']) {
    const r = await req('control/stop', { method: 'POST', body: {}, headers: { 'X-KAI-Control-Passphrase': p } });
    assert.equal(r.status, 401, JSON.stringify(p));
  }
  assert.equal(calls.length, 0);
});

test('control: the exact passphrase is still accepted', async () => {
  const r = await req('control/stop', { method: 'POST', body: {}, headers: { 'X-KAI-Control-Passphrase': 'correct horse battery staple' } });
  assert.equal(r.status, 200);
  assert.equal(calls.length, 1);
});

test('master: report without a session is 401 at the edge; login and other routes unchanged', async () => {
  const r = await req('master/report');
  assert.equal(r.status, 401);
  assert.equal(calls.length, 0);
  await req('master/login', { method: 'POST', body: { pin: '123456' } });
  assert.equal(calls.length, 1);
});

test('public status routes used by /kai and /admin keep working unchanged', async () => {
  assert.equal((await req('system/status')).status, 200);
  assert.equal((await req('control/status')).status, 200);
});

test('public knowledge states its real limits: no free browsing, no live market prices (updated 2026-12-19)', () => {
  const text = JSON.stringify(PUBLIC_KNOWLEDGE);
  assert.match(text, /cannot browse the internet freely/);
  assert.match(text, /no live stock, index, commodity or crypto prices/);
});
