// Moves a site through the build, one step per call. The browser calls advance() until the
// site is ready, so no single request runs for too long and a refresh never loses work.
//
// plan -> assets -> look -> code -> backend -> review -> (fix -> review)* -> ready
// A change request runs: change -> review -> ready
import crypto from 'node:crypto';
import config from './lib/config.js';
import { sites, versions } from './lib/store.js';
import { buildPreview, filesHash } from './lib/preview.js';
import { planPage, reviewSite, routeChange } from './agents/orchestrator.js';
import { prepareAssets, findPhoto, logoComponent, faviconSvg } from './agents/asset.js';
import { chooseLook, writeCode, applyFixes, lookFromCss, normalizeLook } from './agents/design.js';
import { designForm, formFiles } from './agents/backend.js';
import { request, onFinished, folderState } from './agents/execution.js';
import { baseFiles, siteConfigFile, readmeFile, themeCss } from './site-template/index.js';
import { kebab, repairImports } from './agents/shared.js';
import { log } from './lib/log.js';

export const STEP_LABELS = {
  plan: { agent: 'orchestrator', text: 'Planning the sections' },
  assets: { agent: 'asset', text: 'Finding photos, icons and a logo' },
  look: { agent: 'design', text: 'Choosing colors, fonts and layout' },
  code: { agent: 'design', text: 'Writing the React and Tailwind code' },
  backend: { agent: 'backend', text: 'Building the contact form' },
  review: { agent: 'orchestrator', text: 'Reviewing the page' },
  fix: { agent: 'orchestrator', text: 'Sending fixes to the agents' },
  change: { agent: 'orchestrator', text: 'Applying your change' },
};

const event = (agent, text, extra = {}) => ({ at: new Date().toISOString(), agent, text, ...extra });

export async function createSite({ intake, visitor }) {
  const id = crypto.randomUUID();
  const slug = `${kebab(intake.name) || 'site'}-${id.slice(0, 4)}`;
  const files = {};
  if (intake.logo) files[`public/${intake.logo.file}`] = { base64: intake.logo.base64 };
  const clean = { ...intake };
  if (clean.logo) clean.logo = { file: clean.logo.file };
  return sites.create({
    id,
    name: intake.name,
    slug,
    status: 'building',
    step: 'plan',
    intake: clean,
    files,
    events: [event('orchestrator', 'Business details received')],
    stages: {},
    models: {},
    review_rounds: 0,
    preview_rev: 0,
    inbox_key: crypto.randomBytes(18).toString('base64url'),
    seed: crypto.randomInt(0, 1000),
    visitor,
  });
}

/** Writes the files that come from the plan, the look and the assets. */
function assembleBase(site) {
  const files = { ...site.files };
  Object.assign(files, baseFiles({ name: site.name, slug: site.slug, design: site.design, description: site.plan.tagline || site.intake.description }));
  files['src/site.config.js'] = siteConfigFile({ intake: { ...site.intake, ...(site.intake.contact || {}) }, plan: site.plan, assets: site.assets });
  files['src/components/Logo.jsx'] = logoComponent({ name: site.name, logo: site.assets.logo, uploaded: site.assets.logo.uploaded });
  files['public/favicon.svg'] = faviconSvg(site.assets.logo.icon, site.design.palette.brand, site.design.palette.brandInk);
  files['README.md'] = readmeFile({ name: site.name, plan: site.plan });
  return files;
}

