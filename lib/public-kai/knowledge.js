// Public KAI knowledge package — the ONLY project facts the public gateway may state.
// Allowlist rule: every entry is copied from a page already published on projectkai.dev (provenance per entry).
// Never add: credentials, private memory, ledgers, internal security design, private prompts, biometric data,
// finances, unpublished code or Founder administration records. Bump `version` on every change.
export const KNOWLEDGE = {
  version: "public-kai-knowledge-2026-12-14.1",
  approved_by: "PENDING_FOUNDER_REVIEW",
  entries: [
    { id: "what", keys: ["project kai", "kai os", "what is", "kya hai", "क्या है", "about"], source: "/about",
      text: "Project KAI is the public home for KAI OS, a local-first, human-controlled AI operating system: specialized intelligence, persistent memory, research, automation and paper-trading research coordinated behind explicit policy and human control. It is not AGI and is not presented as unrestricted autonomy." },
    { id: "mission", keys: ["mission", "goal", "why", "purpose", "मकसद"], source: "/about",
      text: "Mission: make KAI OS useful as an operating layer for research, creation, automation, digital business and continuous improvement while keeping human oversight clear. Principles: local-first processing, modular design, controlled execution, evidence before claims, practical output and safety boundaries." },
    { id: "founder", keys: ["founder", "who created", "who made", "kamran", "banaya", "किसने", "creator"], source: "/about, /contact",
      text: "Project KAI and KAI OS were founded and are architected by Kamran Tak, who is building it as a long-term modular AI operating system." },
    { id: "focus", keys: ["focus", "current", "working on", "status", "now"], source: "/about",
      text: "Current focus: local multilingual conversation, human-reviewed content production, memory and orchestration foundations, trading research and controlled paper-trading validation — without continuous or live-money trading." },
    { id: "services", keys: ["business", "service", "help my", "hire", "work with", "automation", "consult", "kaam"], source: "/contact",
      text: "Project KAI is open to conversations about AI automation, research systems, content workflows and digital business infrastructure. Enquiries go through the contact page (projectkai.dev/contact); there is no ticketing system yet, so a person replies." },
    { id: "product", keys: ["product", "kit", "invoice", "buy", "price", "₹199", "freelancer"], source: "/blog/freelancer-time-to-invoice-checklist/",
      text: "Freelancer Invoice Review Kit (₹199, one-time): a ten-point pre-send invoice check, a time-to-billing worksheet, a handoff summary and payment-reminder draft, and an optional AI double-check prompt for redacted data. Delivered manually by email within 24 hours after payment verification; terms at projectkai.dev/kit-terms. It is not professional or tax advice." },
    { id: "agents", keys: ["agent", "agents", "galaxy", "department", "what can you do", "capabilit"], source: "/agents",
      text: "KAI OS is organized into specialized agent departments (research, creative production, engineering, business, career, security, analytics, learning). They run privately under the Founder's control with different maturity levels; the public website does not run them for visitors. Content production and trading are currently paused; trading is paper-only." },
    { id: "public-kai", keys: ["are you", "this chat", "how do you work", "model", "offline", "online"], source: "public gateway capability manifest",
      text: "This public chat is a hosted assistant for website visitors. It can explain Project KAI, hold a conversation in the visitor's language (English, Hindi and Hinglish tested first), help with general questions, writing, analysis and coding, and speak or listen in the browser when the visitor turns that on. It can look up recent news headlines (GDELT, Hacker News), encyclopedia background (Wikipedia) and daily currency reference rates (European Central Bank) from those named public sources only, always with links; when a lookup fails it says it could not verify. It cannot browse the internet freely, and has no live stock, index, commodity or crypto prices. It cannot access the Founder's computer, private files, private agents, accounts, payments or trading, and it does not take actions outside this chat." },
    { id: "contact", keys: ["contact", "email", "reach", "baat", "संपर्क"], source: "/contact",
      text: "Contact: the contact page at projectkai.dev/contact lists the Founder's direct email and phone for collaboration, research and AI workflow enquiries." },
  ],
};

export const CAPABILITIES = {
  public_model_assisted: ["conversation in the visitor's language (English, Hindi, Hinglish tested)", "Project KAI questions", "general knowledge", "writing and storytelling", "coding help", "analysis", "business enquiry guidance"],
  public_sourced_lookups: ["recent news headlines with links (GDELT, Hacker News)", "encyclopedia background (Wikipedia)", "daily currency reference rates (ECB, not real-time)"],
  not_available: ["live stock, index, commodity or crypto prices (no licensed free source)", "free web browsing"],
  restricted_service_requests: ["paid services and custom work — via projectkai.dev/contact, answered by a person"],
  founder_only: ["private agents", "desktop or file access", "engineering on the Founder's machine", "publication", "payments"],
  paused: ["content publication", "trading (paper-only research)"],
  future: ["research and creative agents exposed through bounded, approved public workflows", "installable offline KAI"],
};

const STOP = new Set(["the", "a", "an", "is", "are", "of", "to", "and", "in", "for", "me", "you", "what", "who", "can", "kya", "hai", "ka", "ki", "ke"]);

// Small, deterministic retrieval: entries whose keys or words overlap the question, best first.
export function retrieve(text, limit = 3) {
  const q = String(text || "").toLowerCase();
  const words = new Set(q.split(/[^\p{L}\p{N}₹]+/u).filter((w) => w.length > 2 && !STOP.has(w)));
  const scored = KNOWLEDGE.entries.map((e) => {
    let s = 0;
    for (const k of e.keys) if (q.includes(k)) s += 3;
    for (const w of e.text.toLowerCase().split(/[^\p{L}\p{N}₹]+/u)) if (words.has(w)) s += 1;
    return { e, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  return scored.slice(0, limit).map((x) => x.e);
}
