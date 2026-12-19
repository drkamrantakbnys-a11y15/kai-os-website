// Part 9.3 (2026-12-19): Founder physical acceptance failed on microphone, Hindi/Hinglish speech and conversation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { speechPlan, hinglishToSpeech } from '../lib/public-kai/speech.js';
import { systemPrompt, validate, PERSONALITY_VERSION, KAI_HINDI_SELF } from '../lib/public-kai/gateway.js';

test('microphone: blocked site-wide, allowed for its own origin on /kai only', () => {
  const h = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').replace(/\r/g, '');
  const all = h.slice(h.indexOf('/*\n'), h.indexOf('/kai*'));
  assert.match(all, /Permissions-Policy: geolocation=\(\), microphone=\(\), camera=\(\)/);
  const kai = h.slice(h.indexOf('/kai*'));
  assert.match(kai, /! Permissions-Policy/);
  assert.match(kai, /microphone=\(self\)/);
  assert.doesNotMatch(kai, /microphone=\*/);
});

test('Hinglish is spoken by a Hindi voice with Hindi words in Devanagari and English terms kept', () => {
  const p = speechPlan('Yaar, Jaipur mein Amber Fort zaroor dekho. Budget ₹4,000 tak ho sakta hai.', 'hinglish');
  assert.equal(p.locale, 'hi-IN');
  assert.match(p.text, /यार/); assert.match(p.text, /में/); assert.match(p.text, /ज़रूर देखो/);
  assert.match(p.text, /Jaipur/); assert.match(p.text, /Amber Fort/); assert.match(p.text, /Budget/);
  assert.match(p.text, /4,000 रुपये/);
  assert.equal(p.fallbackLocale, 'en-IN');
});

test('approved pronunciations: KAI, Project KAI, AI, API (Hindi/Hinglish) and KAI as Kai in English', () => {
  assert.match(speechPlan('Project KAI ka AI aur API', 'hinglish').text, /प्रोजेक्ट काई का ए आई और ए पी आई/);
  assert.match(speechPlan('KAI मदद करेगी', 'hi').text, /काई मदद करेगी/);
  assert.equal(speechPlan('KAI costs ₹199.', 'en').text, 'Kai costs 199 rupees.');
  assert.equal(hinglishToSpeech('the main point'), 'the मैं point');   // known limitation, recorded in the report
});

test('display text is never changed by speech planning', () => {
  const t = 'See **this** [1] https://example.com and `code`';
  speechPlan(t, 'hinglish');
  assert.equal(t, 'See **this** [1] https://example.com and `code`');
});

test('personality v1.0 and conversational policy are in the prompt; no sales steering; Hindi self-reference is consistent', () => {
  const p = systemPrompt('hello', [], { intent: { category: 'general' }, language: { code: 'hi', name: 'Hindi' } });
  assert.equal(PERSONALITY_VERSION, '1.0'); assert.equal(KAI_HINDI_SELF, 'feminine');
  assert.match(p, /answer it directly/i); assert.match(p, /at most one natural follow-up question/);
  assert.match(p, /do not steer the conversation toward Project KAI/i);
  assert.match(p, /sakti hoon|सकती हूँ/);
  assert.doesNotMatch(p, /voice: true|spoken conversation/);
});

test('voice flag: strict boolean, adds short spoken-reply rule', () => {
  assert.equal(validate({ message: 'hi', voice: 'yes' }).error, 'invalid_voice');
  assert.equal(validate({ message: 'hi', voice: true }).voice, true);
  assert.equal(validate({ message: 'hi' }).voice, false);
  const p = systemPrompt('hi', [], { intent: { category: 'general' }, voice: true });
  assert.match(p, /spoken conversation/); assert.match(p, /give it fully/); assert.match(p, /safety information/);
});

