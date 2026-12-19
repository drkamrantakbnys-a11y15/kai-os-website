// Natural spoken text for browser speech synthesis (Part 9, 2026-12-19). The displayed answer is never changed:
// code blocks, Markdown, citation markers and URLs are replaced or removed only in what is spoken.
export function toSpeech(text, maxChars = 1500) {
  let s = String(text || "");
  s = s.replace(/```[\s\S]*?```/g, " (code shown on screen) ");
  s = s.replace(/`([^`]+)`/g, "$1");
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  s = s.replace(/\[([^\]]+)\]\((?:https?:)?[^)]*\)/g, "$1");
  s = s.replace(/https?:\/\/\S+/g, " (link on screen) ");
  s = s.replace(/\s*\[\d+(?:\s*,\s*\d+)*\]/g, "");
  s = s.replace(/^\s{0,3}#{1,6}\s*/gm, "").replace(/^\s*[-*•]\s+/gm, "").replace(/^\s*\d+\.\s+/gm, "");
  s = s.replace(/(\*\*|__|\*|_|~~)(.+?)\1/g, "$2").replace(/\|/g, ", ");
  s = s.replace(/\s+/g, " ").trim();
  if (s.length > maxChars) s = s.slice(0, s.lastIndexOf(" ", maxChars) > 0 ? s.lastIndexOf(" ", maxChars) : maxChars) + "…";
  return s;
}

// ---- Part 9.3 (2026-12-19): speech text separate from display text ----
// Founder physical test: Hinglish was read by an English (en-IN) voice, so Roman-script Hindi words were spelled out or
// pronounced as English. Hinglish is now converted for speech only: known Hindi words go to Devanagari and the reply is
// spoken by a Hindi voice, while English words (technical and commercial terms) stay as they are. The screen keeps the
// visitor's Roman script. Unknown words stay Latin; this is a basic browser fallback, not the premium KAI voice.
export const HINGLISH_WORDS = {
  hai: "है", hain: "हैं", tha: "था", thi: "थी", the: null, ho: "हो", hoga: "होगा", hogi: "होगी", hoge: "होंगे", hota: "होता", hoti: "होती", hote: "होते",
  hona: "होना", hua: "हुआ", hui: "हुई", hue: "हुए", main: "मैं", mai: "मैं", mujhe: "मुझे", mera: "मेरा", meri: "मेरी", mere: "मेरे", hum: "हम", humein: "हमें",
  hamara: "हमारा", hamari: "हमारी", aap: "आप", aapka: "आपका", aapki: "आपकी", aapke: "आपके", aapko: "आपको", tum: "तुम", tumhara: "तुम्हारा", tumhe: "तुम्हें",
  tumhein: "तुम्हें", tu: "तू", woh: "वो", wo: "वो", vo: "वो", ye: "ये", yeh: "ये", isko: "इसको", usko: "उसको", iske: "इसके", uske: "उसके", iski: "इसकी",
  uski: "उसकी", iska: "इसका", uska: "उसका", inhe: "इन्हें", unhe: "उन्हें", unka: "उनका", unki: "उनकी", unke: "उनके", kya: "क्या", kyun: "क्यों", kyon: "क्यों",
  kaise: "कैसे", kaisa: "कैसा", kaisi: "कैसी", kab: "कब", kahan: "कहाँ", kaun: "कौन", kitna: "कितना", kitni: "कितनी", kitne: "कितने", konsa: "कौनसा",
  kaunsa: "कौनसा", jab: "जब", tab: "तब", jo: "जो", jaise: "जैसे", jaisa: "जैसा", agar: "अगर", lekin: "लेकिन", par: "पर", magar: "मगर", aur: "और", ya: "या",
  bhi: "भी", hi: "ही", nahi: "नहीं", nahin: "नहीं", na: "ना", mat: "मत", haan: "हाँ", han: "हाँ", ji: "जी", accha: "अच्छा", acha: "अच्छा", achha: "अच्छा",
  achhi: "अच्छी", acchi: "अच्छी", ache: "अच्छे", acche: "अच्छे", theek: "ठीक", thik: "ठीक", bahut: "बहुत", bohot: "बहुत", thoda: "थोड़ा", thodi: "थोड़ी",
  thode: "थोड़े", zyada: "ज़्यादा", jyada: "ज़्यादा", kam: "कम", sab: "सब", sabhi: "सभी", kuch: "कुछ", koi: "कोई", kisi: "किसी", sirf: "सिर्फ़", bas: "बस",
  abhi: "अभी", ab: "अब", phir: "फिर", fir: "फिर", pehle: "पहले", baad: "बाद", aaj: "आज", kal: "कल", roz: "रोज़", hamesha: "हमेशा", kabhi: "कभी", jaldi: "जल्दी",
  mein: "में", se: "से", ko: "को", ka: "का", ki: "की", ke: "के", tak: "तक", liye: "लिए", wala: "वाला", wali: "वाली", wale: "वाले", saath: "साथ", sath: "साथ",
  bina: "बिना", andar: "अंदर", bahar: "बाहर", upar: "ऊपर", neeche: "नीचे", paas: "पास", door: null, yahan: "यहाँ", wahan: "वहाँ", isliye: "इसलिए",
  kyunki: "क्योंकि", kyuki: "क्योंकि", matlab: "मतलब", yaani: "यानी", karo: "करो", karein: "करें", karen: "करें", kare: "करे", karna: "करना", karni: "करनी",
  karne: "करने", karta: "करता", karti: "करती", karte: "करते", kar: "कर", kiya: "किया", kiye: "किए", ki: "की", karunga: "करूँगा", karungi: "करूँगी",
  karenge: "करेंगे", sakta: "सकता", sakti: "सकती", sakte: "सकते", sake: "सके", raha: "रहा", rahi: "रही", rahe: "रहे", rehna: "रहना", lagega: "लगेगा",
  lagegi: "लगेगी", lagta: "लगता", lagti: "लगती", lage: "लगे", laga: "लगा", chahiye: "चाहिए", chahte: "चाहते", chahti: "चाहती", chahta: "चाहता",
  jana: "जाना", jaana: "जाना", jao: "जाओ", jaye: "जाए", jaayega: "जाएगा", jayega: "जाएगा", jaati: "जाती", jata: "जाता", jaata: "जाता", gaya: "गया",
  gayi: "गई", gaye: "गए", aana: "आना", aao: "आओ", aaya: "आया", aayi: "आई", aate: "आते", aata: "आता", dekho: "देखो", dekhein: "देखें", dekhna: "देखना",
  dekh: "देख", batao: "बताओ", bataiye: "बताइए", bata: "बता", bataun: "बताऊँ", bolo: "बोलो", bolna: "बोलना", samjho: "समझो", samjhao: "समझाओ",
  samajh: "समझ", samjha: "समझा", socho: "सोचो", soch: "सोच", suno: "सुनो", likho: "लिखो", padho: "पढ़ो", lo: "लो", lena: "लेना", le: "ले", liya: "लिया",
  do: null, dena: "देना", de: "दे", diya: "दिया", dijiye: "दीजिए", milega: "मिलेगा", milegi: "मिलेगी", mil: "मिल", mila: "मिला", mili: "मिली",
  shuru: "शुरू", khatam: "ख़त्म", zaroor: "ज़रूर", zaruri: "ज़रूरी", zaroori: "ज़रूरी", mushkil: "मुश्किल", aasan: "आसान", asaan: "आसान", sahi: "सही",
  galat: "ग़लत", naya: "नया", nayi: "नई", naye: "नए", purana: "पुराना", bada: "बड़ा", badi: "बड़ी", bade: "बड़े", chhota: "छोटा", chhoti: "छोटी",
  chhote: "छोटे", pura: "पूरा", poora: "पूरा", puri: "पूरी", ek: "एक", teen: "तीन", char: "चार", paanch: "पाँच", das: "दस", sau: "सौ",
  hazaar: "हज़ार", hazar: "हज़ार", lakh: "लाख", crore: "करोड़", karod: "करोड़", rupaye: "रुपये", rupay: "रुपये", paisa: "पैसा", paise: "पैसे",
  kaam: "काम", baat: "बात", baatein: "बातें", cheez: "चीज़", cheezein: "चीज़ें", tarah: "तरह", tarika: "तरीका", tareeka: "तरीका", waqt: "वक़्त",
  samay: "समय", din: "दिन", raat: "रात", saal: "साल", mahina: "महीना", hafte: "हफ़्ते", ghar: "घर", log: "लोग", logon: "लोगों", dost: "दोस्त",
  yaar: "यार", bhai: "भाई", didi: "दीदी", dil: "दिल", mann: "मन", khush: "ख़ुश", dukh: "दुख", pareshan: "परेशान", pareshani: "परेशानी", madad: "मदद",
  sawaal: "सवाल", sawal: "सवाल", jawab: "जवाब", jawaab: "जवाब", faayda: "फ़ायदा", fayda: "फ़ायदा", nuksan: "नुकसान", nuksaan: "नुकसान",
  shayad: "शायद", bilkul: "बिल्कुल", sach: "सच", sachmuch: "सचमुच", wakai: "वाकई", dhanyavaad: "धन्यवाद", shukriya: "शुक्रिया", namaste: "नमस्ते",
  khana: "खाना", paani: "पानी", ghoomna: "घूमना", dekhiye: "देखिए", sochiye: "सोचिए", kijiye: "कीजिए", rakho: "रखो", rakhna: "रखना", rakhein: "रखें",
  chalo: "चलो", chal: "चल", chalega: "चलेगा", chalta: "चलता", banao: "बनाओ", banana: "बनाना", banega: "बनेगा", banta: "बनता", pata: "पता",
};
const HINDI_SPEECH_TERMS = [   // longest first; from config/kai_narration_pronunciation.json (APPROVED, hinglish_narration)
  [/\bProject KAI\b/g, "प्रोजेक्ट काई"], [/\bKAI\b/g, "काई"], [/\bAPI\b/g, "ए पी आई"], [/\bAI\b/g, "ए आई"], [/\bSEO\b/g, "एस ई ओ"],
  [/₹\s?([\d,]+(?:\.\d+)?)/g, "$1 रुपये"], [/\bRs\.?\s?([\d,]+)/gi, "$1 रुपये"], [/\b(\d+)\s?%/g, "$1 प्रतिशत"],
];
const ENGLISH_SPEECH_TERMS = [
  [/\bProject KAI\b/g, "Project Kai"], [/\bKAI\b/g, "Kai"], [/₹\s?([\d,]+(?:\.\d+)?)/g, "$1 rupees"], [/\bRs\.?\s?([\d,]+)/gi, "$1 rupees"],
];

export function hinglishToSpeech(text) {
  return String(text).replace(/[A-Za-z]+/g, (w) => {
    const d = HINGLISH_WORDS[w.toLowerCase()];
    return typeof d === "string" ? d : w;
  });
}

// Returns what to speak and in which locale. lang is the reply language code from the server.
export function speechPlan(text, lang = "en") {
  const base = toSpeech(text);
  if (lang === "hinglish") {
    let s = base; for (const [re, r] of HINDI_SPEECH_TERMS) s = s.replace(re, r);
    return { text: hinglishToSpeech(s), locale: "hi-IN", fallbackLocale: "en-IN", fallbackText: ENGLISH_SPEECH_TERMS.reduce((a, [re, r]) => a.replace(re, r), base) };
  }
  if (lang === "hi" || lang === "ur") {
    let s = base; for (const [re, r] of HINDI_SPEECH_TERMS) s = s.replace(re, r);
    return { text: s, locale: lang === "ur" ? "ur-PK" : "hi-IN" };
  }
  let s = base; for (const [re, r] of ENGLISH_SPEECH_TERMS) s = s.replace(re, r);
  return { text: s, locale: null };
}
