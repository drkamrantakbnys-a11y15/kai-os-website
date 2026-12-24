import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/kai/[[path]].js';

// Security reconciliation (CEO Continuous Development Directive,
// Section 1): proves every protection ported in from the primary
// repo's independently-hardened version of this file actually holds,
// for both the routes that existed before the reconciliation and the
// new ones (leads, master/*) this worktree added on top of it.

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

function rawRequest(path, { method = 'GET', headers = {}, rawBody } = {}) {
  return onRequest({
    env,
    params: { path: path.split('/') },
    request: new Request('https://projectkai.dev/api/kai/' + path, {
      method,
      headers,
      ...(rawBody !== undefined ? { body: rawBody } : {}),
    }),
  });
}

function jsonRequest(path, { method = 'POST', body = {}, headers = {} } = {}) {
  return rawRequest(path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    rawBody: JSON.stringify(body),
  });
}

test('an unknown path is rejected with 404 and never reaches the backend', async () => {
  const resp = await rawRequest('totally/made/up/path');
  assert.equal(resp.status, 404);
  assert.equal((await resp.json()).error, 'route_not_allowed');
  assert.equal(calls.length, 0);
});

test('a known path with the wrong HTTP method is rejected with 405, not 404', async () => {
  const resp = await rawRequest('leads', { method: 'GET' }); // leads is POST-only
  assert.equal(resp.status, 405);
  assert.equal((await resp.json()).error, 'method_not_allowed');
  assert.equal(calls.length, 0);
});

test('path traversal via an encoded dot-segment is rejected before route matching', async () => {
  // Pages' own router decodes %2e%2e etc. into literal segments before
  // this Function ever sees params.path, so this exercises the segment
  // the Function itself would receive for a traversal attempt.
  const resp = await rawRequest('leads/../control/start', { method: 'POST' });
  assert.equal(resp.status, 404);
  assert.equal(calls.length, 0);
});

test('an uppercase or non-conforming segment is rejected even if it would otherwise match', async () => {
  const resp = await rawRequest('Leads', { method: 'POST' }); // case-sensitive: only "leads" is a real route
  assert.equal(resp.status, 404);
  assert.equal(calls.length, 0);
});

test('a POST with the wrong Content-Type is rejected with 415 before any body is read', async () => {
  const resp = await rawRequest('leads', {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    rawBody: JSON.stringify({ email: 'a@b.com' }),
  });
  assert.equal(resp.status, 415);
  assert.equal(calls.length, 0);
});

test('a POST body that is valid JSON but not an object (an array) is rejected', async () => {
  const resp = await rawRequest('leads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    rawBody: JSON.stringify([1, 2, 3]),
  });
  assert.equal(resp.status, 400);
  assert.equal((await resp.json()).error, 'json_object_required');
});

test('a POST body that is valid JSON but a bare scalar is rejected', async () => {
  const resp = await rawRequest('leads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    rawBody: '"just a string"',
  });
  assert.equal(resp.status, 400);
});

test('malformed (non-JSON) body text is rejected as invalid_request_body', async () => {
  const resp = await rawRequest('leads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    rawBody: '{not valid json',
  });
  assert.equal(resp.status, 400);
  assert.equal((await resp.json()).error, 'invalid_request_body');
});

test('an oversized body is rejected by the real byte-accurate streaming reader, not just a spoofable content-length check', async () => {
  // content-length is intentionally OMITTED here -- a client can lie
  // about or omit this header entirely; the real cap must come from
  // actually counting bytes read off the stream.
  const oversizedMessage = 'x'.repeat(10_000); // leads caps at 4KB
  const resp = await rawRequest('leads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' }, // no content-length set
    rawBody: JSON.stringify({ email: 'a@b.com', message: oversizedMessage }),
  });
  assert.equal(resp.status, 413);
  assert.equal(calls.length, 0);
});

test('a body right at the route-specific byte limit is accepted, proving the limit is per-route, not global', async () => {
  // master/chat is allowed up to 8KB; leads is capped at 4KB. A ~5KB
  // body would be rejected on /leads but must be accepted on
  // /master/chat, proving maxBodyBytes is read per-route, not from one
  // shared constant.
  const message = 'x'.repeat(4800);
  const resp = await jsonRequest('master/chat', { body: { session_id: 's', message }, headers: { 'X-KAI-Master-Session': 's' } });
  assert.equal(resp.status, 200);
});

test('an upstream 3xx redirect is never followed and the response body is discarded', async () => {
  let upstreamBodyCancelled = false;
  globalThis.fetch = async () => ({
    status: 302,
    body: { cancel: async () => { upstreamBodyCancelled = true; } },
  });
  const resp = await jsonRequest('leads', { headers: { 'CF-Connecting-IP': '198.51.100.71' }, body: { name: 'n', email: 'n@example.com', message: 'hi' } });
  assert.equal(resp.status, 502);
  assert.equal((await resp.json()).error, 'upstream_redirect_denied');
  assert.equal(upstreamBodyCancelled, true);
});

test('the outgoing fetch always sets redirect: "manual"', async () => {
  await jsonRequest('leads', { headers: { 'CF-Connecting-IP': '198.51.100.72' }, body: { name: 'n', email: 'n@example.com', message: 'hi' } });
  assert.equal(calls[0].init.redirect, 'manual');
});

test('every response carries cache-control: no-store, success or error', async () => {
  const errorResp = await rawRequest('nonexistent');
  assert.equal(errorResp.headers.get('cache-control'), 'no-store');
  const okResp = await jsonRequest('chat/public', { body: { conversation_id: 'c1', message: 'hi' } });
  assert.equal(okResp.headers.get('cache-control'), 'no-store');
});

test('a GET request never has its body read or Content-Type enforced (none expected)', async () => {
  // 2026-12-24: anonymous status is answered locally, so the forwarded GET is now an owner route with a session.
  const resp = await rawRequest('master/report', { method: 'GET', headers: { 'X-KAI-Master-Session': 's' } });
  assert.equal(resp.status, 200);
  assert.equal(calls.length, 1);
});

test('the control passphrase gate still rejects an unconfigured deployment with 503, not a silent pass-through', async () => {
  const resp = await jsonRequest('control/start', { body: {} });
  assert.equal(resp.status, 503);
  assert.equal(calls.length, 0);
});

test('the control passphrase gate rejects a wrong passphrase with 401 once configured', async () => {
  const envWithPassphrase = { ...env, KAI_CONTROL_PASSPHRASE: 'correct-passphrase' };
  const resp = await onRequest({
    env: envWithPassphrase,
    params: { path: 'control/start'.split('/') },
    request: new Request('https://projectkai.dev/api/kai/control/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-KAI-Control-Passphrase': 'wrong' },
      body: '{}',
    }),
  });
  assert.equal(resp.status, 401);
  assert.equal(calls.length, 0);
});
