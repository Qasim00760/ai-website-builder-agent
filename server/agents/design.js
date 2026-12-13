// Design agent: chooses the look (colors, fonts, layout) and writes the React and Tailwind code.
// The quality of the whole page depends on this code, so it uses a strong, code focused model.
import { ask } from '../lib/llm.js';
import { normalizeHex, contrast, inkOn, reach, mix, isLight } from '../lib/palette.js';
import { WRITING_RULES, ownerFacts, parseFiles, pascal, clip } from './shared.js';

export const DISPLAY_FONTS = [
  'Fraunces', 'Playfair Display', 'DM Serif Display', 'Libre Baskerville', 'Cormorant Garamond', 'Lora',
  'Space Grotesk', 'Sora', 'Outfit', 'Bricolage Grotesque', 'Archivo', 'Oswald', 'Manrope', 'Plus Jakarta Sans', 'Syne', 'Lexend', 'Unbounded', 'Epilogue',
];
export const BODY_FONTS = ['Inter', 'DM Sans', 'Source Sans 3', 'Nunito Sans', 'Work Sans', 'Karla', 'Figtree', 'IBM Plex Sans', 'Lora', 'Manrope', 'Public Sans'];
export const HERO_LAYOUTS = ['split', 'full-bleed', 'centered', 'editorial', 'framed'];
const RADII = { sharp: 2, soft: 10, round: 20 };

const SYSTEM_LOOK = `You are the art director of a web studio. Choose a visual system for one landing page that fits this business and its tone.
Calm businesses (clinics, therapy, law) get quieter colors and generous space; energetic ones (gyms, events) get bold contrast; food and hospitality get warmth.
If the owner gave brand colors, build around them: the first is the brand color. Otherwise choose a palette that suits this business, not a generic blue.
Display fonts you can use: ${DISPLAY_FONTS.join(', ')}. Body fonts: ${BODY_FONTS.join(', ')}.
Hero layouts: split (text beside a photo), full-bleed (photo behind text with an overlay), centered (text centered, photo below), editorial (large type, small photo), framed (photo in an inset card).
Reply with JSON:
{ "direction": "name of the look in 2 to 4 words", "rationale": "one sentence",
  "palette": { "brand": "#hex", "accent": "#hex", "surface": "#hex page background", "surfaceAlt": "#hex for alternate sections", "ink": "#hex text", "muted": "#hex secondary text", "dark": "#hex for dark sections and footer" },
  "fonts": { "display": "", "body": "" }, "radius": "sharp|soft|round", "heroLayout": "", "sectionStyle": "one sentence on spacing, dividers and rhythm" }`;

/** Turns the art director's choices into tokens that are always readable. */
export function normalizeLook(raw, intake, seed = 0) {
  const owner = (intake.brandColors || []).map(normalizeHex).filter(Boolean);
  const p = raw.palette || {};
  const brand = owner[0] || normalizeHex(p.brand) || '#1f4e79';
  const accent = owner[1] || normalizeHex(p.accent) || mix(brand, '#f59e0b', 0.6);
  let surface = normalizeHex(p.surface) || '#ffffff';
  if (!isLight(surface)) surface = '#ffffff';
  const surfaceAlt = normalizeHex(p.surfaceAlt) && isLight(p.surfaceAlt) ? normalizeHex(p.surfaceAlt) : mix(surface, brand, 0.06);
  const ink = reach(normalizeHex(p.ink) || '#111827', surface, 12);
  const muted = reach(normalizeHex(p.muted) || mix(ink, surface, 0.4), surfaceAlt, 4.6);
  let dark = normalizeHex(p.dark) || mix(brand, '#000000', 0.7);
  if (isLight(dark)) dark = mix(brand, '#000000', 0.75);
  const palette = {
    brand,
    brandInk: inkOn(brand, ink),
    brandSoft: mix(brand, surface, 0.88),
    accent,
    accentInk: inkOn(accent, ink),
    surface,
    surfaceAlt,
    ink,
    muted,
    line: mix(surface, ink, 0.12),
    dark,
    darkInk: '#ffffff',
  };
  const display = DISPLAY_FONTS.includes(raw.fonts?.display) ? raw.fonts.display : DISPLAY_FONTS[seed % DISPLAY_FONTS.length];
  let body = BODY_FONTS.includes(raw.fonts?.body) ? raw.fonts.body : 'Inter';
  if (body === display && !BODY_FONTS.includes(display)) body = 'Inter';
  const radius = RADII[raw.radius] !== undefined ? raw.radius : 'soft';
  return {
    direction: clip(raw.direction || 'Clean and direct', 40),
    rationale: clip(raw.rationale, 240),
    palette,
    fonts: { display, body },
    radius,
    radiusPx: RADII[radius],
    heroLayout: HERO_LAYOUTS.includes(raw.heroLayout) ? raw.heroLayout : HERO_LAYOUTS[seed % HERO_LAYOUTS.length],
    sectionStyle: clip(raw.sectionStyle, 240),
    contrast: {
      brandText: Number(contrast(palette.brandInk, brand).toFixed(2)),
      bodyText: Number(contrast(ink, surface).toFixed(2)),
      mutedText: Number(contrast(muted, surfaceAlt).toFixed(2)),
    },
  };
}

