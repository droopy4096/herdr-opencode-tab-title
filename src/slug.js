// SPDX-License-Identifier: GPL-3.0-only

// Words that carry no meaning in a short tab label.
const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "for", "from",
  "how", "in", "into", "is", "it", "its", "of", "on", "or", "our", "so", "that",
  "the", "this", "to", "up", "we", "what", "when", "where", "which", "with",
  "you", "your",
]);

/** Default titles opencode assigns before it generates a real one. */
const PLACEHOLDER_TITLE = /^(new session|child session) - \d{4}-\d{2}-\d{2}t/i;

/**
 * Reports whether a session title is one of opencode's auto-generated
 * placeholders rather than a title worth showing.
 */
export function isPlaceholderTitle(title) {
  return typeof title !== "string" || title.trim() === "" || PLACEHOLDER_TITLE.test(title.trim());
}

function words(text) {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Condenses a session title into a lowercase, hyphen-joined slug of at most
 * `maxWords` meaningful words. Returns "" when the title has nothing usable.
 */
export function slugify(title, maxWords = 2) {
  if (isPlaceholderTitle(title)) return "";
  const all = words(title);
  const meaningful = all.filter((word) => !STOPWORDS.has(word));
  const picked = (meaningful.length > 0 ? meaningful : all).slice(0, Math.max(1, maxWords));
  return picked.join("-");
}
