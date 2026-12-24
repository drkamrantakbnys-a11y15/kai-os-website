import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequest, safeErrorCode } from '../functions/api/kai/[[path]].js';

const PASS = 'correct horse battery staple';
const full = { KAI_BRIDGE_API_KEY: 'bridge-secret', KAI_CONTROL_PASSPHRASE: PASS, CF_ACCESS_CLIENT_ID: 'cid', CF_ACCESS_CLIENT_SECRET: 'csec' };
const PRIVATE = { health_summary: { GREEN: 10, RED: 2 }, youtube_channels_ok: false, pending_self_upgrade_proposals: 6, control_state: 'PAUSED', last_state_change_by: 'someone' };
const STATUS = ['health', 'system/status', 'control/status'];
let calls, upstream;
const originalFetch = globalThis.fetch;
test.beforeEach(() => { calls = []; upstream = () => new Response(JSON.stringify(PRIVATE)); globalThis.fetch = async (url, init) => { calls.push({ url, init }); return upstream(); }; });
test.after(() => { globalThis.fetch = originalFetch; });
let ip = 0;
const req = (path, { method = 'GET', headers = {}, body, env = full } = {}) => onRequest({ env, params: { path: path.split('/') },
  request: new Request('https://projectkai.dev/api/kai/' + path, { method, headers: { 'content-type': 'application/json', 'CF-Connecting-IP': `198.51.100.${++ip}`, ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }) });

test('anonymous status routes: same fixed answer, backend never contacted', async () => {
  for (const p of STATUS) {
    const r = await req(p);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { service: 'projectkai_website', available: true, detail: 'founder_authentication_required' });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  }
  assert.equal(calls.length, 0);
});

test('the anonymous answer is identical whether the private system is up, down or unconfigured', async () => {
  const seen = new Set();
  for (const p of STATUS) {
    seen.add(await (await req(p)).text());
    upstream = () => { throw new Error('tunnel down'); };
    seen.add(await (await req(p)).text());
    seen.add(await (await req(p, { env: {} })).text());
  }
  assert.equal(seen.size, 1);
});

test('wrong or partial passphrases are treated as anonymous; no signal is given', async () => {
  for (const v of ['', 'x', PASS.slice(0, -1), PASS + ' x', PASS.toUpperCase()]) {
    const r = await req('system/status', { headers: { 'X-KAI-Control-Passphrase': v } });
    assert.equal((await r.json()).detail, 'founder_authentication_required', v);
  }
  assert.equal(calls.length, 0);
});

test('an unset passphrase never makes anybody the owner', async () => {
  const env = { ...full, KAI_CONTROL_PASSPHRASE: undefined };
  for (const v of ['', 'undefined', 'null']) assert.equal((await (await req('health', { env, headers: { 'X-KAI-Control-Passphrase': v } })).json()).available, true);
  assert.equal(calls.length, 0);
});

test('the Founder still gets the full private detail with the passphrase', async () => {
  for (const p of STATUS) assert.deepEqual(await (await req(p, { headers: { 'X-KAI-Control-Passphrase': PASS } })).json(), PRIVATE);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].init.headers.get('Authorization'), 'Bearer bridge-secret');
});

test('owner routes without a session are refused at the edge; login stays open', async () => {
  for (const [p, m] of [['master/report', 'GET'], ['master/logout', 'POST'], ['master/chat', 'POST'], ['master/leads/export', 'POST'], ['master/proposals/abc/approve', 'POST'], ['master/leads/abc/delete', 'POST']]) {
    assert.equal((await req(p, { method: m, body: m === 'POST' ? {} : undefined })).status, 401, p);
  }
  assert.equal(calls.length, 0);
  assert.equal((await req('master/login', { method: 'POST', body: { pin: '1' } })).status, 200);
  assert.equal((await req('master/chat', { method: 'POST', body: { m: 1 }, headers: { 'X-KAI-Master-Session': 's' } })).status, 200);
  assert.equal(calls.length, 2);
});

test('anonymous errors never name configuration, tunnel, Access or upstream text', async () => {
  const bad = /KAI_|CF_|tunnel|access|bridge|passphrase|traceback|api\.projectkai/i;
  const lead = (env = full) => req('leads', { method: 'POST', body: { name: 'a' }, env });
  const texts = [await (await lead({})).text()];
  upstream = () => { throw new Error('ECONNREFUSED api.projectkai.dev'); };
  texts.push(await (await lead()).text());
  upstream = () => new Response(JSON.stringify({ error: 'Traceback: D:\\\\JARVIS' }), { status: 500 });
  texts.push(await (await lead()).text(), await (await req('master/login', { method: 'POST', body: { pin: '1' } })).text());
  texts.push(await (await req('control/start', { method: 'POST', body: {}, env: { KAI_BRIDGE_API_KEY: 'k' } })).text());
  for (const t of texts) assert.doesNotMatch(t, bad);
  upstream = () => new Response(JSON.stringify({ error: 'duplicate_submission' }), { status: 409 });
  const dup = await lead(); assert.equal(dup.status, 409); assert.equal((await dup.json()).error, 'duplicate_submission');
  assert.equal(safeErrorCode('Host down at 10.0.0.1'), 'upstream_error');
});

test('admin page sends the passphrase for status and escapes visitor text; headers are present', () => {
  const admin = readFileSync('src/pages/admin.astro', 'utf8');
  assert.match(admin, /control\/status", \{ headers: passphraseHeaders\(\) \}/);
  assert.doesNotMatch(admin, /\$\{(c|r)\.(body|name|request|reason|category)/);
  const h = readFileSync('public/_headers', 'utf8');
  for (const x of [/frame-ancestors 'none'/, /object-src 'none'/, /Strict-Transport-Security/, /nosniff/, /microphone=\(\)/]) assert.match(h, x);
});

test('text from a shared search link is escaped before it is shown', () => {
  for (const f of ['src/pages/search.astro', 'src/components/KaiAssistant.astro']) {
    const src = readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /"\$\{query\}"/, f);
    assert.match(src, /esc\(query\)/, f);
  }
});
