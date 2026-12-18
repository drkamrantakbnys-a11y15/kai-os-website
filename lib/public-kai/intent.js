// Deterministic intent router for public KAI (Part 9, 2026-12-19). No model call: rules first, general by default.
const R = {
  market_unlicensed: /\b(nifty|sensex|bank ?nifty|nasdaq|dow jones|s&p ?500|ftse|nikkei|stock price|share price|shares? of|bitcoin|btc|ethereum|eth\b|crypto|gold price|silver price|crude|brent|commodit\w*)\b|शेयर|सेंसेक्स|निफ्टी|सोने का भाव/i,
  fx: /\b(exchange rate|forex|fx rate|usd|inr|eur|gbp|jpy|aed|dollar|rupee|euro|pound|yen|dirham|currency)\b|डॉलर|रुपय|यूरो/i,
  news: /\b(news|latest|headlines?|breaking|today'?s|this week|current events|what happened|update on|khabar|samachar)\b|ख़बर|खबर|समाचार/i,
  tech_news: /\b(tech|technology|ai|startup|software|gadget|programming|developer)\b/i,
  coding: /```|\b(code|coding|function|bug|debug|error|exception|stack ?trace|python|javascript|typescript|java|sql|regex|api|compile|algorithm|react|css|html)\b/i,
  project_kai: /\bproject kai\b|\bkai\b.*\b(you|your|what|who)\b|\b(who|what) are you\b|\bkamran\b|\bfounder\b|maintenance desk|pk-018|projectkai/i,
  business: /\b(hire|hiring you|pricing|quote|proposal|your services|work with you|collaborat\w*|business enquiry|contact you|consulting)\b/i,
  creative: /\b(story|poem|poetry|song|lyrics|joke|shayari|kahani|kavita|haiku|script for)\b|कहानी|कविता|शायरी/i,
  research: /\b(who (is|was)|what (is|was|are) (the |a )?|tell me about|history of|population of|capital of|define|meaning of|biography)\b/i,
  analytical: /\b(compare|comparison|analy[sz]e|calculate|estimate|pros and cons|trade-?offs?|plan|strategy|why (does|do|is))\b/i,
};
const CCY = { usd: "USD", dollar: "USD", "डॉलर": "USD", inr: "INR", rupee: "INR", rupees: "INR", "रुपय": "INR", eur: "EUR", euro: "EUR",
  "यूरो": "EUR", gbp: "GBP", pound: "GBP", jpy: "JPY", yen: "JPY", aed: "AED", dirham: "AED" };

export function currencyPair(message) {
  const found = [];
  const re = /\b(usd|inr|eur|gbp|jpy|aed|dollar|rupees?|euro|pound|yen|dirham)\b|(डॉलर|रुपय|यूरो)/gi;
  let m;
  while ((m = re.exec(message)) && found.length < 2) {
    const c = CCY[(m[1] || m[2]).toLowerCase()];
    if (c && !found.includes(c)) found.push(c);
  }
  if (found.length === 2) return { base: found[0], quote: found[1] };
  if (found.length === 1) return found[0] === "INR" ? { base: "USD", quote: "INR" } : { base: found[0], quote: found[0] === "USD" ? "INR" : "USD" };
  return null;
}

// Keeps topic words only, for a news or encyclopedia query (letters, digits and spaces; at most 6 words).
export function topicQuery(message) {
  const stop = new Set("the a an of on in for to and or is are was what whats what's latest news today todays today's headlines headline breaking this week current events update updates about tell me please give show any happened happening kya hai ki ka ke aaj who when where why how".split(" "));
  const words = String(message).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 1 && !stop.has(w));
  return words.slice(0, 6).join(" ");
}

export function classifyIntent(message) {
  const m = String(message || "");
  if (R.market_unlicensed.test(m)) return { category: "market", subtype: "unlicensed", live: true };
  if (R.fx.test(m) && /\b(rate|price|value|convert|kitna|how much|today|now|current|vs|to)\b|भाव|रेट/i.test(m)) {
    return { category: "market", subtype: "fx", live: true, pair: currencyPair(m) };
  }
  if (R.news.test(m)) return { category: "news", subtype: R.tech_news.test(m) ? "technology" : "general", live: true, query: topicQuery(m) };
  if (R.coding.test(m)) return { category: "coding", live: false };
  if (R.business.test(m)) return { category: "business_enquiry", live: false };
  if (R.project_kai.test(m)) return { category: "project_kai", live: false };
  if (R.creative.test(m)) return { category: "creative", live: false };
  if (R.research.test(m)) return { category: "research", live: false, query: topicQuery(m) };
  if (R.analytical.test(m)) return { category: "analytical", live: false };
  return { category: "general", live: false };
}