async function applyTasks(site, tasks, events) {
  let patch = {};
  const byAgent = (a) => tasks.filter((t) => t.agent === a);
  let current = site;

  const assetTasks = byAgent('asset');
  if (assetTasks.length) {
    const images = { ...current.assets.images };
    const used = new Set(Object.values(images).map((i) => i.id));
    for (const t of assetTasks) {
      const slot = Object.keys(images).find((s) => s === t.slot) || Object.keys(images).find((s) => new RegExp(`\\b${s}\\b`, 'i').test(`${t.instruction} ${t.problem || ''}`)) || 'hero';
      const query = String(t.photoSubject || current.assets.queries?.[slot] || t.instruction).slice(0, 60);
      const { photo } = await findPhoto({ slot, query, orientation: images[slot]?.width < images[slot]?.height ? 'portrait' : 'landscape', alt: t.photoSubject || images[slot]?.alt }, used, [current.design.palette.brand, current.design.palette.surfaceAlt]);
      images[slot] = photo;
      events.push(event('asset', `New photo for "${slot}": ${query}`));
    }
    const assets = { ...current.assets, images, queries: { ...current.assets.queries } };
    current = { ...current, assets };
    current.files = { ...current.files, 'src/site.config.js': siteConfigFile({ intake: { ...current.intake, ...(current.intake.contact || {}) }, plan: current.plan, assets }) };
    patch = { ...patch, assets, files: current.files };
  }

  const backendTasks = byAgent('backend');
  if (backendTasks.length) {
    const { spec, model } = await designForm({ brief: current.plan.briefs.backend, businessType: current.plan.businessType, intake: current.intake, instruction: backendTasks.map((t) => t.instruction).join(' '), previous: current.form });
    current = { ...current, form: spec, files: { ...current.files, ...formFiles(spec) } };
    patch = { ...patch, form: spec, files: current.files };
    events.push(event('backend', `Updated the contact form (${spec.fields.length} fields)`, { model }));
  }

  const designTasks = byAgent('design');
  if (designTasks.length) {
    const { files, model } = await applyFixes(current, designTasks);
    let design = current.design;
    const merged = { ...current.files, ...files };
    if (files['src/index.css']) {
      // Colors the agent picked are checked for contrast again, then written back as tokens.
      const read = lookFromCss(files['src/index.css'], design);
      design = { ...normalizeLook({ ...read, palette: read.palette, fonts: read.fonts, radius: design.radius, heroLayout: design.heroLayout, direction: design.direction, rationale: design.rationale, sectionStyle: design.sectionStyle }, { brandColors: [read.palette.brand, read.palette.accent] }, current.seed) };
      merged['src/index.css'] = themeCss(design);
      Object.assign(merged, baseFiles({ name: current.name, slug: current.slug, design, description: current.plan.tagline || current.intake.description }), {
        'src/App.jsx': merged['src/App.jsx'],
        'src/index.css': merged['src/index.css'],
      });
      merged['public/favicon.svg'] = faviconSvg(current.assets.logo.icon, design.palette.brand, design.palette.brandInk);
    }
    current = { ...current, design, files: merged };
    patch = { ...patch, design, files: merged };
    events.push(event('design', `Changed ${Object.keys(files).length} file${Object.keys(files).length === 1 ? '' : 's'}: ${Object.keys(files).map((f) => f.split('/').pop()).join(', ')}`, { model }));
  }
  return patch;
}

/**
 * Runs the next step of a site's build.
 * @param {string} id
 * @param {{audits?: object[]}} input audits come from the preview, measured in the browser.
 */
