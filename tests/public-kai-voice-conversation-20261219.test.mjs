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
  assert.match(p, /spoken conversation/); assert.match(p, /2 to 4 short/);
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
