// HTTP API and static hosting for the web app.
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import JSZip from 'jszip';
import config, { connectionStatus } from './lib/config.js';
import { sites, versions, commands, messages } from './lib/store.js';
import { aiReady } from './lib/llm.js';
import { photosReady } from './lib/providers/photos.js';
import { buildPreview, filesHash } from './lib/preview.js';
import { allowAndRun, deny, RISK, folderState, runnerInfo } from './agents/execution.js';
import { runner } from './lib/runners/index.js';
import { TONES } from './agents/shared.js';
import { createSite, advance, retry, requestChange, approveStage, requestBuild, requestDeploy, requestRestore, requestClean, STEP_LABELS } from './pipeline.js';
import { log } from './lib/log.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (status, message) => Object.assign(new Error(message), { status });

/* ---------- Who is asking ---------- */

function isOwner(req) {
  if (!config.adminPassword) return true; // Running locally with no password: the person at the computer owns it.
  const given = String(req.get('x-owner-key') || '');
  const a = Buffer.from(given);
  const b = Buffer.from(config.adminPassword);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const visitorOf = (req) => String(req.get('x-visitor') || '').slice(0, 64) || null;

async function loadSite(req, { write = false } = {}) {
  const site = await sites.get(req.params.id);
  if (!site) throw fail(404, 'Site not found');
  const mine = isOwner(req) || (site.visitor && site.visitor === visitorOf(req));
  if (!mine && !(site.featured && !write)) throw fail(403, 'This site belongs to someone else.');
  return { site, mine };
}

/* ---------- Public: inbox for live sites and the preview form ---------- */

const cors = (req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'Content-Type, X-Site-Key');
  res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
};

function cleanFields(body) {
  const fields = body && typeof body === 'object' ? body.fields || body : {};
  const out = {};
  for (const [k, v] of Object.entries(fields).slice(0, 12)) {
    if (k === 'website' || typeof v !== 'string') continue;
    out[String(k).slice(0, 30)] = v.slice(0, 2000);
  }
  return out;
}

// Messages from a published site. The site's function signs them with its key.
app.options('/api/inbox/:id', cors);
app.post('/api/inbox/:id', cors, express.json({ limit: '32kb' }), wrap(async (req, res) => {
  const site = await sites.get(req.params.id);
  const key = String(req.get('x-site-key') || '');
  if (!site || !site.inbox_key || key.length !== site.inbox_key.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(site.inbox_key))) {
    throw fail(401, 'Unknown site');
  }
  if ((await messages.countSince(site.id, new Date(Date.now() - 3600_000).toISOString())) > 60) throw fail(429, 'Too many messages');
  const fields = cleanFields(req.body);
  if (!Object.keys(fields).length) throw fail(400, 'Empty message');
  await messages.add({ site_id: site.id, fields, source: 'live' });
  res.json({ ok: true });
}));

// Messages sent from the preview, so the owner can test the form before publishing.
app.options('/api/sites/:id/messages', cors);
app.post('/api/sites/:id/messages', cors, express.json({ limit: '32kb' }), wrap(async (req, res) => {
  const site = await sites.get(req.params.id);
  if (!site) throw fail(404, 'Site not found');
  if (req.body?.website) return res.json({ ok: true });
  if ((await messages.countSince(site.id, new Date(Date.now() - 3600_000).toISOString())) > 30) throw fail(429, 'Too many test messages. Try again later.');
  const fields = cleanFields(req.body);
  const required = (site.form?.fields || []).filter((f) => f.required && !fields[f.name]);
  if (required.length) throw fail(400, `Please fill in "${required[0].label}".`);
  await messages.add({ site_id: site.id, fields, source: 'preview' });
  res.json({ ok: true });
}));

/* ---------- Preview pages ---------- */

// Generated code runs in a sandbox: it cannot read this app's storage even if the page is opened directly.
const SANDBOX = "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox";

app.get('/preview/:id/public/:file', wrap(async (req, res) => {
  const site = await sites.get(req.params.id);
  const entry = site?.files?.[`public/${req.params.file}`];
  if (!entry) return res.sendStatus(404);
  const ext = path.extname(req.params.file).toLowerCase();
  const type = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[ext] || 'application/octet-stream';
  res.set('Content-Type', type).set('Content-Security-Policy', SANDBOX).set('Cache-Control', 'public, max-age=300');
  res.send(typeof entry === 'string' ? entry : Buffer.from(entry.base64, 'base64'));
}));

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };

// The production build, as the execution agent built it.
app.get('/preview/:id/dist/*rest', wrap(async (req, res) => {
  const site = { id: req.params.id, dist: await sites.getDist(req.params.id) };
  const rel = (req.params.rest || []).join('/') || 'index.html';
  const entry = site.dist?.[rel];
  if (!entry) return res.status(404).type('text').send('Build the page first.');
  let body = Buffer.from(entry.base64, 'base64');
  if (rel === 'index.html') {
    // The build expects to live at the site root; point its links at this folder.
    body = Buffer.from(body.toString('utf8').replace(/(src|href)="\/(?!\/)/g, `$1="/preview/${site.id}/dist/`));
  } else if (rel.endsWith('.js')) {
    // Here there is no /api/contact, so the form sends test messages to the Inbox, as in the live preview.
    body = Buffer.from(body.toString('utf8').replace(/(["'`])\/api\/contact\1/g, JSON.stringify(`/api/sites/${site.id}/messages?source=preview`)));
  }
  // The sandbox gives the page an opaque origin, so Vite's crossorigin module script needs this header to load.
  res.set('Content-Security-Policy', SANDBOX).set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'no-store')
    .type(TYPES[path.extname(rel)] || 'application/octet-stream').send(body);
}));