export async function advance(id, { audits } = {}) {
  let site = await sites.get(id);
  if (!site) throw Object.assign(new Error('Site not found'), { status: 404 });
  if (site.status !== 'building') return { site };
  if (!(await sites.lease(id, 300_000))) return { site, busy: true };
  const events = [...(site.events || [])];
  const models = { ...(site.models || {}) };
  let patch = {};
  try {
    switch (site.step) {
      case 'plan': {
        const { plan, model } = await planPage(site.intake);
        models.orchestrator = model;
        events.push(event('orchestrator', `Planned ${plan.sections.length} sections: ${plan.sections.map((s) => s.title).join(', ')}`, { model }));
        patch = { plan, step: 'assets' };
        break;
      }
      case 'assets': {
        const owner = (site.intake.brandColors || []).filter(Boolean);
        const { assets, model } = await prepareAssets({
          brief: { ...site.plan.briefs.asset, businessType: site.plan.briefs.asset.businessType || site.plan.businessType },
          name: site.name,
          colors: [owner[0] || '#475569', owner[1] || '#e2e8f0'],
          uploadedLogo: site.intake.logo?.file || null,
        });
        models.asset = model;
        const photoCount = Object.values(assets.images).filter((i) => i.source !== 'Placeholder').length;
        events.push(event('asset', `Found ${photoCount} of ${Object.keys(assets.images).length} photos, picked icons and ${assets.logo.uploaded ? 'used the uploaded logo' : `made a logo mark with the ${assets.logo.icon} icon`}`, { model }));
        for (const note of assets.notes) events.push(event('asset', note, { tone: 'warn' }));
        patch = { assets, step: 'look' };
        break;
      }
      case 'look': {
        const { design, model } = await chooseLook({ intake: site.intake, plan: site.plan, seed: site.seed });
        models.design = model;
        events.push(event('design', `Chose "${design.direction}": ${design.fonts.display} and ${design.fonts.body}, ${design.heroLayout} hero`, { model }));
        patch = { design, step: 'code' };
        break;
      }
      case 'code': {
        const { files, model } = await writeCode(site);
        models.design = model;
        const merged = { ...assembleBase(site), ...files };
        events.push(event('design', `Wrote ${Object.keys(files).length} component files`, { model }));
        patch = { files: merged, step: 'backend' };
        break;
      }
      case 'backend': {
        const { spec, model } = await designForm({ brief: site.plan.briefs.backend, businessType: site.plan.businessType, intake: site.intake });
        models.backend = model;
        events.push(event('backend', `Built the contact form (${spec.fields.map((f) => f.label).join(', ')}) and the /api/contact function`, { model }));
        patch = { form: spec, files: { ...site.files, ...formFiles(spec) }, step: 'review' };
        break;
      }
      case 'review': {
        const repaired = repairImports(site.files);
        if (repaired.fixed.length) {
          site = await sites.update(id, { files: repaired.files, preview_rev: (site.preview_rev || 0) + 1 });
          events.push(event('orchestrator', `Corrected ${repaired.fixed.length} import path${repaired.fixed.length === 1 ? '' : 's'} before the review`, { issues: repaired.fixed }));
        }
        const preview = await buildPreview(site);
        if (preview.ok && !audits) {
          await sites.release(id);
          return { site, needAudit: true };
        }
        // The model judges the page once per build or change, as soon as the code compiles.
        const review = await reviewSite(site, { compileErrors: preview.errors || [], audits: audits || [], useModel: !site.model_reviewed });
        if (review.model) models.orchestrator = review.model;
        const canFix = (site.review_rounds || 0) < config.limits.reviewRounds;
        events.push(
          event(
            'orchestrator',
            review.verdict === 'pass'
              ? `Review passed${review.score ? ` (${review.score}/10)` : ''}: ${review.passed.join(', ')}`
              : `Review found ${review.issues.length} problem${review.issues.length === 1 ? '' : 's'}${canFix ? ', sending fixes' : ''}`,
            { model: review.model, issues: review.issues.map((i) => `${i.agent}: ${i.problem}`) },
          ),
        );
        const record = { ...review, round: (site.review_rounds || 0) + 1, at: new Date().toISOString() };
        const reviewed = site.model_reviewed || Boolean(review.model);
        if (review.verdict === 'fix' && canFix) patch = { review: record, pending_fixes: review.issues, step: 'fix', model_reviewed: reviewed };
        else patch = { review: record, pending_fixes: [], step: 'ready', status: 'ready', model_reviewed: reviewed, preview_rev: (site.preview_rev || 0) + 1 };
        break;
      }
      case 'fix': {
        const tasks = site.pending_fixes || [];
        patch = await applyTasks(site, tasks, events);
        patch = { ...patch, pending_fixes: [], review_rounds: (site.review_rounds || 0) + 1, step: 'review' };
        break;
      }
      case 'change': {
        const { summary, tasks, model } = await routeChange(site, site.change_request.text);
        models.orchestrator = model;
        events.push(event('orchestrator', `Your change: ${summary}`, { model, issues: tasks.map((t) => `${t.agent}: ${t.instruction}`) }));
        patch = await applyTasks(site, tasks, events);
        patch = { ...patch, change_request: { ...site.change_request, summary, tasks, done: true }, review_rounds: Math.max(0, config.limits.reviewRounds - 1), model_reviewed: false, step: 'review' };
        break;
      }
      default:
        patch = { status: 'ready', step: 'ready' };
    }
    if (patch.files && patch.preview_rev === undefined) patch.preview_rev = (site.preview_rev || 0) + 1;
    const updated = await sites.update(id, { ...patch, events: events.slice(-80), models, error: null, lease_until: null });
    return { site: updated };
  } catch (err) {
    log.error('step failed', { id, step: site.step, error: err.message });
    const label = STEP_LABELS[site.step]?.text || site.step;
    events.push(event(STEP_LABELS[site.step]?.agent || 'orchestrator', `${label} failed: ${err.message}`, { tone: 'error' }));
    // A rate limit or a passing error can be retried from the same step.
    const updated = await sites.update(id, { events: events.slice(-80), error: err.message, status: 'failed', lease_until: null });
    return { site: updated };
  }
}

