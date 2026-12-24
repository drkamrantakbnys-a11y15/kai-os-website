// Cloudflare Pages Function -- same-origin proxy to the KAI OS backend
// bridge (api.projectkai.dev, behind Cloudflare Access + Tunnel).
//
// SECURITY RECONCILIATION (CEO Continuous Development Directive,
// Section 1): the primary website repo (D:\JARVIS_SYSTEM\kai-os-website,
// uncommitted, last touched 2026-09-27 -- predates and is independent
// of this worktree's own commits here) hardened this exact file with
// protections this worktree's version did not have: an exact-path
// route allowlist (rather than prefix/catch-all dispatch), per-segment
// character validation, Content-Type enforcement, a real byte-accurate
// streaming body-size cap (not the spoofable content-length header
// alone), and explicit rejection of upstream redirects (closes an SSRF-
// via-redirect path that could leak the Authorization/Access headers
// to an attacker-controlled host). This worktree independently built
// real capabilities the primary's hardened version never had: /leads,
// the entire Master KAI BOT session-forwarding contract, and a
// KV-backed durable cross-isolate rate-limit block layer.
//
// This file merges both: every protection from the primary's hardened
// design is preserved and now applies uniformly to every route,
// including the new ones -- no new route is exempt from exact-path
// matching, segment validation, Content-Type/body-shape checks, byte-
// accurate size limits, or redirect rejection. The ROUTES table below
// is the single source of truth for "which requests may ever leave
// this edge for the real backend" -- reviewed route by route, not
// pattern-guessed.
//
// This Function only works once this Pages project's own environment
// variables are configured (Cloudflare Pages dashboard -> Settings ->
// Environment variables, "production"):
//
//   KAI_BRIDGE_API_KEY        -- the same bearer key backend_api/.env already uses
//   CF_ACCESS_CLIENT_ID       -- from a Cloudflare Access Service Token you create
//   CF_ACCESS_CLIENT_SECRET   -- from that same Service Token
//   KAI_CONTROL_PASSPHRASE    -- a passphrase YOU choose, required only for
//                                 START/STOP/EMERGENCY_STOP/RUNWAY actions
//   RATE_LIMIT_KV (optional)  -- a Workers KV namespace binding for the
//                                 durable cross-isolate block layer (see below)
//
// None of these are ever committed to this repo, ever sent to the
// browser, or ever visible in the built JS bundle -- they exist only
// as Pages Function server-side environment bindings (`context.env`).
// Until KAI_CONTROL_PASSPHRASE is set, EVERY control request is
// rejected with 503 (not silently allowed) -- there is no window where
// that gate is fake and lets everyone through.

import { handlePublicChat, handlePublicStatus } from "../../../lib/public-kai/gateway.js";

const BACKEND_ORIGIN = "https://api.projectkai.dev";

// A path segment may only be lowercase letters, digits, and hyphens,
// 1-100 characters -- rejects path/host injection, encoded separators,
// dot segments ("..") , backslashes, uppercase tricks, empty segments,
// and anything Unicode-confusable, before any route matching happens.
const SEGMENT_RE = /^[a-z0-9-]{1,100}$/;
const ID_SEGMENT = "[a-z0-9-]{1,100}"; // covers both uuid4 lead_id and kebab-case task_id