export async function chooseLook({ intake, plan, seed }) {
  // Two suggested layouts, picked per site, keep pages for similar businesses from looking alike.
  const suggest = [HERO_LAYOUTS[seed % 5], HERO_LAYOUTS[(seed + 2) % 5]];
  const { data, model } = await ask({
    role: 'design',
    task: 'look',
    system: SYSTEM_LOOK,
    user: `${ownerFacts(intake)}
Owner's brand colors: ${(intake.brandColors || []).join(', ') || 'none, choose a palette'}
Business type: ${plan.businessType}. Audience: ${plan.audience}. Goal: ${plan.goal}.
Direction from the planner: ${plan.briefs.design.direction || 'none'}
Hero layouts worth considering for this page: ${suggest.join(' or ')}.`,
    temperature: 0.9,
  });
  return { design: normalizeLook(data, intake, seed), model };
}

export function sectionFile(section) {
  return `src/sections/${pascal(section.id)}.jsx`;
}

function contractText(site) {
  const { plan, design, assets } = site;
  const images = Object.entries(assets.images).map(([slot, img]) => `site.images["${slot}"] = { url, alt } (${img.width}x${img.height}, shows: ${img.alt})`);
  const icons = Object.entries(assets.icons || {}).map(([sec, map]) => `${sec}: ${Object.entries(map).map(([k, v]) => `${k} -> ${v}`).join(', ')}`);
  return `PROJECT CONTRACT (follow exactly)
- React 19 function components, Tailwind CSS v4 classes, no other packages. Icons: named imports from "lucide-react" only.
- Theme color classes, already defined: brand, brand-ink (text on brand), brand-soft, accent, accent-ink, surface, surface-alt, ink, muted, line, dark, dark-ink.
  Use them as bg-brand, text-brand-ink, border-line, bg-dark text-dark-ink, ring-brand and so on. Opacity works too (bg-dark/70). Never write raw color codes.
- Fonts: font-display for headings, font-body for text. Corner radius: rounded-card for cards and images.
- Data: import site from "../site.config.js" (from src/App.jsx it is "./site.config.js"). It has site.name, site.tagline, site.contact {email, phone, address, hours}, site.nav [{label, href}], site.images.
  Images available: ${images.join('; ')}.
  Show a photo with <img src={site.images.hero.url} alt={site.images.hero.alt} className="... object-cover" loading="lazy" />. Use loading="eager" for the hero only.
  Show contact details only when the value is not empty.
- Suggested icons: ${icons.join(' | ') || 'choose fitting Lucide icons'}.
- Logo: import Logo from "../components/Logo.jsx", use <Logo /> in the header and <Logo inverted /> on dark backgrounds.
- Contact form: import ContactForm from "../components/ContactForm.jsx" and render <ContactForm /> inside the contact section. Another agent writes that file; do not write it. ContactForm already draws its own card with a border, padding and the submit button, so place it directly in a grid column; do not wrap it in another bordered or padded card.
- Files to write:
  src/App.jsx: imports Header, every section in plan order, Footer; returns <><Header /><main>...</main><Footer /></>.
  src/components/Header.jsx: sticky header with <Logo />, links from site.nav, the main call to action button (${plan.primaryCta}) linking to #contact (give the links and the button whitespace-nowrap so the desktop header stays on one line; show the links from lg up), and a mobile menu toggled with useState (Menu and X icons).
  src/components/Footer.jsx: dark footer with <Logo inverted />, nav links, contact details, the year from new Date().getFullYear()${assets.photoCredit ? `, and a small line "Photos from ${assets.photoCredit}"` : ''}.
  ${plan.sections.map((s) => `${sectionFile(s)}: <section id="${s.id}"> ${s.kind}`).join('\n  ')}
- Every section file: default export, the outer element is <section id="..." className="scroll-mt-20 ...">, content inside a centered container (mx-auto max-w-6xl px-5 sm:px-8).
- Mobile first: single column on phones, columns from md: or lg:. No fixed pixel widths. Headings scale: text-3xl sm:text-4xl lg:text-5xl style.
- Accessible: real headings in order (one h1 in the hero), alt text on images, labels on icon-only buttons, visible focus styles.
- Design system for this page: "${design.direction}". Hero layout: ${design.heroLayout}. ${design.sectionStyle || ''}${design.heroLayout === 'full-bleed' ? '\n  Full-bleed hero: the photo must stay clearly visible. Put the image at full opacity and lay one gradient over it (for example bg-gradient-to-r from-dark/90 via-dark/60 to-dark/10), so the text side is dark and the photo shows on the other side. Do not stack several dark layers.' : ''}
  Alternate section backgrounds between bg-surface and bg-surface-alt, and use bg-dark or bg-brand for at most one strong band.`;
}

