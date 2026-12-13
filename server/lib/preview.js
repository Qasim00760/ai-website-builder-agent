// Builds an instant preview of a generated site inside this app, with no install step:
// esbuild bundles the React code using this app's own copies of React and Lucide,
// and Tailwind compiles the classes the code uses. Nothing here runs a terminal command.
import path from 'node:path';
import crypto from 'node:crypto';
import * as esbuild from 'esbuild';
import { compile } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';
import config from './config.js';
import { ALLOWED_IMPORTS, googleFontsHref } from '../site-template/index.js';

const EXTENSIONS = ['', '.jsx', '.js', '/index.jsx', '/index.js'];
const cache = new Map();

const textOf = (entry) => (typeof entry === 'string' ? entry : null);

function siteFsPlugin(files) {
  return {
    name: 'site-files',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point') return { path: args.path.replace(/^\.\//, ''), namespace: 'site' };
        if (args.namespace !== 'site') return undefined; // Inside node_modules: normal resolution.
        if (args.path.startsWith('.') || args.path.startsWith('/')) {
          const base = args.path.startsWith('/') ? args.path.slice(1) : path.posix.join(path.posix.dirname(args.importer), args.path);
          const found = EXTENSIONS.map((ext) => path.posix.normalize(base + ext)).find((p) => textOf(files[p]) !== null);
          if (!found) return { errors: [{ text: `Cannot find file "${args.path}" imported from ${args.importer}` }] };
          return { path: found, namespace: 'site' };
        }
        const pkg = args.path.startsWith('@') ? args.path.split('/').slice(0, 2).join('/') : args.path.split('/')[0];
        if (!ALLOWED_IMPORTS.includes(args.path) && !ALLOWED_IMPORTS.includes(pkg)) {
          return { errors: [{ text: `Package "${args.path}" is not part of this project. Use React and lucide-react only.` }] };
        }
        return undefined; // Let esbuild resolve it from this app's node_modules.
      });
      build.onLoad({ filter: /.*/, namespace: 'site' }, (args) => {
        if (args.path.endsWith('.css')) return { contents: '', loader: 'empty' };
        return { contents: files[args.path], loader: args.path.endsWith('.js') ? 'jsx' : 'jsx', resolveDir: config.root };
      });
    },
  };
}

/** Compiles the site's Tailwind CSS from the classes used in its source files. */
export async function compileCss(files) {
  const compiler = await compile(files['src/index.css'] || '@import "tailwindcss";', { base: config.root, onDependency: () => {} });
  const scanner = new Scanner({});
  const changed = Object.entries(files)
    .filter(([p, c]) => typeof c === 'string' && /\.(jsx?|html)$/.test(p))
    .map(([p, content]) => ({ content, extension: p.split('.').pop() }));
  const candidates = scanner.scanFiles(changed);
  return compiler.build(candidates);
}

/** Bundles the site's JavaScript. Returns { code } or { errors }. */
export async function bundle(files, define = {}) {
  try {
    const result = await esbuild.build({
      entryPoints: ['src/main.jsx'],
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
      target: 'es2020',
      jsx: 'automatic',
      minify: true,
      logLevel: 'silent',
      nodePaths: [path.join(config.root, 'node_modules')],
      plugins: [siteFsPlugin(files)],
      define: { 'process.env.NODE_ENV': '"production"', ...define },
    });
    return { code: result.outputFiles[0].text };
  } catch (err) {
    const errors = (err.errors || [{ text: err.message }]).slice(0, 8).map((e) => ({
      file: e.location?.file ? e.location.file.replace(/^site:/, '') : null,
      line: e.location?.line || null,
      text: e.text,
    }));
    return { errors };
  }
}

export function filesHash(files) {
  const h = crypto.createHash('sha1');
  for (const key of Object.keys(files).sort()) h.update(key).update('\0').update(typeof files[key] === 'string' ? files[key] : JSON.stringify(files[key]));
  return h.digest('hex').slice(0, 16);
}

