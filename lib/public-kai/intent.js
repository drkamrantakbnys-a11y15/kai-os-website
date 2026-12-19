// Deterministic intent router for public KAI (Part 9, 2026-12-19). No model call: rules first, general by default.
const R = {
  market_unlicensed: /\b(nifty|sensex|bank ?nifty|nasdaq|dow jones|s&p ?500|ftse|nikkei|stock price|share price|shares? of|bitcoin|btc|ethereum|eth\b|crypto|gold price|silver price|crude|brent|commodit\w*)\b|शेयर|सेंसेक्स|निफ्टी|सोने का भाव/i,
  fx: /\b(exchange rate|forex|fx rate|usd|inr|eur|gbp|jpy|aed|dollars?|rupees?|euros?|pounds?|sterling|yen|dirhams?|currency)\b|डॉलर|रुपय|यूरो/i,
  news: /\b(news|latest|headlines?|breaking|today'?s|this week|current events|what happened|update on|khabar|samachar)\b|ख़बर|खबर|समाचार/i,
  tech_news: /\b(tech|technology|ai|startup|software|gadget|programming|developer|python|javascript|rust|open source|llm|openai|google|apple|microsoft|nvidia)\b/i,
  coding: /```|\b(code|coding|function|bug|debug|error|exception|stack ?trace|python|javascript|typescript|java|sql|regex|api|compile|algorithm|react|css|html)\b/i,
  project_kai: /\bproject kai\b|\bkai\b.*\b(you|your|what|who)\b|\b(who|what) are you\b|\bkamran\b|\bfounder\b|maintenance desk|pk-018|projectkai/i,
  business: /\b(hire|hiring you|pricing|quote|proposal|your services|work with you|collaborat\w*|business enquiry|contact you|consulting)\b/i,
  creative: /\b(story|poem|poetry|song|lyrics|joke|shayari|kahani|kavita|haiku|script for)\b|कहानी|कविता|शायरी/i,
  research: /\b(who (is|was)|what (is|was|are) (the |a )?|tell me about|history of|population of|capital of|define|meaning of|biography)\b/i,
  analytical: /\b(compare|comparison|analy[sz]e|calculate|estimate|pros and cons|trade-?offs?|plan|strategy|why (does|do|is))\b/i,
};
const CCY = { usd: "USD", dollar: "USD", dollars: "USD", euros: "EUR", pounds: "GBP", sterling: "GBP", dirhams: "AED", "डॉलर": "USD", inr: "INR", rupee: "INR", rupees: "INR", "रुपय": "INR", eur: "EUR", euro: "EUR",
  "यूरो": "EUR", gbp: "GBP", pound: "GBP", jpy: "JPY", yen: "JPY", aed: "AED", dirham: "AED" };

function namedCurrencies(message) {
  const found = [];
  const re = /\b(usd|inr|eur|gbp|jpy|aed|dollars?|rupees?|euros?|pounds?|sterling|yen|dirhams?)\b|(डॉलर|रुपय|यूरो)/gi;
  let m;
  while ((m = re.exec(message)) && found.length < 2) {
    const c = CCY[(m[1] || m[2]).toLowerCase()];
    if (c && !found.includes(c)) found.push(c);
  }
  return found;
}

export function currencyPair(message) {
  const found = namedCurrencies(message);
  if (found.length === 2) return { base: found[0], quote: found[1] };
  if (found.length === 1) return found[0] === "INR" ? { base: "USD", quote: "INR" } : { base: found[0], quote: found[0] === "USD" ? "INR" : "USD" };
  return null;
}

// Keeps topic words only, for a news or encyclopedia query (letters, digits and spaces; at most 6 words).
export function topicQuery(message) {
  const stop = new Set("was were is are am be been being does do did has have had can could will would should may might me my your our more second first third last one item story article link it that this those these them wo woh ye yeh iske uske aur also tell explain the a an of on in for to and or is are was what whats what's latest news today todays today's headlines headline breaking this week current events update updates about tell me please give show any happened happening kya hai ki ka ke aaj who when where why how".split(" "));
  const words = String(message).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 1 && !stop.has(w));
  return words.slice(0, 6).join(" ");
}

// 2026-12-19 (Part 9.1): explanations about markets go to the model; only a request for a current figure is a live market
// intent. News needs an explicit news signal; "latest" about software is coding/research, not news.
const PRICE_ASK = /\b(price|prices|rate|rates|level|value|quote|trading at|how much|kitna|kitne|kitni|close[ds]?|closing|opened|opening|right now|currently|live|abhi|aaj|today'?s?|now)\b|भाव|कितना|कितने|आज/i;
const EXPLAIN = /\b(what is|what are|what's a|how (is|are|do|does)|explain|meaning|define|calculated|kya hota|kya hai matlab|kaise kaam|why does|difference between|history of)\b|क्या होता|कैसे काम|मतलब/i;
const NEWS_STRONG = /\b(news|headlines?|breaking|current events|what happened|khabar|samachar|update on|latest on|latest about|latest from|developments? (in|on))\b|ख़बर|खबर|समाचार/i;
const SOFTWARE = /\b(version|release|library|framework|package|npm|pip|sdk|api|update (my|the) (app|code)|python|react|node|java|android|ios|windows|linux)\b/i;
const FOLLOWUP = /^\s*(and|aur|also|what about|how about|tell me more|more (on|about)|explain (it|that|this)|why|kyun|kyon|uske|iske|uska|iska|that one|this one|the (first|second|third|fourth|last|1st|2nd|3rd) (one|item|story|article|link)|which one|(is|was) (it|that) (true|real|confirmed))\b/i;
const PRONOUN = /\b(it|that|this|those|these|they|them|wo|woh|ye|yeh|iske|uske|unke|inke|vo)\b|इसके|उसके|वो|ये/i;

function own(message) {
  const m = String(message || "");
  const NOW = /\b(right now|now|today|currently|current|live|abhi|aaj|at the moment|trading at|level|at what)\b|आज|अभी/i;
  if (R.market_unlicensed.test(m) && (NOW.test(m) || (PRICE_ASK.test(m) && !EXPLAIN.test(m)))) return { category: "market", subtype: "unlicensed", live: true };
  // 2026-12-19 (Part 9.2): "What is 1 euro in pounds?" is a conversion, not an explanation: two named currencies with an
  // amount or "in/to" count as a rate request even when the sentence starts with "what is".
  const pair = R.fx.test(m) ? currencyPair(m) : null;
  const conversion = pair && namedCurrencies(m).length === 2 && /\d|\b(in|to|into|vs|against)\b/i.test(m) && !/difference between|how (is|are) .* calculated/i.test(m);
  if (pair && (conversion || (/\b(rate|price|value|convert|kitna|kitne|how much|today|now|current|vs|to|in)\b|भाव|रेट|कितना/i.test(m) && !EXPLAIN.test(m)))) {
    return { category: "market", subtype: "fx", live: true, pair };
  }
  if (NEWS_STRONG.test(m) && !(SOFTWARE.test(m) && !/\bnews\b|khabar|ख़बर|खबर|समाचार/i.test(m))) {
    return { category: "news", subtype: R.tech_news.test(m) ? "technology" : "general", live: true, query: topicQuery(m) };
  }
  if (R.coding.test(m)) return { category: "coding", live: false };
  if (R.business.test(m)) return { category: "business_enquiry", live: false };
  if (R.project_kai.test(m)) return { category: "project_kai", live: false };
  if (R.creative.test(m)) return { category: "creative", live: false };
  if (R.research.test(m)) return { category: "research", live: false, query: topicQuery(m) };
  if (R.analytical.test(m)) return { category: "analytical", live: false };
  if (R.market_unlicensed.test(m) || /\b(stocks?|invest\w*|mutual funds?|sip|portfolio|equit(y|ies)|(buy|sell|buying|selling) (shares?|stocks?))\b|शेयर|निवेश/i.test(m)) return { category: "finance_education", live: false };
  return { category: "general", live: false };
}

// history: [{role, content}] from the visitor's own tab. A short follow-up with no intent of its own inherits the
// previous user turn's live or research intent, so "tell me more about the second one" re-uses the same sources.
export function classifyIntent(message, history = []) {
  const mine = own(message);
  const words = String(message || "").trim().split(/\s+/).filter(Boolean).length;
  const looksFollowup = FOLLOWUP.test(message || "") || (words <= 7 && PRONOUN.test(message || ""));
  // "and in euro?" after a USD/INR quote means EUR/INR: a one-currency follow-up keeps the previous quote currency.
  if (mine.subtype === "fx" && looksFollowup) {
    const named = namedCurrencies(message);
    const prevU = [...(history || [])].reverse().find((h) => h && h.role === "user" && typeof h.content === "string");
    const prev = prevU ? own(prevU.content) : null;
    if (named.length === 1 && prev && prev.subtype === "fx" && named[0] !== prev.pair.quote) {
      return { ...mine, pair: { base: named[0], quote: prev.pair.quote }, followup: true };
    }
  }
  if (!looksFollowup || !["general", "analytical"].includes(mine.category)) return mine;
  const prevUser = [...(history || [])].reverse().find((h) => h && h.role === "user" && typeof h.content === "string");
  if (!prevUser) return mine;
  const prev = own(prevUser.content);
  if (!["news", "market", "research"].includes(prev.category)) return mine;
  const extra = topicQuery(message);
  const query = prev.query ? [prev.query, extra].filter(Boolean).join(" ").split(/\s+/).slice(0, 6).join(" ") : prev.query;
  return { ...prev, ...(prev.query !== undefined ? { query } : {}), followup: true };
}