// Every request this edge will EVER forward lives here, one entry per
// real backend route this site's own pages call -- reviewed
// individually, not inferred from a prefix. `category` controls which
// headers/limits apply (see categorize() and bodyLimitFor() below).
const ROUTES = [
  // 2026-12-24: anonymous callers of these three get a fixed local answer; only the control passphrase reaches the backend.
  { method: "GET", pattern: /^health$/, category: "PUBLIC", ownerOnly: true },
  { method: "GET", pattern: /^system\/status$/, category: "PUBLIC", ownerOnly: true },
  { method: "GET", pattern: /^control\/status$/, category: "PUBLIC", ownerOnly: true },

  // HOSTED (Part 6/7, 2026-12-14): visitor chat and its readiness are answered by the independently hosted gateway
  // (lib/public-kai, Workers AI binding `AI`) BEFORE any bridge credential is read -- never the tunnel or the workstation.
  { method: "POST", pattern: /^chat\/public$/, category: "HOSTED", rateLimit: "chat", maxBodyBytes: 16 * 1024 },
  { method: "GET", pattern: /^public\/status$/, category: "HOSTED" },
  { method: "POST", pattern: /^leads$/, category: "PUBLIC", rateLimit: "leads", maxBodyBytes: 4 * 1024 },

  { method: "POST", pattern: /^control\/start$/, category: "CONTROL" },
  { method: "POST", pattern: /^control\/stop$/, category: "CONTROL" },
  { method: "POST", pattern: /^control\/emergency-stop$/, category: "CONTROL" },
  { method: "POST", pattern: /^control\/runway$/, category: "CONTROL" },

  { method: "POST", pattern: /^master\/login$/, category: "MASTER" },
  { method: "POST", pattern: /^master\/logout$/, category: "MASTER" },
  { method: "GET", pattern: /^master\/report$/, category: "MASTER" },
  { method: "POST", pattern: /^master\/chat$/, category: "MASTER", maxBodyBytes: 8 * 1024 },
  { method: "POST", pattern: new RegExp(`^master/leads/${ID_SEGMENT}/(contact|decline|convert|delete)$`), category: "MASTER" },
  { method: "POST", pattern: /^master\/leads\/export$/, category: "MASTER" },
  { method: "POST", pattern: new RegExp(`^master/proposals/${ID_SEGMENT}/(approve|reject)$`), category: "MASTER" },
];

const DEFAULT_MAX_BODY_BYTES = 4 * 1024; // every route not listed above gets this conservative default

function bodyLimitFor(route) {
  return route.maxBodyBytes || DEFAULT_MAX_BODY_BYTES;
}

function matchRoute(method, subPath) {
  let pathMatchedWithDifferentMethod = false;
  for (const route of ROUTES) {
    if (route.pattern.test(subPath)) {
      if (route.method === method) return route;
      pathMatchedWithDifferentMethod = true;
    }
  }
  return pathMatchedWithDifferentMethod ? "method_not_allowed" : null;
}

// Public chat (/api/kai/chat/public -> backend /api/chat/public) is the
// first route reachable by anonymous internet visitors rather than just
// the owner's own admin/command-center pages, and each call can
// trigger a real local model inference -- worth a tighter, dedicated
// limit on top of whatever the backend's own rate_limit.py already
// enforces (defense in depth, not a replacement for it).
//
// Lead submission (/api/kai/leads -> backend /api/leads): a real
// visitor submits this once, rarely twice -- a much tighter window
// than chat. The backend's own global rate limit and duplicate-
// submission check (core/revenue_streams/lead_store.py) remain the
// real, persistent defense; this is one more layer, closer to the edge.
//
// Both counters live in the Worker/Pages Function module scope, which
// Cloudflare does NOT guarantee persists between invocations (an
// isolate can be evicted and recreated at any time) -- best-effort
// defense-in-depth for a single warm isolate. The durable KV layer
// below closes that specific gap.
const RATE_LIMITS = {
  chat: { windowMs: 60_000, maxRequests: 12, store: new Map() },
  leads: { windowMs: 60 * 60_000, maxRequests: 5, store: new Map() },
};

function isRateLimited(kind, clientKey) {
  const cfg = RATE_LIMITS[kind];
  const now = Date.now();
  const timestamps = (cfg.store.get(clientKey) || []).filter((t) => now - t < cfg.windowMs);
  if (timestamps.length >= cfg.maxRequests) {
    cfg.store.set(clientKey, timestamps);
    return true;
  }
  timestamps.push(now);
  cfg.store.set(clientKey, timestamps);
  // Bound each map itself so a flood of distinct IPs can't grow it
  // unboundedly within one warm isolate's lifetime.
  if (cfg.store.size > 5000) {
    const oldestKey = cfg.store.keys().next().value;
    cfg.store.delete(oldestKey);
  }
  return false;
}

// Durable, cross-isolate block layer (optional). Verified via WebSearch
// (not assumed): Cloudflare's native per-URL "Rate Limiting Rules"
// require a Business plan; Workers KV is free-tier available but
// capped at 1,000 WRITES/day (100,000 reads/day) -- a naive design
// writing on every request would exhaust that budget almost
// immediately. This writes to KV ONLY when a client is ACTUALLY rate-
// limited by the in-memory counter above (rare), with a TTL per
// category below; every request pays one cheap KV read (ample budget)
// to check for an existing block, so a ban survives this isolate being
// evicted and a fresh one spun up elsewhere.
//
// Entirely optional: if env.RATE_LIMIT_KV is unbound or any KV call
// throws, every function below is a no-op and behavior is identical to
// in-memory-only -- this never fails a request closed because of a KV
// outage.
const DURABLE_BLOCK_TTL_SECONDS = {
  chat: 600,   // 10 minutes
  leads: 3600, // 1 hour -- leads are rarer/higher-value than chat turns
};