export async function retry(id) {
  const site = await sites.get(id);
  if (site.status !== 'failed') return site;
  return sites.update(id, { status: 'building', error: null, lease_until: null });
}

export async function requestChange(id, text) {
  const site = await sites.get(id);
  if (site.status === 'building') throw Object.assign(new Error('The agents are still working. Try again when they finish.'), { status: 409 });
  const events = [...(site.events || []), event('owner', `Change requested: ${text}`)];
  return sites.update(id, { status: 'building', step: 'change', change_request: { text, at: new Date().toISOString() }, events: events.slice(-80), error: null });
}

/* ---------- Approvals and commands ---------- */

const STAGE_NAMES = { design: 'Design approved', backend: 'Contact form approved' };

/** The owner approves a stage. The version is saved, and the agent asks to commit it with git. */
export async function approveStage(id, stage) {
  if (!STAGE_NAMES[stage]) throw Object.assign(new Error('Unknown stage'), { status: 400 });
  const site = await sites.get(id);
  if (site.status !== 'ready') throw Object.assign(new Error('Wait until the agents finish before approving.'), { status: 409 });
  const version = await versions.add({ site_id: id, label: STAGE_NAMES[stage], stage, files: site.files, files_hash: filesHash(site.files) });
  const stages = { ...(site.stages || {}), [stage]: { approved: true, at: new Date().toISOString(), version_id: version.id, files_hash: filesHash(site.files) } };
  const events = [...(site.events || []), event('owner', `${STAGE_NAMES[stage]}`)];
  const updated = await sites.update(id, { stages, events: events.slice(-80) });
  const state = folderState(updated);
  const hasHistory = state.git && updated.git_epoch;
  const cmd = await request(updated, {
    kind: hasHistory ? 'commit' : 'git-init',
    requestedBy: stage === 'design' ? 'design' : 'backend',
    reason: `The ${stage === 'design' ? 'design' : 'contact form'} was approved, so it should be saved as a version you can return to.`,
    args: { message: STAGE_NAMES[stage], versionId: version.id },
  });
  return { site: updated, command: cmd };
}

export async function requestBuild(id) {
  const site = await sites.get(id);
  const state = folderState(site);
  if (!state.installed) {
    return request(site, {
      kind: 'install',
      requestedBy: 'design',
      reason: 'The page uses React, Lucide icons, Vite and Tailwind CSS, which must be installed before it can be built.',
      followUp: { kind: 'build', requestedBy: 'design', reason: 'Packages are installed. Building checks the page compiles for production and creates the files to publish.' },
    });
  }
  return request(site, { kind: 'build', requestedBy: 'design', reason: 'Builds the production version so you can check it before it goes online.' });
}

export async function requestClean(id) {
  const site = await sites.get(id);
  return request(site, { kind: 'clean', requestedBy: 'design', reason: 'Clears the old production build so the next build starts fresh.' });
}

export async function requestDeploy(id) {
  const site = await sites.get(id);
  if (!site.built_hash) throw Object.assign(new Error('Build the page first, so you know it compiles before it goes online.'), { status: 409 });
  if (!config.deploy.vercelToken) throw Object.assign(new Error('DEPLOY_TOKEN is not set on the server, so the site cannot be published yet.'), { status: 409 });
  return request(site, {
    kind: 'deploy',
    requestedBy: 'orchestrator',
    reason: 'You approved the page. Publishing it gives you a live link to share.',
    args: { slug: site.slug, inboxUrl: config.publicUrl ? `${config.publicUrl}/api/inbox/${site.id}` : '', siteKey: site.inbox_key },
  });
}