app.get('/preview/:id', wrap(async (req, res) => {
  const site = await sites.get(req.params.id);
  if (!site) return res.status(404).send('Not found');
  if (!site.files?.['src/App.jsx']) return res.type('html').send('<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;color:#6b7280;display:grid;place-items:center;height:100vh;margin:0">The page appears here once the design agent has written it.</body>');
  const { html } = await buildPreview(site, { audit: req.query.audit === '1', placeholders: true });
  res.set('Content-Security-Policy', SANDBOX).set('Cache-Control', 'no-store').type('html').send(html);
}));

/* ---------- App API ---------- */

app.use('/api', express.json({ limit: '2mb' }));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, ai: aiReady(), photos: photosReady(), connections: connectionStatus() });
});

app.get('/api/session', (req, res) => {
  res.json({ owner: isOwner(req), passwordSet: Boolean(config.adminPassword), canDeploy: Boolean(config.deploy.vercelToken), runner: runnerInfo(), tones: TONES, risk: RISK, steps: STEP_LABELS });
});

app.get('/api/sites', wrap(async (req, res) => {
  const owner = isOwner(req);
  const visitor = visitorOf(req);
  const mine = owner ? await sites.list({}) : visitor ? await sites.list({ visitor }) : [];
  const featured = await sites.list({ featured: true });
  res.json({ sites: mine, featured: featured.filter((f) => !mine.some((m) => m.id === f.id)) });
}));

