// The fixed parts of every generated site: build setup, theme tokens and site data.
// The agents write the parts that change from business to business.

export const SITE_DEPENDENCIES = {
  dependencies: { 'lucide-react': '^1.91.0', react: '^19.3.1', 'react-dom': '^19.3.1' },
  devDependencies: { '@tailwindcss/vite': '^4.3.5', '@vitejs/plugin-react': '^6.3.1', tailwindcss: '^4.3.5', vite: '^8.4.2' },
};

// Packages generated code may import. Anything else is sent back to the agent as a fix.
export const ALLOWED_IMPORTS = ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'lucide-react'];

const DISPLAY_WEIGHTS = { 'DM Serif Display': '400', 'Libre Baskerville': '400;700' };

export function googleFontsHref(fonts) {
  const fam = (name, weights) => `family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@${weights}`;
  // Google Fonts rejects the whole request if a family lacks a weight, so ask only for weights each font has.
  const list = [fam(fonts.display, DISPLAY_WEIGHTS[fonts.display] || '500;600;700')];
  if (fonts.body !== fonts.display) list.push(fam(fonts.body, '400;500;600'));
  return `https://fonts.googleapis.com/css2?${list.join('&')}&display=swap`;
}

export function themeCss(design) {
  const p = design.palette;
  return `@import "tailwindcss";

/* Design tokens chosen by the design agent. Components use these names, never raw colors. */
@theme {
  --color-brand: ${p.brand};
  --color-brand-ink: ${p.brandInk};
  --color-brand-soft: ${p.brandSoft};
  --color-accent: ${p.accent};
  --color-accent-ink: ${p.accentInk};
  --color-surface: ${p.surface};
  --color-surface-alt: ${p.surfaceAlt};
  --color-ink: ${p.ink};
  --color-muted: ${p.muted};
  --color-line: ${p.line};
  --color-dark: ${p.dark};
  --color-dark-ink: ${p.darkInk};
  --font-display: "${design.fonts.display}", ui-serif, Georgia, serif;
  --font-body: "${design.fonts.body}", ui-sans-serif, system-ui, sans-serif;
  --radius-card: ${design.radiusPx}px;
}

html {
  scroll-behavior: smooth;
}

body {
  @apply bg-surface font-body text-ink antialiased;
}

h1,
h2,
h3 {
  @apply font-display;
  text-wrap: balance;
}
`;
}

export function baseFiles({ name, slug, design, description }) {
  const pkg = {
    name: slug,
    private: true,
    version: '1.0.0',
    type: 'module',
    scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview', clean: 'node scripts/clean.js' },
    ...SITE_DEPENDENCIES,
  };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  return {
    'package.json': `${JSON.stringify(pkg, null, 2)}\n`,
    'vite.config.js': `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
});
`,
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(name)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="${googleFontsHref(design.fonts)}" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`,
    'src/main.jsx': `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`,
    'src/index.css': themeCss(design),
    'scripts/clean.js': `// Deletes the build output folder. Used by "npm run clean".
import { rmSync } from 'node:fs';

rmSync(new URL('../dist', import.meta.url), { recursive: true, force: true });
console.log('Removed dist');
`,
    '.gitignore': 'node_modules\ndist\n.vercel\n.env\n',
  };
}

export function siteConfigFile({ intake, plan, assets }) {
  const data = {
    name: intake.name,
    tagline: plan.tagline || '',
    contact: {
      email: intake.email || '',
      phone: intake.phone || '',
      address: intake.address || '',
      hours: intake.hours || '',
    },
    // The contact section is reached by the header's call to action button, so it is left out here to keep the header on one line.
    nav: plan.sections.filter((s) => s.inNav && s.kind !== 'contact').slice(0, 5).map((s) => ({ label: s.navLabel || s.title, href: `#${s.id}` })),
    images: assets.images,
    photoCredit: assets.photoCredit || null,
  };
  return `// Business details and media used across the page. Edit this file to change contact details or photos.
const site = ${JSON.stringify(data, null, 2)};

export default site;
`;
}

export function readmeFile({ name, plan }) {
  return `# ${name}

Landing page built with React, Vite and Tailwind CSS.

## Sections

${plan.sections.map((s) => `- ${s.title}: ${s.purpose}`).join('\n')}

## Run locally

\`\`\`bash
npm install
npm run dev
\`\`\`

## Contact form

The form posts to \`/api/contact\`, a serverless function in \`api/contact.js\`.
The logic lives in \`server/contact/\` so new steps, such as saving to a database or sending an email, can be added without touching the page.
`;
}