export async function requestRestore(id, versionId) {
  const site = await sites.get(id);
  const version = await versions.get(versionId);
  if (!version || version.site_id !== id) throw Object.assign(new Error('Version not found'), { status: 404 });
  if (!version.commit_hash || version.git_epoch !== site.git_epoch || !folderState(site).git) {
    throw Object.assign(new Error('This version is not in the project folder on this server, so git cannot restore it.'), { status: 409 });
  }
  return request(site, { kind: 'restore', requestedBy: 'orchestrator', reason: 'You asked to go back to this version.', args: { hash: version.commit_hash, label: version.label } });
}

/* ---------- What happens after a command finishes ---------- */

const commitHash = (output) => (String(output).match(/\[[^\]\n]*?\b([0-9a-f]{7,40})\]/) || [])[1] || null;

async function recordCommit({ command, site, output, ok }) {
  if (!ok) return;
  const patch = {};
  if (command.kind === 'git-init') patch.git_epoch = crypto.randomBytes(6).toString('hex');
  const epoch = patch.git_epoch || site.git_epoch;
  if (command.args?.versionId) await versions.update(command.args.versionId, { commit_hash: commitHash(output), git_epoch: epoch });
  const events = [...(site.events || []), event('execution', `Saved version "${command.args?.message}"${commitHash(output) ? ` (${commitHash(output)})` : ''}`)];
  await sites.update(site.id, { ...patch, events: events.slice(-80) });
}
onFinished('git-init', recordCommit);
onFinished('commit', recordCommit);

// The production build is copied into the app, so it can be previewed without the project folder.
async function collectDist(site, r) {
  const index = (await r.readFiles(site, ['dist/index.html']))['dist/index.html'];
  if (!index) return null;
  const html = index.toString('utf8');
  const refs = [...new Set([...html.matchAll(/(?:src|href)="\/([^"#?]+)"/g)].map((m) => m[1]))].filter((p) => !p.includes('..')).slice(0, 30);
  const files = await r.readFiles(site, refs.map((p) => `dist/${p}`));
  const dist = { 'index.html': { base64: index.toString('base64') } };
  let size = index.length;
  for (const [p, buf] of Object.entries(files)) {
    size += buf.length;
    if (size > 4_000_000) break;
    dist[p.replace(/^dist\//, '')] = { base64: buf.toString('base64') };
  }
  return dist;
}

onFinished('build', async ({ site, ok, runner: r }) => {
  const dist = ok ? await collectDist(site, r).catch(() => null) : null;
  const events = [...(site.events || []), event('execution', ok ? 'Production build finished' : 'Production build failed', { tone: ok ? undefined : 'error' })];
  await sites.update(site.id, {
    built_hash: ok ? filesHash(site.files) : site.built_hash,
    built_at: ok ? new Date().toISOString() : site.built_at,
    ...(dist ? { dist } : {}),
    events: events.slice(-80),
  });
});

onFinished('clean', async ({ site, ok }) => {
  if (ok) await sites.update(site.id, { built_hash: null, dist: null });
});

onFinished('deploy', async ({ site, output, ok }) => {
  const urls = [...String(output).matchAll(/https:\/\/[a-z0-9.-]+\.vercel\.app/gi)].map((m) => m[0]);
  const aliased = (String(output).match(/Aliased:?\s*(https:\/\/[a-z0-9.-]+\.vercel\.app)/i) || [])[1];
  // The short production address is the one without the deployment hash.
  const url = aliased || urls.sort((a, b) => a.length - b.length)[0] || null;
  const events = [...(site.events || []), event('execution', ok && url ? `Live at ${url}` : 'Publishing failed', { tone: ok ? undefined : 'error' })];
  const deployments = [...(site.deployments || []), { at: new Date().toISOString(), ok, url }].slice(-10);
  await sites.update(site.id, { live_url: ok && url ? url : site.live_url, deployments, events: events.slice(-80) });
});

onFinished('restore', async ({ site, ok }) => {
  const events = [...(site.events || []), event('execution', ok ? 'Went back to the saved version' : 'Could not restore the version', { tone: ok ? undefined : 'error' })];
  await sites.update(site.id, { events: events.slice(-80) });
});
