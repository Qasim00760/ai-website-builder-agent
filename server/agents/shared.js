// Pieces every agent shares: writing rules, the section kinds the planner can use,
// and small helpers for cleaning model output.

export const WRITING_RULES = `Writing rules for every word that appears on the page:
- Write like a real owner who knows the business: plain, specific and warm. Short sentences.
- No emoji. No exclamation marks in headings. No "lorem ipsum" or bracketed placeholders.
- Never use these words or phrases: elevate, unlock, seamless, cutting-edge, revolutionize, game-changer, delve, embark, unleash, "in today's", "look no further", testament, tapestry, unparalleled, synergy, state-of-the-art, one-stop shop, "your journey".
- Do not invent facts: no made-up numbers, years in business, awards, certifications, prices, ratings or customer counts. Use only facts the owner gave. When a section needs proof the owner did not give, describe what the business does instead.
- Customer quotes: use the owner's real reviews when given. If none were given, write short, believable sample quotes with first names only; the owner is told to replace them before publishing.`;

export const SECTION_KINDS = [
  'hero', 'about', 'services', 'products', 'menu', 'features', 'process', 'benefits', 'pricing', 'gallery', 'team',
  'testimonials', 'stats', 'faq', 'location', 'hours', 'cta', 'contact',
];

export const TONES = ['Calm', 'Friendly', 'Bold', 'Premium', 'Playful', 'Professional', 'Warm', 'Minimal', 'Energetic', 'Trustworthy'];

export const kebab = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

export const pascal = (s) =>
  String(s || '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('') || 'Section';

export const clip = (s, n) => String(s ?? '').trim().slice(0, n);

/** Owner details in one block, so each agent sees the same facts. */
export function ownerFacts(intake) {
  return [
    `Business name: ${intake.name}`,
    `What it does: ${intake.description}`,
    intake.tone?.length ? `Tone the owner wants: ${intake.tone.join(', ')}` : '',
    intake.location ? `Location or area served: ${intake.location}` : '',
    intake.extra ? `Other details from the owner (services, offers, real reviews):\n${intake.extra}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Splits a model answer written as
 *   === FILE: src/App.jsx ===
 *   ...code...
 * into a map of file paths to contents. Code fences around a file are removed.
 */
export function parseFiles(text) {
  const out = {};
  const parts = String(text || '').split(/^={3,}\s*FILE:\s*(.+?)\s*={3,}\s*$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const file = parts[i].trim().replace(/^\.?\//, '');
    let body = parts[i + 1] || '';
    body = body.replace(/^\s*```[a-z]*\s*\n/i, '').replace(/\n```\s*$/i, '').replace(/```\s*$/, '');
    if (/^(src|api|server)\/[\w./-]+\.(jsx?|css)$/.test(file) && !file.includes('..')) out[file] = `${body.trim()}\n`;
  }
  return out;
}