async function isDurablyBlocked(env, kind, clientKey) {
  if (!env.RATE_LIMIT_KV) return false;
  try {
    const value = await env.RATE_LIMIT_KV.get(`blocked:${kind}:${clientKey}`);
    return value !== null;
  } catch {
    return false; // additive, best-effort layer only -- the in-memory limiter already ran
  }
}

async function recordDurableBlock(env, kind, clientKey) {
  if (!env.RATE_LIMIT_KV) return;
  const ttl = DURABLE_BLOCK_TTL_SECONDS[kind];
  if (!ttl) return;
  try {
    await env.RATE_LIMIT_KV.put(`blocked:${kind}:${clientKey}`, "1", { expirationTtl: ttl });
  } catch {
    // Best-effort -- a transient KV write failure here only means the
    // NEXT isolate might not inherit the block, never that this
    // request's own rate limit was bypassed.
  }
}

const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" };

function unavailable(reason) {
  return new Response(JSON.stringify({ error: "backend_bridge_not_configured", reason }), {
    status: 503,
    headers: JSON_HEADERS,
  });
}

// 2026-12-18: constant-time passphrase comparison. Both values are hashed first so their lengths are equal, then
// every byte is compared without an early exit (no timing signal about how much of the guess was right).
async function constantTimeEqual(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(String(a))),
                                      crypto.subtle.digest("SHA-256", enc.encode(String(b)))]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function jsonError(status, error) {
  return new Response(JSON.stringify({ status: "error", error }), {
    status,
    headers: JSON_HEADERS,
  });
}

