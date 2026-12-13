// Pieces every agent shares: writing rules, the section kinds the planner can use,
// and small helpers for cleaning model output.

export const WRITING_RULES = `Writing rules for every word that appears on the page:
- Write like a real owner who knows the business: plain, specific and warm. Short sentences.
- No emoji. No exclamation marks in headings. No "lorem ipsum" or bracketed placeholders.
- Never use these words or phrases: elevate, unlock, seamless, cutting-edge, revolutionize, game-changer, delve, embark, unleash, "in today's", "look no further", testament, tapestry, unparalleled, synergy, state-of-the-art, one-stop shop, "your journey".
- Do not invent facts: no made-up numbers, years in business, awards, certifications, prices, ratings or customer counts. Do not invent equipment, brands, materials, policies, guarantees or payment terms either ("oak platforms", "no contract", "no credit card"). Use only facts the owner gave. When a section needs proof the owner did not give, describe what the business does in general terms instead.
- Photos are stock photos. Never caption them or write alt text that names a person from the business or calls the place the business's own room, clinic or kitchen. Describe what the photo shows ("A coach spotting a lifter at a squat rack").
- Customer quotes: use the owner's real reviews when given. If none were given, write short, believable sample quotes with first names only, and add one small line under them that says they are sample reviews. Never label a sample quote as verified, and give it no star rating or date. Never write instructions to the owner on the page itself ("replace these before publishing"); the app tells the owner that.`;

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

/**
 * Fixes relative imports that point to a file that does not exist, when exactly one file in the
 * project has that name (for example "../../site.config.js" written for "../site.config.js").
 * A wrong path is a common slip in generated code and has only one right answer, so it is
 * corrected here rather than spending a review round on it.
 * @returns {{files: object, fixed: string[]}}
 */
export function repairImports(files) {
  const out = { ...files };
  const fixed = [];
  const names = new Map();
  for (const p of Object.keys(files)) {
    if (!/\.(jsx?|css)$/.test(p) || !p.startsWith('src/')) continue;
    const base = p.split('/').pop().replace(/\.(jsx?)$/, '');
    names.set(base, names.has(base) ? null : p);
  }
  const exists = (p) => [p, `${p}.jsx`, `${p}.js`, `${p}/index.jsx`].some((c) => typeof files[c] === 'string');
  const norm = (parts) => {
    const out2 = [];
    for (const part of parts) {
      if (part === '..') out2.pop();
      else if (part !== '.' && part !== '') out2.push(part);
    }
    return out2.join('/');
  };
  for (const [file, code] of Object.entries(files)) {
    if (typeof code !== 'string' || !/^src\/.*\.jsx?$/.test(file)) continue;
    const dir = file.split('/').slice(0, -1);
    const next = code.replace(/(from\s+|import\s+)(['"])(\.{1,2}\/[^'"]+)\2/g, (whole, lead, q, spec) => {
      if (exists(norm([...dir, ...spec.split('/')]))) return whole;
      const base = spec.split('/').pop().replace(/\.(jsx?)$/, '');
      const target = names.get(base);
      if (!target) return whole;
      const from = dir;
      const to = target.split('/');
      let i = 0;
      while (i < from.length && i < to.length - 1 && from[i] === to[i]) i += 1;
      const rel = [...Array(from.length - i).fill('..'), ...to.slice(i)].join('/');
      const fixedSpec = rel.startsWith('.') ? rel : `./${rel}`;
      fixed.push(`${file}: ${spec} -> ${fixedSpec}`);
      return `${lead}${q}${fixedSpec}${q}`;
    });
    out[file] = next;
  }
  return { files: out, fixed };
}