import { handlePublicChat, _resetForTests, MODEL_OPTIONS, MODELS, LIMITS } from '../lib/public-kai/gateway.js';
const chatReq = (body) => new Request('https://x.test/api/kai/chat/public', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.7' }, body: JSON.stringify(body) });
const primaryFails = () => { const calls = []; return { calls, env: { KAI_PUBLIC_AI_FREE_PLAN: 'confirmed', AI: { run: async (model) => { calls.push(model); if (model === MODELS[0]) throw new Error('timeout'); return { response: 'fallback text', usage: { neurons: 1 } }; } } } }; };

test('Hinglish/Hindi: a failed primary is not replaced by the weak fallback model', async () => {
  _resetForTests(); const h = primaryFails();
  const r = await (await handlePublicChat(chatReq({ message: 'Ek funny kahani sunao yaar', language: 'hinglish' }), h.env)).json();
  assert.equal(r.status, 'limited'); assert.equal(r.reason, 'primary_unavailable_fallback_withheld');
  assert.match(r.response, /dobara bhejiye/); assert.deepEqual(h.calls, [MODELS[0]]);
  _resetForTests(); const h2 = primaryFails();
  const r2 = await (await handlePublicChat(chatReq({ message: 'कहानी सुनाइए', language: 'hi' }), h2.env)).json();
  assert.match(r2.response, /दोबारा भेजिए/); assert.match(r2.response, /चाहती/);
});

test('English still falls back; fallback runs with anti-repetition settings; voice budget is smaller', async () => {
  _resetForTests(); const h = primaryFails();
  const r = await (await handlePublicChat(chatReq({ message: 'Tell me a short story about a robot', language: 'en' }), h.env)).json();
  assert.equal(r.status, 'success'); assert.equal(r.model, MODELS[1]);
  const o = MODEL_OPTIONS[MODELS[1]](900); assert.equal(o.repetition_penalty, 1.15); assert.equal(o.temperature, 0.4);
  assert.ok(LIMITS.max_output_tokens_voice < LIMITS.max_output_tokens);
});

// ---- Part 9.4 (2026-12-19): Founder: KAI doesn't understand natural Hinglish / code switching ----
import { detectMessageLanguage, resolveLanguage } from '../lib/public-kai/language.js';
test('natural Hinglish and code-switched sentences are recognised as Hinglish', () => {
  for (const m of ['Yaar, mujhe samajh nahi aa raha ki main ye business kaise start karoon.',
    'Mere paas budget bahut kam hai, but I want to create a scalable business.',
    'Achha, agar hum is process ko automate kar dein toh kya problem aa sakti hai?',
    'Mujhe iska practical solution batao, sirf theory nahi.',
    'What do you think, kya ye idea genuinely kaam kar sakta hai?',
    'Pehle meri baat samjho, uske baad solution suggest karo.',
    'Main ghar se ek chhota cloud kitchen soch raha hoon, North Indian thali.',
    'Okay, pehle 3 mahine mein main exactly kya karun?']) assert.equal(detectMessageLanguage(m), 'hinglish', m);
  for (const m of ['Hi, can you help me plan a trip to Goa?', 'The main issue is the database index.', 'So what exactly should I do this week?'])
    assert.equal(detectMessageLanguage(m), 'en', m);
});
test('conversation continuity: Hinglish stays Hinglish; clear English switches; voice Devanagari answered in Hinglish', () => {
  assert.equal(resolveLanguage({ message: 'ok and then?', previous: 'hinglish' }).code, 'hinglish');
  assert.equal(resolveLanguage({ message: 'Please explain the difference between TCP and UDP in detail for my exam.', previous: 'hinglish' }).code, 'en');
  assert.equal(resolveLanguage({ message: 'मुझे बिज़नेस शुरू करना है', previous: 'hinglish', voice: true }).code, 'hinglish');
  assert.equal(resolveLanguage({ message: 'मुझे बिज़नेस शुरू करना है', previous: 'hinglish' }).code, 'hi');
  assert.equal(resolveLanguage({ message: 'ok now one line summary in English', previous: 'hinglish' }).code, 'en');
});

test('retry message names the real cause: timeout, daily allocation, other', async () => {
  const mk = (msg) => ({ KAI_PUBLIC_AI_FREE_PLAN: 'confirmed', AI: { run: async () => { const e = new Error(msg); if (msg === 'timeout') e.name = 'TimeoutError'; throw e; } } });
  _resetForTests();
  let r = await (await handlePublicChat(chatReq({ message: 'Ek idea batao yaar', language: 'hinglish' }), mk('AiError: you have used up your daily free allocation of 10,000 neurons'))).json();
  assert.equal(r.failure, 'quota_exhaustion'); assert.match(r.response, /free limit/); assert.match(r.response, /5:30/);
  _resetForTests();
  r = await (await handlePublicChat(chatReq({ message: 'Ek idea batao yaar', language: 'hinglish' }), mk('timeout'))).json();
  assert.equal(r.failure, 'provider_timeout'); assert.match(r.response, /time lag gaya/);
  _resetForTests();
  r = await (await handlePublicChat(chatReq({ message: 'कोई विचार बताइए', language: 'hi' }), mk('boom'))).json();
  assert.equal(r.failure, 'provider_error'); assert.match(r.response, /कुछ मिनट बाद/);
});

// ---- Part 9.5 (2026-12-19): account-wide AI usage governance ----
import { budgetPartition, spendGuard } from '../lib/public-kai/gateway.js';
const kvStore = (init = {}) => { const m = new Map(Object.entries(init)); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const day = () => `neurons:${new Date().toISOString().slice(0, 10)}`;

test('budget partitions: projectkai.dev is production (8000); previews and local are the 1000 test budget', async () => {
  assert.equal(budgetPartition('projectkai.dev'), 'production'); assert.equal(budgetPartition('www.projectkai.dev'), 'production');
  assert.equal(budgetPartition('4281f974.kai-os-website.pages.dev'), 'preview'); assert.equal(budgetPartition('local.test'), 'preview');
  assert.equal(LIMITS.budget_production + LIMITS.budget_preview + LIMITS.emergency_reserve, 10000);
  const store = kvStore({ [`${day()}:preview`]: '1000' });
  assert.equal((await spendGuard({ KAI_PUBLIC_AI_FREE_PLAN: 'confirmed', KAI_PUBLIC_USAGE: store }, 'preview')).reason, 'daily_usage_limit_reached');
  assert.equal((await spendGuard({ KAI_PUBLIC_AI_FREE_PLAN: 'confirmed', KAI_PUBLIC_USAGE: store }, 'production')).ok, true);
});

test('quota exhaustion: no fallback attempt, latch blocks later calls, accurate message in the visitor language', async () => {
  _resetForTests();
  const calls = [];
  const env = { KAI_PUBLIC_AI_FREE_PLAN: 'confirmed', AI: { run: async (m) => { calls.push(m); throw new Error('AiError: you have used up your daily free allocation of 10,000 neurons'); } } };
  let r = await (await handlePublicChat(chatReq({ message: 'Tell me a joke', language: 'en' }), env)).json();
  assert.equal(r.reason, 'daily_quota_exhausted'); assert.equal(calls.length, 1); assert.match(r.response, /free usage limit/);
  r = await (await handlePublicChat(chatReq({ message: 'Ek joke sunao', language: 'hinglish' }), env)).json();
  assert.equal(r.reason, 'daily_quota_exhausted'); assert.equal(calls.length, 1); assert.match(r.response, /free limit/);
});

test('reservation: unknown consumption stays charged; success settles to the reported amount; over-budget call refused', async () => {
  _resetForTests();
  const store = kvStore();
  const fail = { KAI_PUBLIC_AI_FREE_PLAN: 'confirmed', KAI_PUBLIC_USAGE: store, AI: { run: async () => { throw new Error('boom'); } } };
  await handlePublicChat(chatReq({ message: 'Tell me about the sea', language: 'en' }), fail);
  assert.equal(Number(store.m.get(`${day()}:preview`)), 2 * LIMITS.reserve_per_call);   // primary + fallback, both unknown
  _resetForTests();
  const ok = { KAI_PUBLIC_AI_FREE_PLAN: 'confirmed', KAI_PUBLIC_USAGE: kvStore(), AI: { run: async () => ({ response: 'fine', usage: { neurons: 4.2 } }) } };
  await handlePublicChat(chatReq({ message: 'Tell me about the sea', language: 'en' }), ok);
  assert.equal(Number(ok.KAI_PUBLIC_USAGE.m.get(`${day()}:preview`)), 5);
  _resetForTests();
  const near = { KAI_PUBLIC_AI_FREE_PLAN: 'confirmed', KAI_PUBLIC_USAGE: kvStore({ [`${day()}:preview`]: String(LIMITS.budget_preview - 10) }), AI: { run: async () => { throw new Error('must not run'); } } };
  const r = await (await handlePublicChat(chatReq({ message: 'Tell me about the sea', language: 'en' }), near)).json();
  assert.equal(r.reason, 'daily_usage_limit_reached');
});
