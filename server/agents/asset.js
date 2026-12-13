// Asset agent: picks icons, finds photos and prepares the logo.
// It only sees the business type, the tone and the photo and icon needs from the plan,
// so a light, fast model is enough for it.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as lucide from 'lucide-react';
import { ask } from '../lib/llm.js';
import { closestIcon } from '../lib/codecheck.js';
import { searchPhotos, placeholderPhoto } from '../lib/providers/photos.js';
import { clip, kebab } from './shared.js';

const SYSTEM = `You choose visual assets for a small business landing page. You get the business type, its tone and what the planner needs.
1. For each photo slot, write a stock photo search query of 2 to 5 concrete words that a photographer would tag, describing a real scene
   (people at work, the place, the product). Avoid abstract words like "success" or "quality". Pick landscape for wide slots and portrait for tall ones.
   Write a short alt text that describes what the photo should show.
2. For each icon item, pick an icon from the Lucide icon set using its exact PascalCase React name (for example Stethoscope, Dumbbell, Utensils, Scissors, Truck, CalendarCheck, ShieldCheck, Leaf, Wrench, GraduationCap, Coffee, HeartPulse, Car, Home, Paintbrush).
3. For the logo mark, pick one Lucide icon that stands for the business, a shape for its badge, and how the name should be written.
Different businesses should get different choices; do not default to the same icons every time.
Reply with JSON:
{ "photos": [{ "slot": "", "query": "", "orientation": "landscape|portrait", "alt": "" }],
  "icons": { "section id": { "item name": "IconName" } },
  "logo": { "icon": "IconName", "shape": "rounded|circle|none", "nameCase": "normal|upper" } }`;

const SLOT_RE = /^[a-z0-9-]{1,30}$/;

/** Renders a Lucide icon to SVG markup, for the favicon. */
function iconSvg(name, color, size = 20) {
  const Icon = lucide[closestIcon(name)];
  return renderToStaticMarkup(createElement(Icon, { size, color, strokeWidth: 2 }));
}

export function faviconSvg(iconName, bg, fg) {
  const inner = iconSvg(iconName, fg, 20).replace('<svg', '<svg x="6" y="6"');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${bg}"/>${inner}</svg>\n`;
}

/** The Logo component. Uses the owner's uploaded logo when there is one. */
export function logoComponent({ name, logo, uploaded }) {
  if (uploaded) {
    return `// The business logo, uploaded by the owner.
export default function Logo({ className = '', inverted = false }) {
  return (
    <span className={\`inline-flex items-center \${className}\`}>
      <img
        src={\`\${import.meta.env.BASE_URL}${uploaded}\`}
        alt="${name.replace(/"/g, '')} logo"
        className={\`h-9 w-auto \${inverted ? 'rounded-md bg-white/90 p-1' : ''}\`}
      />
    </span>
  );
}
`;
  }
  const shape = logo.shape === 'circle' ? 'rounded-full' : logo.shape === 'none' ? '' : 'rounded-[calc(var(--radius-card)*0.6)]';
  const badge =
    logo.shape === 'none'
      ? `<${logo.icon} className={\`h-6 w-6 \${inverted ? 'text-dark-ink' : 'text-brand'}\`} strokeWidth={2.2} aria-hidden="true" />`
      : `<span className={\`grid h-9 w-9 place-items-center ${shape} \${inverted ? 'bg-dark-ink text-dark' : 'bg-brand text-brand-ink'}\`}>
        <${logo.icon} className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
      </span>`;
  const label = logo.nameCase === 'upper' ? name.toUpperCase() : name;
  return `// A simple logo mark made from the business name and an icon. Replace it with a real logo when one is ready.
import { ${logo.icon} } from 'lucide-react';

export default function Logo({ className = '', inverted = false }) {
  return (
    <span className={\`inline-flex items-center gap-2.5 \${className}\`}>
      ${badge}
      <span className={\`font-display text-lg font-semibold ${logo.nameCase === 'upper' ? 'tracking-[0.12em] text-base' : 'tracking-tight'} \${inverted ? 'text-dark-ink' : 'text-ink'}\`}>
        ${label.replace(/[{}<>]/g, '')}
      </span>
    </span>
  );
}
`;
}