const SYSTEM_CODE = `You are a senior front-end developer at a web studio. You write production-quality React and Tailwind CSS code for a landing page.
The code must compile without changes, look designed rather than templated, and read well on a phone and a large screen.
Give each section its own layout idea that suits its content (cards, split rows, numbered steps, a quote band, a two-column FAQ), and keep spacing consistent (py-16 sm:py-24).
Write the final copy yourself from the plan and the owner's facts.
${WRITING_RULES}
Output format: for every file, a line "=== FILE: path ===" followed by the complete file content. No explanations, no code fences.`;

export async function writeCode(site) {
  const { data, model } = await ask({
    role: 'design',
    task: 'code',
    system: SYSTEM_CODE,
    json: false,
    temperature: 0.6,
    user: `OWNER FACTS
${ownerFacts(site.intake)}
Contact details on file: ${JSON.stringify(site.intake.contact || {})}

PLAN
Business type: ${site.plan.businessType}. Audience: ${site.plan.audience}. Goal: ${site.plan.goal}. Tagline: ${site.plan.tagline}.
Must include: ${(site.plan.briefs.design.mustInclude || []).join('; ') || 'nothing extra'}. Avoid: ${(site.plan.briefs.design.avoid || []).join('; ') || 'nothing extra'}.
Sections in order:
${site.plan.sections.map((s, i) => `${i + 1}. ${s.id} (${s.kind}) "${s.title}": ${s.purpose} Content: ${s.content}${s.items ? ` About ${s.items} items.` : ''}`).join('\n')}

${contractText(site)}

Write all the files now.`,
  });
  const files = parseFiles(data);
  if (!files['src/App.jsx']) throw new Error('The design agent did not return src/App.jsx');
  return { files: keepOwnFiles(files), model };
}

const SYSTEM_FIX = `You are a senior front-end developer fixing a landing page after a review. Apply every instruction exactly and change nothing else.
Keep the project contract. Return only the files you changed, each complete, after a line "=== FILE: path ===". No explanations, no code fences.
${WRITING_RULES}`;

/** Files the design agent may write. The contact form and the logo belong to other agents. */
function keepOwnFiles(files) {
  return Object.fromEntries(Object.entries(files).filter(([p]) => p.startsWith('src/') && !/ContactForm|Logo\.jsx|site\.config|main\.jsx/.test(p)));
}

export async function applyFixes(site, tasks) {
  const named = new Set(tasks.flatMap((t) => [t.file, ...(t.files || [])]).filter((f) => f && site.files[f]));
  if (!named.size || tasks.some((t) => /color|colour|font|palette|warmer|cooler|darker|lighter/i.test(t.instruction))) named.add('src/index.css');
  if (named.size < 2) named.add('src/App.jsx');
  const shown = [...named].filter((f) => typeof site.files[f] === 'string');
  const { data, model } = await ask({
    role: 'design',
    task: 'fix',
    system: SYSTEM_FIX,
    json: false,
    temperature: 0.3,
    user: `INSTRUCTIONS
${tasks.map((t, i) => `${i + 1}. ${t.file ? `[${t.file}] ` : ''}${t.instruction}`).join('\n')}

${contractText(site)}

All files in the project: ${Object.keys(site.files).filter((p) => p.startsWith('src/')).join(', ')}
Colors and fonts are the @theme values in src/index.css; change them there when an instruction asks for different colors or fonts.

CURRENT FILES
${shown.map((f) => `=== FILE: ${f} ===\n${site.files[f]}`).join('\n\n')}

If a fix needs a file not shown, write that file completely.`,
  });
  return { files: keepOwnFiles(parseFiles(data)), model };
}

/** Reads colors and fonts back from src/index.css after the design agent edited it. */
export function lookFromCss(css, previous) {
  const get = (name) => normalizeHex((css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{3,6})`)) || [])[1]);
  const font = (name) => (css.match(new RegExp(`--font-${name}:\\s*"([^"]+)"`)) || [])[1];
  const palette = { ...previous.palette };
  for (const [key, token] of Object.entries({ brand: 'brand', brandInk: 'brand-ink', brandSoft: 'brand-soft', accent: 'accent', accentInk: 'accent-ink', surface: 'surface', surfaceAlt: 'surface-alt', ink: 'ink', muted: 'muted', line: 'line', dark: 'dark', darkInk: 'dark-ink' })) {
    const v = get(token);
    if (v) palette[key] = v;
  }
  const display = font('display');
  const body = font('body');
  return {
    ...previous,
    palette,
    fonts: {
      display: DISPLAY_FONTS.includes(display) || BODY_FONTS.includes(display) ? display : previous.fonts.display,
      body: BODY_FONTS.includes(body) || DISPLAY_FONTS.includes(body) ? body : previous.fonts.body,
    },
  };
}