function validateIntake(body) {
  const s = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const intake = {
    name: s(body.name, 60),
    description: s(body.description, 1200),
    tone: (Array.isArray(body.tone) ? body.tone : []).filter((t) => TONES.includes(t)).slice(0, 3),
    location: s(body.location, 120),
    extra: s(body.extra, 2000),
    brandColors: (Array.isArray(body.brandColors) ? body.brandColors : []).map((c) => s(c, 7)).filter((c) => /^#[0-9a-fA-F]{6}$/.test(c)).slice(0, 2),
    contact: { email: s(body.contact?.email, 120), phone: s(body.contact?.phone, 40), address: s(body.contact?.address, 200), hours: s(body.contact?.hours, 160) },
  };
  if (intake.name.length < 2) throw fail(400, 'Add the business name.');
  if (intake.description.length < 20) throw fail(400, 'Describe what the business does in a sentence or two.');
  if (body.logo?.dataUrl) {
    const m = String(body.logo.dataUrl).match(/^data:image\/(png|jpeg|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw fail(400, 'The logo must be a PNG, JPG, WebP or SVG image.');
    const base64 = m[2];
    if (base64.length > 1_400_000) throw fail(400, 'The logo must be smaller than 1 MB.');
    const ext = { png: 'png', jpeg: 'jpg', webp: 'webp', 'svg+xml': 'svg' }[m[1]];
    if (ext === 'svg' && /<script|on\w+=/i.test(Buffer.from(base64, 'base64').toString('utf8'))) throw fail(400, 'That SVG contains scripts and cannot be used.');
    intake.logo = { file: `logo.${ext}`, base64 };
  }
  return intake;
}

app.post('/api/sites', wrap(async (req, res) => {
  if (!aiReady()) throw fail(503, 'No language model key is set on the server.');
  const visitor = visitorOf(req);
  const owner = isOwner(req);
  if (!visitor && !owner) throw fail(400, 'Missing visitor id');
  const intake = validateIntake(req.body || {});
  if (!owner) {
    const since = new Date(Date.now() - 86400_000).toISOString();
    if ((await sites.countSince({ visitor }, since)) >= config.limits.sitesPerVisitorPerDay) throw fail(429, `You can build ${config.limits.sitesPerVisitorPerDay} sites a day on this demo. Try again tomorrow.`);
    if ((await sites.countSince({}, since)) >= config.limits.sitesPerDay) throw fail(429, 'The demo has reached its daily limit. Try again tomorrow.');
  }
  const site = await createSite({ intake, visitor });
  res.status(201).json({ id: site.id });
}));

async function fullSite(site, mine) {
  const [cmds, vers] = await Promise.all([commands.list(site.id), versions.list(site.id)]);
  const { inbox_key: _k, lease_until: _l, ...rest } = site;
  const hash = filesHash(site.files || {});
  // A stage approved earlier is marked as changed when the files moved on since.
  const stages = Object.fromEntries(Object.entries(site.stages || {}).map(([k, v]) => [k, { ...v, changed: v.files_hash !== hash }]));
  return { ...rest, has_dist: Boolean(site.built_hash && site.runner_state?.built), stages, built_current: Boolean(site.built_hash && site.built_hash === hash), mine, folder: folderState(site), commands: cmds, versions: vers.map((v) => ({ ...v, restorable: Boolean(v.commit_hash && v.git_epoch === site.git_epoch) })) };
}

app.get('/api/sites/:id', wrap(async (req, res) => {
  const { site, mine } = await loadSite(req);
  res.json(await fullSite(site, mine));
}));

app.post('/api/sites/:id/advance', wrap(async (req, res) => {
  await loadSite(req, { write: true });
  const audits = Array.isArray(req.body?.audits) ? req.body.audits.slice(0, 3) : undefined;
  const out = await advance(req.params.id, { audits });
  res.json({ status: out.site.status, step: out.site.step, needAudit: Boolean(out.needAudit), busy: Boolean(out.busy) });
}));

app.post('/api/sites/:id/retry', wrap(async (req, res) => {
  await loadSite(req, { write: true });
  const site = await retry(req.params.id);
  res.json({ status: site.status });
}));

app.post('/api/sites/:id/changes', wrap(async (req, res) => {
  await loadSite(req, { write: true });
  const text = String(req.body?.text || '').trim().slice(0, 1000);
  if (text.length < 4) throw fail(400, 'Describe the change in a few words.');
  await requestChange(req.params.id, text);
  res.json({ ok: true });
}));

app.post('/api/sites/:id/approve', wrap(async (req, res) => {
  await loadSite(req, { write: true });
  const out = await approveStage(req.params.id, String(req.body?.stage));
  res.json({ ok: true, commandId: out.command.id });
}));

app.post('/api/sites/:id/build', wrap(async (req, res) => {
  await loadSite(req, { write: true });
  const cmd = await requestBuild(req.params.id);
  res.json({ commandId: cmd.id });
}));

app.post('/api/sites/:id/clean', wrap(async (req, res) => {
  await loadSite(req, { write: true });
  const cmd = await requestClean(req.params.id);
  res.json({ commandId: cmd.id });
}));

app.post('/api/sites/:id/deploy', wrap(async (req, res) => {
  await loadSite(req, { write: true });
  if (!isOwner(req)) throw fail(403, 'Only the owner of this app can publish sites, because they go online under the owner\'s Vercel account.');
  const cmd = await requestDeploy(req.params.id);
  res.json({ commandId: cmd.id });
}));

app.post('/api/sites/:id/restore', wrap(async (req, res) => {
  await loadSite(req, { write: true });
  const cmd = await requestRestore(req.params.id, String(req.body?.versionId));
  res.json({ commandId: cmd.id });
}));

async function commandAccess(req) {
  const cmd = await commands.get(req.params.id);
  if (!cmd) throw fail(404, 'Request not found');
  req.params.id = cmd.site_id;
  await loadSite(req, { write: true });
  if (cmd.kind === 'deploy' && !isOwner(req)) throw fail(403, 'Only the owner of this app can allow publishing.');
  return cmd;
}

// The user's answer to a command request. Allow is the only way a command ever runs.
app.post('/api/commands/:id/allow', wrap(async (req, res) => {
  const id = req.params.id;
  await commandAccess(req);
  const { command, finished } = await allowAndRun(id);
  // On Vercel the function must stay alive until the command ends; elsewhere it runs in the background.
  res.json(runner().awaitInRequest ? await finished : command);
}));

app.post('/api/commands/:id/deny', wrap(async (req, res) => {
  const id = req.params.id;
  await commandAccess(req);
  res.json(await deny(id));
}));

app.get('/api/sites/:id/messages', wrap(async (req, res) => {
  const { mine } = await loadSite(req);
  if (!mine) throw fail(403, 'Only the person who built this site can read its messages.');
  res.json({ messages: await messages.list(req.params.id) });
}));

app.get('/api/sites/:id/download', wrap(async (req, res) => {
  const { site } = await loadSite(req);
  const zip = new JSZip();
  for (const [p, entry] of Object.entries(site.files || {})) zip.file(`${site.slug}/${p}`, typeof entry === 'string' ? entry : Buffer.from(entry.base64, 'base64'));
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  res.set('Content-Disposition', `attachment; filename="${site.slug}.zip"`).type('application/zip').send(buf);
}));

app.patch('/api/sites/:id', wrap(async (req, res) => {
  if (!isOwner(req)) throw fail(403, 'Owner only');
  await sites.update(req.params.id, { featured: Boolean(req.body?.featured) });
  res.json({ ok: true });
}));

app.delete('/api/sites/:id', wrap(async (req, res) => {
  const { mine } = await loadSite(req, { write: true });
  if (!mine) throw fail(403, 'Not your site');
  await sites.remove(req.params.id);
  res.json({ ok: true });
}));

/* ---------- Web app ---------- */

const dist = path.join(config.root, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get(/^\/(?!api|preview).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, req, res, next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
  if (status >= 500) log.error('request failed', { path: req.path, error: err.message });
  res.status(status).json({ error: status >= 500 && !err.status ? 'Something went wrong on the server.' : err.message });
});