/** Normalizes the model's choices and fills gaps, so the next steps can trust the result. */
export function normalizeAssetChoices(raw, brief) {
  const wanted = (brief.photos || []).filter((p) => p && p.slot).slice(0, 6);
  if (!wanted.find((p) => kebab(p.slot) === 'hero')) wanted.unshift({ slot: 'hero', subject: brief.businessType || 'small business' });
  const bySlot = new Map((raw.photos || []).map((p) => [kebab(p.slot), p]));
  const photos = wanted.map((w) => {
    const slot = kebab(w.slot) || 'photo';
    const p = bySlot.get(slot) || {};
    return {
      slot: SLOT_RE.test(slot) ? slot : 'photo',
      query: clip(p.query || w.subject || brief.businessType, 60),
      orientation: p.orientation === 'portrait' ? 'portrait' : 'landscape',
      alt: clip(p.alt || w.subject || brief.businessType, 140),
    };
  });
  const icons = {};
  for (const [section, items] of Object.entries(raw.icons || {})) {
    icons[kebab(section)] = Object.fromEntries(Object.entries(items || {}).slice(0, 10).map(([item, icon]) => [clip(item, 60), closestIcon(String(icon))]));
  }
  const logo = {
    icon: closestIcon(raw.logo?.icon || '', 'Store'),
    shape: ['rounded', 'circle', 'none'].includes(raw.logo?.shape) ? raw.logo.shape : 'rounded',
    nameCase: raw.logo?.nameCase === 'upper' ? 'upper' : 'normal',
  };
  return { photos, icons, logo };
}

/**
 * Runs the asset agent.
 * @param {{brief: object, name: string, palette: object|null, uploadedLogo: string|null, previous?: object}} input
 */
export async function prepareAssets({ brief, name, colors = ['#64748b', '#e2e8f0'], uploadedLogo = null }) {
  const { data, model } = await ask({
    role: 'asset',
    task: 'assets',
    system: SYSTEM,
    user: `Business type: ${brief.businessType}\nTone: ${(brief.tone || []).join(', ')}\nPhotos needed: ${JSON.stringify(brief.photos || [])}\nItems that need icons: ${JSON.stringify(brief.iconGroups || [])}\nLogo idea: ${brief.logoIdea || 'none'}`,
    temperature: 0.6,
  });
  const choices = normalizeAssetChoices(data, brief);
  const images = {};
  const notes = [];
  const used = new Set();
  for (const p of choices.photos) {
    const found = await findPhoto(p, used, colors);
    images[p.slot] = found.photo;
    if (found.note) notes.push(found.note);
  }
  return {
    assets: {
      images,
      icons: choices.icons,
      logo: { ...choices.logo, uploaded: uploadedLogo },
      queries: Object.fromEntries(choices.photos.map((p) => [p.slot, p.query])),
      photoCredit: Object.values(images).some((i) => i.source === 'Pexels') ? 'Pexels' : Object.values(images).some((i) => i.source === 'Unsplash') ? 'Unsplash' : null,
      notes,
    },
    model,
  };
}

/** Searches one slot and picks a photo not used elsewhere on the page. */
export async function findPhoto({ slot, query, orientation, alt }, used = new Set(), colors) {
  const { photos, note } = await searchPhotos(query, orientation);
  const pick = photos.find((p) => !used.has(p.id) && p.width >= 1000) || photos.find((p) => !used.has(p.id));
  if (pick) {
    used.add(pick.id);
    return { photo: { ...pick, alt: clip(alt || pick.alt, 140), query } };
  }
  return { photo: { ...placeholderPhoto(alt || query, colors), query }, note: `${slot}: ${note || 'no photo found'}, a placeholder is used` };
}
