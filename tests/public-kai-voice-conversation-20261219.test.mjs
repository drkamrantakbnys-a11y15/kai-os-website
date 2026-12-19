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
