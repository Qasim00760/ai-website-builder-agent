// Rule based checks the orchestrator runs on the generated code before it asks a model
// for its opinion. Each problem names the agent that should fix it.
import * as lucide from 'lucide-react';
import { ALLOWED_IMPORTS } from '../site-template/index.js';

export const BANNED_PHRASES = [
  'elevate', 'unlock', 'seamless', 'cutting-edge', 'cutting edge', 'revolutionize', 'revolutionise', 'game-changer', 'game changer',
  'delve', 'embark', 'unleash', "in today's", 'look no further', 'testament to', 'tapestry', 'unparalleled', 'synergy',
  'lorem ipsum', 'your journey', 'take it to the next level', 'one-stop shop', 'state-of-the-art', 'state of the art',
];
const EMOJI = /\p{Extended_Pictographic}/u;

export function isLucideIcon(name) {
  return /^[A-Z][A-Za-z0-9]*$/.test(name) && typeof lucide[name] === 'object' && !name.startsWith('Lucide') && name !== 'Icon';
}

/** Closest real Lucide icon for a name a model guessed, or a neutral default. */
export function closestIcon(name, fallback = 'BadgeCheck') {
  if (isLucideIcon(name)) return name;
  const words = String(name).replace(/Icon$/, '').split(/(?=[A-Z])|[\s_-]+/).map((w) => w.toLowerCase()).filter((w) => w.length > 2);
  const names = Object.keys(lucide).filter((n) => isLucideIcon(n) && !n.endsWith('Icon'));
  for (const w of words) {
    const hit = names.find((n) => n.toLowerCase() === w) || names.find((n) => n.toLowerCase().startsWith(w));
    if (hit) return hit;
  }
  return fallback;
}

