import { HINGLISH_WORDS } from "./speech.js";
// Language preference for public KAI (Part 9, 2026-12-19). Order, highest first:
//   1. an explicit instruction in the current message ("reply in Hindi", "हिंदी में", "english mein bolo"),
//   2. the visitor's explicit choice in the page's language selector,
//   3. the language of the current message,
//   4. the session's previous language,
//   5. the browser language.
// Country or IP is never used to choose a language. Nothing here is stored server-side.
export const SUPPORTED = { en: "English", hi: "Hindi", hinglish: "Hinglish", es: "Spanish", fr: "French", de: "German",
  ar: "Arabic", bn: "Bengali", ta: "Tamil", te: "Telugu", ur: "Urdu", ru: "Russian", zh: "Chinese", ja: "Japanese", ko: "Korean",
  pt: "Portuguese" };
const NAME_TO_CODE = Object.fromEntries(Object.entries(SUPPORTED).map(([c, n]) => [n.toLowerCase(), c]));
Object.assign(NAME_TO_CODE, { "हिंदी": "hi", "हिन्दी": "hi", "angrezi": "en", "अंग्रेज़ी": "en", "अंग्रेजी": "en" });

const EXPLICIT = [
  /\b(?:reply|answer|respond|speak|talk|write|say it|explain|continue|switch)\b[^.?!\n]{0,24}?\b(?:in|to)\s+([a-z]+)\b/i,
  /\b(?:in)\s+([a-z]+)\s+(?:please|pls)\b/i,
  /\b([a-z]+)\s+(?:me|mein|mai|main)\s+(?:bolo|batao|likho|samjhao|jawab|baat)/i,
  /(हिंदी|हिन्दी|अंग्रेज़ी|अंग्रेजी)\s+में/,
];
const HINGLISH = /\b(hai|hain|kya|nahi|nahin|mujhe|kaise|kaisa|aap|tum|kar|karo|bhai|acha|accha|theek|thik|kyun|kyon|batao|bata|mera|meri|yaar|bolo|samjhao|kuch|abhi|hoga|chahiye|matlab|aur|kitna|kitni|kitne|lagega|lagegi|kab|kahan|kaun|wala|wali|haan|bahut|thoda|sab|apna|karna|karein|dijiye|bataiye)\b/gi;
// Unicode-aware word edges: JavaScript's \b treats accented letters (é, ã, ü) as non-word characters.
const W = (alts) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${alts})(?![\\p{L}\\p{M}])`, "giu");
const LATIN_MARKERS = {
  es: W("qué|cómo|cuál|cuáles|cuándo|hola|gracias|por favor|dónde|porque|está|usted|puedes|explicarme|responde|dime|diferencia|explica"),
  fr: W("bonjour|merci|comment|pourquoi|je suis|vous|c'est|s'il vous plaît"),
  de: W("hallo|danke|warum|ich bin|nicht|bitte|wie geht"),
  pt: W("olá|obrigad[oa]|você|por que|não|está"),
};
const SCRIPTS = [["hi", /[\u0900-\u097F]/], ["bn", /[\u0980-\u09FF]/], ["ta", /[\u0B80-\u0BFF]/], ["te", /[\u0C00-\u0C7F]/],
  ["ur", /[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06D2\u06D3]/],   // Urdu-only letters (ٹ ڈ ڑ ں ھ ہ ے ۓ)
  ["ar", /[\u0600-\u06FF]/], ["ru", /[\u0400-\u04FF]/], ["ko", /[\uAC00-\uD7AF]/], ["ja", /[\u3040-\u30FF]/], ["zh", /[\u4E00-\u9FFF]/]];

export function normalizeCode(v) {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  if (SUPPORTED[s]) return s;
  const prefix = s.split(/[-_]/)[0];
  return SUPPORTED[prefix] ? prefix : null;
}

export function explicitInstruction(message) {
  for (const re of EXPLICIT) {
    const m = re.exec(message || "");
    if (m) {
      const code = NAME_TO_CODE[m[1].toLowerCase()] || NAME_TO_CODE[m[1]];
      if (code) return code;
    }
  }
  return null;
}

export function detectMessageLanguage(message) {
  const text = String(message || "");
  // 2026-12-19 (Part 9.2): choose the script with the most letters. The danda (U+0964/65) is shared by Bengali and
  // other Indic scripts, so it is ignored when counting Devanagari (Bengali text was labelled Hindi before).
  const counts = SCRIPTS.map(([code, re]) => [code, (text.replace(/[\u0964\u0965]/g, "").match(new RegExp(re.source, "g")) || []).length]);
  const urdu = counts.find(([c]) => c === "ur")[1];
  const best = counts.filter(([c]) => c !== "ur").sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] > 0) return best[0] === "ar" && urdu > 0 ? "ur" : best[0];

  const words = text.split(/\s+/).filter(Boolean);
  if ((text.match(HINGLISH) || []).length >= 2) return "hinglish";
  // 2026-12-19 (Part 9.4): natural Hinglish ("Main ghar se ek chhota cloud kitchen soch raha hoon") was labelled English.
  // Count Roman Hindi words from the shared lexicon; words that are also English are not counted.
  const hits = hindiWordCount(text);
  if (hits >= 2 || (hits === 1 && words.length <= 6)) return "hinglish";
  for (const [code, re] of Object.entries(LATIN_MARKERS)) if ((text.match(re) || []).length >= 1 && words.length <= 40) return code;
  return words.length >= 3 && /[a-z]/i.test(text) ? "en" : null;
}

const NOT_HINDI_FOR_DETECTION = new Set(["hi", "main", "ho", "na", "par", "bas", "log", "mat", "ab", "le", "de", "lo", "tab", "jab", "din",
  "hum", "teen", "char", "das", "kam", "pata", "the", "do", "door", "dil", "mann", "sau", "ji", "kal", "han"]);
export function hindiWordCount(text) {
  return (String(text).toLowerCase().match(/[a-z]+/g) || []).filter((w) => typeof HINGLISH_WORDS[w] === "string" && !NOT_HINDI_FOR_DETECTION.has(w)).length;
}

// Returns { code, name, source }. previous: the language of the visitor's previous turn in this tab (from history).
export function resolveLanguage({ message, selected, session, browser, previous, voice } = {}) {
  const pick = (code, source) => ({ code, name: SUPPORTED[code], source });
  const ex = explicitInstruction(message);
  if (ex) return pick(ex, "explicit_instruction");
  const sel = normalizeCode(selected);
  if (sel) return pick(sel, "visitor_selection");
  const det = detectMessageLanguage(message);
  const ongoing = normalizeCode(previous) || normalizeCode(session);
  // A Hinglish conversation stays Hinglish unless the message is clearly English (no Roman Hindi word at all and long
  // enough to judge), and speech recognised in Devanagari in a Hinglish conversation is answered in Hinglish.
  if (ongoing === "hinglish" && det === "en" && (hindiWordCount(message) > 0 || String(message).trim().split(/\s+/).length < 6)) return pick("hinglish", "conversation_continuity");
  if (ongoing === "hinglish" && det === "hi" && voice) return pick("hinglish", "conversation_continuity");
  if (det) return pick(det, "message_language");
  const ses = normalizeCode(session);
  if (ses) return pick(ses, "session_preference");
  const br = normalizeCode(browser);
  if (br) return pick(br, "browser_language");
  return pick("en", "default");
}