// A real, byte-accurate cap via streaming read -- NOT the content-length
// header alone, which a client can simply omit or lie about.
async function boundedBody(request, maxBytes) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const pathSegments = Array.isArray(params.path) ? params.path : [params.path].filter(Boolean);
  const subPath = pathSegments.join("/");

  // Reject malformed shapes before any route matching: every segment
  // must be a plain lowercase/digit/hyphen token.
  if (pathSegments.length === 0 || pathSegments.some((part) => typeof part !== "string" || !SEGMENT_RE.test(part))) {
    return jsonError(404, "route_not_allowed");
  }

  const route = matchRoute(request.method, subPath);
  if (route === null) return jsonError(404, "route_not_allowed");
  if (route === "method_not_allowed") return jsonError(405, "method_not_allowed");

  if (route.category === "HOSTED") {
    if (request.method === "GET") return handlePublicStatus(env);
    const clientKey = request.headers.get("CF-Connecting-IP") || "unknown";
    if (await isDurablyBlocked(env, route.rateLimit, clientKey)) return jsonError(429, "rate_limited");
    if (isRateLimited(route.rateLimit, clientKey)) {
      await recordDurableBlock(env, route.rateLimit, clientKey);
      return jsonError(429, "rate_limited");
    }
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return jsonError(415, "json_required");
    }
    const text = await boundedBody(request, bodyLimitFor(route));
    if (text === null) return jsonError(413, "request_too_large");
    return handlePublicChat(new Request(request.url, { method: "POST", headers: request.headers, body: text }), env);
  }

  // 2026-12-24 (privacy correction): an anonymous caller is answered from this Function alone. It learns nothing about
  // the private backend: not its health, its control state, nor whether the tunnel is up. Public chat availability has
  // its own hosted route (public/status), which never depends on the private system.
  const providedPassphrase = request.headers.get("X-KAI-Control-Passphrase") || "";
  const owner = Boolean(providedPassphrase && env.KAI_CONTROL_PASSPHRASE &&
    (await constantTimeEqual(providedPassphrase, env.KAI_CONTROL_PASSPHRASE)));
  if (route.ownerOnly && !owner) {
    return new Response(JSON.stringify({ service: "projectkai_website", available: true, detail: "founder_authentication_required" }),
      { status: 200, headers: JSON_HEADERS });
  }
  // Owner routes without a session are refused here instead of reaching (and so probing) the backend. Login stays open.
  if (route.category === "MASTER" && subPath !== "master/login" && !request.headers.get("X-KAI-Master-Session")) {
    return jsonError(401, "session_required");
  }
  // Only a caller with the passphrase or a master session sees configuration or tunnel wording and raw backend errors.
  const trusted = owner || (route.category === "MASTER" && subPath !== "master/login");

  if (!env.KAI_BRIDGE_API_KEY) {
    return trusted ? unavailable("KAI_BRIDGE_API_KEY is not set on this Pages project yet.") : jsonError(503, "service_unavailable");
  }

  if (route.category === "CONTROL") {
    if (!env.KAI_CONTROL_PASSPHRASE) {
      return jsonError(503, "service_unavailable");
    }
    if (!owner) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: JSON_HEADERS,
      });
    }
  }

  // Rate limiting / durable blocks happen BEFORE body reading, so an
  // already-blocked or already-over-the-window client never costs a
  // KV write, a body read, or an upstream fetch.
  if (route.rateLimit) {
    const clientKey = request.headers.get("CF-Connecting-IP") || "unknown";
    if (await isDurablyBlocked(env, route.rateLimit, clientKey)) {
      return jsonError(429, "rate_limited");
    }
    if (isRateLimited(route.rateLimit, clientKey)) {
      await recordDurableBlock(env, route.rateLimit, clientKey);
      return jsonError(429, "rate_limited");
    }
  }

  let body;
  if (request.method === "POST") {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return jsonError(415, "json_required");
    }
    try {
      body = await boundedBody(request, bodyLimitFor(route));
      if (body === null) return jsonError(413, "request_too_large");
      const parsed = JSON.parse(body);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return jsonError(400, "json_object_required");
    } catch {
      return jsonError(400, "invalid_request_body");
    }
  }

  const upstreamHeaders = new Headers();
  upstreamHeaders.set("Authorization", `Bearer ${env.KAI_BRIDGE_API_KEY}`);
  upstreamHeaders.set("content-type", "application/json");
  if (env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET) {
    upstreamHeaders.set("CF-Access-Client-Id", env.CF_ACCESS_CLIENT_ID);
    upstreamHeaders.set("CF-Access-Client-Secret", env.CF_ACCESS_CLIENT_SECRET);
  }
  // Master KAI BOT (owner-only): forward the caller's session token
  // ONLY for routes that actually need it. This Function makes no
  // authorization decision itself -- the real check (is this token a
  // currently valid, scope=="master" session?) happens entirely in
  // backend_api/app.py's before_request, fresh on every request. Never
  // forwarding this header to PUBLIC/CONTROL routes is extra discipline
  // against ever leaking it somewhere it has no reason to be, even
  // though those backend routes would simply ignore it today.
  if (route.category === "MASTER") {
    const masterSessionToken = request.headers.get("X-KAI-Master-Session");
    if (masterSessionToken) upstreamHeaders.set("X-KAI-Master-Session", masterSessionToken);
  }

  const upstreamUrl = `${BACKEND_ORIGIN}/api/${subPath}`;
  const init = {
    method: request.method,
    headers: upstreamHeaders,
    // Workers can forward sensitive headers (Authorization, CF-Access-*)
    // on redirects. Never follow an upstream redirect to another host,
    // private address or path -- handle it ourselves below instead.
    redirect: "manual",
  };
  if (request.method === "POST") {
    init.body = body;
  }

  let upstreamResponse;
  try {
    upstreamResponse = await fetch(upstreamUrl, init);
  } catch (err) {
    return trusted ? unavailable("Could not reach the backend bridge (Tunnel/Access may be down).") : jsonError(503, "service_unavailable");
  }

  if (upstreamResponse.status >= 300 && upstreamResponse.status < 400) {
    await upstreamResponse.body?.cancel();
    return jsonError(502, "upstream_redirect_denied");
  }

  if (!trusted && !upstreamResponse.ok) {
    let data = {};
    try { data = await upstreamResponse.json(); } catch { data = {}; }
    return jsonError(upstreamResponse.status, safeErrorCode(data?.error));
  }

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    headers: JSON_HEADERS,
  });
}

// Keep an upstream error only if it is a short machine code; sentences, traces and host names become generic.
export function safeErrorCode(value) {
  return typeof value === "string" && /^[a-z0-9_]{1,48}$/.test(value) ? value : "upstream_error";
}
