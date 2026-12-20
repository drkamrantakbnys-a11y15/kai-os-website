import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest, redactStatus } from '../functions/api/kai/[[path]].js';

const env = { KAI_BRIDGE_API_KEY: 'test-bridge', KAI_CONTROL_PASSPHRASE: 'correct horse battery staple' };
const FULL = {
  'control/status': { control_state: 'PAUSED', last_state_change_by: 'codex_phase5', current_job: { topic_id: 't1' }, runway_decision: 'x' },
  'system/status': { health_summary: { GREEN: 10, YELLOW: 1, RED: 2 }, pending_self_upgrade_proposals: 6, youtube_channels_ok: false, last_verified: '2026-12-19T06:22:43Z' },
};
let calls;
const originalFetch = globalThis.fetch;
test.beforeEach(() => { calls = []; globalThis.fetch = async (url, init) => { calls.push({ url, init });
  const key = Object.keys(FULL).find((k) => url.endsWith('/api/' + k));
  return new Response(JSON.stringify(key ? FULL[key] : { ok: true }), { status: key || !url.includes('/master/') ? 200 : 404 }); }; });
test.after(() => { globalThis.fetch = originalFetch; });
const req = (path, { method = 'GET', headers = {}, body } = {}) => onRequest({ env, params: { path: path.split('/') },
  request: new Request('https://projectkai.dev/api/kai/' + path, { method, headers: { 'content-type': 'application/json',
    'CF-Connecting-IP': '203.0.113.' + Math.floor(Math.random() * 200), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }) });

test('anonymous control/status (Part 9.6b): answered without contacting the backend, no state, actor, job or runway', async () => {
  calls = [];
  const d = await (await req('control/status')).json();
  assert.deepEqual(d, { control_state: 'UNKNOWN', detail: 'founder_authentication_required' });
  assert.equal(calls.length, 0);
});

test('anonymous system/status (Part 9.6): public-service availability only; the private backend is never contacted', async () => {
  for (const headers of [{}, { 'X-KAI-Control-Passphrase': 'nope' }]) {
    calls = [];
    const d = await (await req('system/status', { headers })).json();
    assert.deepEqual(Object.keys(d).sort(), ['available', 'mode', 'private_detail', 'service']);
    assert.equal(d.service, 'public_kai'); assert.equal(d.private_detail, 'founder_authentication_required');
    assert.equal(calls.length, 0);
    const text = JSON.stringify(d);
    for (const leak of ['health', 'RED', 'youtube', 'proposal', 'last_verified', 'degraded']) assert.ok(!text.includes(leak), leak);
  }
});

test('owner with the control passphrase still gets full system/status detail from the backend', async () => {
  calls = [];
  const d = await (await req('system/status', { headers: { 'X-KAI-Control-Passphrase': 'correct horse battery staple' } })).json();
  assert.equal(d.pending_self_upgrade_proposals, 6); assert.equal(d.health_summary.RED, 2); assert.equal(calls.length, 1);
});

test('owner with the control passphrase still sees full detail; a wrong passphrase gets the redacted view', async () => {
  const full = await (await req('control/status', { headers: { 'X-KAI-Control-Passphrase': 'correct horse battery staple' } })).json();
  assert.equal(full.last_state_change_by, 'codex_phase5');
  const wrong = await (await req('control/status', { headers: { 'X-KAI-Control-Passphrase': 'nope' } })).json();
  assert.equal(wrong.detail, 'founder_authentication_required'); assert.equal(wrong.last_state_change_by, undefined);
});

test('redaction never echoes unexpected values', () => {
  assert.equal(redactStatus('control_status', { control_state: '<img src=x onerror=alert(1)>' }).control_state, 'UNKNOWN');
  assert.equal(redactStatus('system_status', {}).status, 'unknown');
});

test('every owner route except login answers 401 without a session and never reaches the backend', async () => {
  for (const [path, method, body] of [['master/report', 'GET'], ['master/chat', 'POST', { message: 'hi' }], ['master/logout', 'POST', {}],
    ['master/leads/export', 'POST', {}], ['master/proposals/a-1/approve', 'POST', {}],
    ['master/leads/550e8400-e29b-41d4-a716-446655440000/delete', 'POST', {}]]) {
    const r = await req(path, { method, body });
    assert.equal(r.status, 401, path); assert.equal((await r.json()).error, 'session_required');
  }
  assert.equal(calls.length, 0);
  await req('master/login', { method: 'POST', body: { pin: '000000' } });
  assert.equal(calls.length, 1);
});
