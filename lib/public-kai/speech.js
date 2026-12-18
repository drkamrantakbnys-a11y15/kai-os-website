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