const agentFor = (file) => (/ContactForm|^api\/|^server\//.test(file) ? 'backend' : /Logo\.jsx|site\.config/.test(file) ? 'asset' : 'design');

/** Visible text inside JSX, roughly: text between tags and string attributes people read. */
function visibleText(code) {
  const between = [...code.matchAll(/>([^<>{}]+)</g)].map((m) => m[1]);
  const attrs = [...code.matchAll(/(?:alt|title|placeholder|aria-label)="([^"]+)"/g)].map((m) => m[1]);
  const strings = [...code.matchAll(/(?:title|text|body|description|quote|label|heading|subtitle):\s*'([^']+)'/g)].map((m) => m[1]);
  return [...between, ...attrs, ...strings].join(' \n ');
}

/**
 * @param {{files: object, plan: object, compileErrors?: object[], audits?: object[]}} input
 * @returns {{issues: object[], passed: string[]}}
 */
export function checkSite({ files, plan, compileErrors = [], audits = [] }) {
  const issues = [];
  const passed = [];
  const add = (agent, file, problem, instruction) => issues.push({ agent, file, problem, instruction, source: 'check' });
  const code = Object.entries(files).filter(([p, c]) => typeof c === 'string' && /^src\/.*\.jsx?$/.test(p));

  for (const err of compileErrors) {
    // A missing Lucide icon is reported once, by the icon check below, with the right replacement.
    if (/No matching export in "[^"]*lucide-react/.test(err.text)) continue;
    const file = err.file || 'src/App.jsx';
    add(agentFor(file), file, `The code does not compile: ${err.text}`, `Fix the error${err.line ? ` on line ${err.line}` : ''}: ${err.text}`);
  }
  if (!compileErrors.length) passed.push('Code compiles');

  // Every planned section is on the page, with the id the navigation links to.
  const all = code.map(([, c]) => c).join('\n');
  const missing = plan.sections.filter((s) => !new RegExp(`id=["'{\`]+${s.id}["'}\`]`).test(all));
  for (const s of missing) add('design', 'src/App.jsx', `The planned "${s.title}" section is missing`, `Add the "${s.title}" section with id="${s.id}" and render it in App.jsx in the planned order.`);
  if (!missing.length) passed.push('Every planned section is present');

  let iconProblems = 0;
  let importProblems = 0;
  for (const [file, src] of code) {
    for (const m of src.matchAll(/import\s+(?:[\w*\s{},]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
      const pkg = m[1];
      if (pkg.startsWith('.')) continue;
      if (!ALLOWED_IMPORTS.includes(pkg)) {
        importProblems += 1;
        add(agentFor(file), file, `Imports "${pkg}", which is not installed`, `Remove the "${pkg}" import and build the same thing with React, Tailwind classes and lucide-react.`);
      }
    }
    const lucideImport = src.match(/import\s*\{([^}]+)\}\s*from\s*['"]lucide-react['"]/);
    if (lucideImport) {
      for (const raw of lucideImport[1].split(',')) {
        const name = raw.trim().split(/\s+as\s+/)[0].trim();
        if (name && !isLucideIcon(name)) {
          iconProblems += 1;
          add(agentFor(file), file, `"${name}" is not a Lucide icon`, `Replace the icon "${name}" with "${closestIcon(name)}" (a real lucide-react icon).`);
        }
      }
    }
    if (/className=["'`{][^"'`}]*\[#[0-9a-fA-F]{3,6}\]/.test(src) || /style=\{\{[^}]*#[0-9a-fA-F]{3,6}/.test(src)) {
      add(agentFor(file), file, 'Uses raw color codes', 'Use the theme color classes (brand, accent, surface, surface-alt, ink, muted, line, dark) instead of raw color codes.');
    }
    for (const m of src.matchAll(/<img\b(?![^>]*\balt=)[^>]*>/g)) {
      add(agentFor(file), file, 'An image has no alt text', `Add descriptive alt text to: ${m[0].slice(0, 80)}`);
      break;
    }
    const text = visibleText(src);
    if (EMOJI.test(text)) add(agentFor(file), file, 'The text contains an emoji', 'Remove every emoji from the text.');
    const hits = BANNED_PHRASES.filter((p) => text.toLowerCase().includes(p));
    if (hits.length) add(agentFor(file), file, `Uses stock marketing words: ${hits.join(', ')}`, `Rewrite the sentences that use ${hits.map((h) => `"${h}"`).join(', ')} in plain, specific words about this business.`);
    if (/^src\/sections\//.test(file) && !/\b(sm|md|lg|xl):/.test(src)) {
      add('design', file, 'The section has no responsive classes', 'Add responsive Tailwind classes (sm:, md:, lg:) so the layout adapts from phone to large screens.');
    }
  }
  if (!importProblems) passed.push('Only installed packages are used');
  if (!iconProblems) passed.push('Every icon exists in Lucide');

  if (!/<ContactForm\b/.test(all)) add('design', 'src/App.jsx', 'The contact form is not on the page', `Render <ContactForm /> from "../components/ContactForm.jsx" inside the contact section.`);
  else passed.push('Contact form is on the page');

  // What the preview reported from inside the browser, at desktop and phone widths.
  for (const a of audits) {
    const where = a.width && a.width < 600 ? 'on a phone' : 'on a desktop';
    for (const e of a.errors || []) add('design', 'src/App.jsx', `The page shows an error ${where}: ${e}`, `Fix the runtime error: ${e}`);
    if (a.empty && !(a.errors || []).length) add('design', 'src/App.jsx', `Nothing renders ${where}`, 'Make sure App.jsx returns the page and every component has a default export.');
    if ((a.overflow || []).length) add('design', 'src/App.jsx', `Content is wider than the screen ${where} (${[...new Set(a.overflow)].join(', ')})`, `Stop the horizontal overflow ${where} in: ${[...new Set(a.overflow)].join(', ')}. Use max-w-full, flex-wrap, smaller text at small sizes, and no fixed widths.`);
    if ((a.brokenImages || []).length) add('asset', 'src/site.config.js', `Some images did not load ${where}`, `Replace the images that failed to load: ${a.brokenImages.join(', ')}`);
  }
  if (audits.length && !issues.some((i) => /on a (phone|desktop)/.test(i.problem))) passed.push('Renders cleanly on phone and desktop');

  // The same problem reported twice is fixed once.
  const seen = new Set();
  return {
    issues: issues.filter((i) => {
      const k = `${i.file}|${i.problem}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }),
    passed,
  };
}