// Runs inside the preview. Reports errors and layout problems to the builder window,
// which passes them to the orchestrator's review.
const AUDIT_SCRIPT = `
(function () {
  var errors = [];
  window.addEventListener('error', function (e) { errors.push(String(e.message || e)); });
  window.addEventListener('unhandledrejection', function (e) { errors.push(String(e.reason && e.reason.message || e.reason)); });
  function report() {
    var ids = Array.prototype.map.call(document.querySelectorAll('section[id], header[id], footer[id]'), function (n) { return n.id; });
    var wide = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 2) {
      Array.prototype.forEach.call(document.querySelectorAll('body *'), function (n) {
        var r = n.getBoundingClientRect();
        if (r.right > window.innerWidth + 2 && wide.length < 5 && r.width > 0) wide.push((n.closest('section[id]') || {}).id || n.tagName.toLowerCase());
      });
    }
    var broken = Array.prototype.filter.call(document.images, function (img) { return img.complete && img.naturalWidth === 0; }).map(function (img) { return img.alt || img.src; });
    var empty = document.getElementById('root') && document.getElementById('root').children.length === 0;
    parent.postMessage({ type: 'site-audit', width: window.innerWidth, errors: errors.slice(0, 5), sections: ids, overflow: wide, brokenImages: broken.slice(0, 5), empty: empty }, '*');
  }
  window.addEventListener('load', function () { setTimeout(report, 1200); });
})();
`;

const ERROR_VIEW = (message) => `<!doctype html><html><head><meta charset="utf-8"><style>
body{font:14px/1.5 ui-sans-serif,system-ui,sans-serif;color:#1f2937;background:#f8fafc;margin:0;display:grid;place-items:center;min-height:100vh}
div{max-width:560px;padding:24px;border:1px solid #e5e7eb;border-radius:12px;background:#fff}
pre{white-space:pre-wrap;font:12px/1.5 ui-monospace,monospace;background:#f3f4f6;padding:12px;border-radius:8px}
</style></head><body><div><strong>The preview could not be built yet.</strong><pre>${message.replace(/</g, '&lt;')}</pre></div>
<script>parent.postMessage({type:'site-audit',errors:[${JSON.stringify(message)}],sections:[],overflow:[],brokenImages:[],empty:true},'*')</script></body></html>`;

/**
 * Builds the preview page for a site.
 * @returns {Promise<{html: string, ok: boolean, errors?: object[]}>}
 */
// Shown in the preview while the backend agent has not written the form yet.
const FORM_PLACEHOLDER = `export default function ContactForm() {
  return <div className="rounded-card border border-dashed border-line p-8 text-center text-sm text-muted">The backend agent is writing the contact form.</div>;
}
`;

export async function buildPreview(site, { audit = false, placeholders = false } = {}) {
  let files = site.files || {};
  if (placeholders && !files['src/components/ContactForm.jsx']) files = { ...files, 'src/components/ContactForm.jsx': FORM_PLACEHOLDER };
  const key = `${site.id}:${filesHash(files)}:${audit ? 1 : 0}`;
  if (cache.has(key)) return cache.get(key);
  const publicBase = `/preview/${site.id}/public/`;
  const define = {
    'import.meta.env.BASE_URL': JSON.stringify(publicBase),
    'import.meta.env.VITE_CONTACT_ENDPOINT': JSON.stringify(`/api/sites/${site.id}/messages?source=preview`),
  };
  const js = await bundle(files, define);
  if (js.errors) {
    const result = { ok: false, errors: js.errors, html: ERROR_VIEW(js.errors.map((e) => `${e.file || ''}${e.line ? `:${e.line}` : ''} ${e.text}`).join('\n')) };
    return result;
  }
  let css;
  try {
    css = await compileCss(files);
  } catch (err) {
    return { ok: false, errors: [{ file: 'src/index.css', text: err.message }], html: ERROR_VIEW(err.message) };
  }
  const fonts = site.design?.fonts ? `<link rel="stylesheet" href="${googleFontsHref(site.design.fonts)}" />` : '';
  const title = String(site.name || 'Preview').replace(/</g, '&lt;');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
${fonts}
<style>${css}</style>
${audit ? `<script>${AUDIT_SCRIPT}</script>` : ''}
</head><body><div id="root"></div>
<script>${js.code.replace(/<\/script/gi, '<\\/script')}</script>
</body></html>`;
  const result = { ok: true, html };
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  return result;
}
