// End to end test of the agent pipeline with a scripted model: plan, assets, design,
// backend, review with a fix round, preview build, approvals, and the command permission flow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-test-'));
process.env.WORKSPACE_DIR = path.join(tmp, 'workspace');
process.env.DATA_DIR = path.join(tmp, 'data');
for (const k of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'PEXELS_API_KEY', 'UNSPLASH_ACCESS_KEY', 'VERCEL_TOKEN', 'DEPLOY_TOKEN']) delete process.env[k];

const { setTestModel } = await import('../lib/llm.js');
const { useStore, fileStore, sites, commands, versions } = await import('../lib/store.js');
const { createSite, advance, approveStage, requestChange, requestBuild, requestClean, requestRestore } = await import('../pipeline.js');
const { allowAndRun, deny, CATALOG } = await import('../agents/execution.js');
const { buildPreview } = await import('../lib/preview.js');
const { checkSite } = await import('../lib/codecheck.js');
const { contrast } = await import('../lib/palette.js');
const { scriptedModel, SAMPLE_INTAKES } = await import('./fixtures.js');

useStore(fileStore(process.env.DATA_DIR));
const model = scriptedModel();
setTestModel(model);

const audit = (site, width) => ({ width, errors: [], sections: site.plan.sections.map((s) => s.id), overflow: [], brokenImages: [], empty: false });

async function runToEnd(id) {
  let audits;
  for (let i = 0; i < 20; i += 1) {
    const out = await advance(id, { audits });
    audits = undefined;
    if (out.needAudit) {
      audits = [audit(out.site, 1280), audit(out.site, 390)];
      continue;
    }
    if (out.site.status !== 'building') return out.site;
  }
  throw new Error('pipeline did not finish');
}

async function waitFor(id) {
  for (let i = 0; i < 600; i += 1) {
    const c = await commands.get(id);
    if (['done', 'failed'].includes(c.status)) return c;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('command did not finish');
}

const built = {};

test('builds three different businesses from description to reviewed page', async () => {
  for (const intake of SAMPLE_INTAKES) {
    const created = await createSite({ intake, visitor: 'v1' });
    const site = await runToEnd(created.id);
    assert.equal(site.status, 'ready', `${intake.name}: ${site.error}`);
    built[intake.name] = site;

    // Every planned section is in the code, and the review round fixed the broken icon.
    const check = checkSite({ files: site.files, plan: site.plan });
    assert.deepEqual(check.issues, [], `${intake.name}: ${JSON.stringify(check.issues)}`);
    assert.ok(!JSON.stringify(site.files).includes('ToothSparkle'));
    assert.ok(site.events.some((e) => /Review found/.test(e.text)), 'the first review sends fixes');
    assert.ok(site.events.some((e) => /Review passed/.test(e.text)));
    // The scripted reviewer raises one problem, on the first site only.
    if (intake === SAMPLE_INTAKES[0]) assert.ok(site.files['src/sections/Hero.jsx'].includes('Book your first visit'), 'the review fix reached the design agent');

    // Owner colors are kept, and text on every color is readable.
    if (intake.brandColors.length) assert.equal(site.design.palette.brand, intake.brandColors[0]);
    assert.ok(contrast(site.design.palette.brandInk, site.design.palette.brand) >= 4.5);
    assert.ok(contrast(site.design.palette.ink, site.design.palette.surface) >= 7);

    // The backend files exist and the form uses the agent's fields.
    for (const f of ['api/contact.js', 'server/contact/handler.js', 'server/contact/validate.js', 'server/contact/deliver.js', 'src/components/ContactForm.jsx']) assert.ok(site.files[f], f);
    assert.ok(site.files['src/components/ContactForm.jsx'].includes('cf-service'));

    // The preview compiles with the real bundler and Tailwind.
    const preview = await buildPreview(site);
    assert.ok(preview.ok, JSON.stringify(preview.errors));
    assert.ok(preview.html.includes('.bg-brand'), 'Tailwind classes compiled');
  }
  // Different businesses get different looks.
  const looks = Object.values(built).map((s) => `${s.design.palette.brand}|${s.design.fonts.display}`);
  assert.equal(new Set(looks).size, 3);
});

test('the contact form handler validates, blocks spam and delivers', async () => {
  const site = built['Harbor Family Dental'];
  const dir = path.join(tmp, 'handler');
  for (const f of ['server/contact/schema.js', 'server/contact/validate.js', 'server/contact/deliver.js', 'server/contact/handler.js']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), site.files[f]);
  }
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  const { handleContact } = await import(path.join(dir, 'server/contact/handler.js'));
  const received = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    received.push({ url, key: init.headers['X-Site-Key'], body: JSON.parse(init.body) });
    return { ok: true };
  };
  process.env.CONTACT_INBOX_URL = 'https://builder.example/api/inbox/x';
  process.env.CONTACT_SITE_KEY = 'k1';
  try {
    assert.equal((await handleContact({ method: 'GET', body: {} })).status, 405);
    assert.equal((await handleContact({ method: 'POST', body: { name: 'Ali', email: 'bad' }, ip: '1' })).status, 400);
    assert.equal((await handleContact({ method: 'POST', body: { name: 'Ali', email: 'ali@example.com', service: 'Laser' }, ip: '1' })).status, 400);
    const ok = await handleContact({ method: 'POST', body: JSON.stringify({ name: 'Ali', email: 'ali@example.com', service: 'Cleaning', message: 'Saturday works' }), ip: '2' });
    assert.equal(ok.status, 200);
    assert.equal(received.length, 1);
    assert.equal(received[0].key, 'k1');
    assert.equal(received[0].body.fields.service, 'Cleaning');
    const spam = await handleContact({ method: 'POST', body: { website: 'spam.example', name: 'x' }, ip: '3' });
    assert.equal(spam.status, 200);
    assert.equal(received.length, 1, 'the spam trap drops the message');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('commands wait for permission, run once, and record git versions', async () => {
  const site = built['Harbor Family Dental'];
  const dir = path.join(process.env.WORKSPACE_DIR, site.slug);
  const { command } = await approveStage(site.id, 'design');
  assert.equal(command.status, 'pending');
  assert.equal(command.kind, 'git-init');
  assert.equal(command.requested_by, 'design');
  assert.match(command.display, /^git init -b main && .* git commit -m "Design approved"$/);
  assert.ok(command.explanation.length > 20);
  // Nothing has touched the computer yet.
  assert.ok(!fs.existsSync(path.join(dir, '.git')));

  await allowAndRun(command.id);
  const done = await waitFor(command.id);
  assert.equal(done.status, 'done', done.output);
  assert.ok(fs.existsSync(path.join(dir, '.git')));
  await assert.rejects(allowAndRun(command.id), /no longer waiting/);

  const [version] = await versions.list(site.id);
  const fullVersion = await versions.get(version.id);
  assert.match(fullVersion.commit_hash, /^[0-9a-f]{7,40}$/);

  // A change request goes through the orchestrator to the right agent.
  await requestChange(site.id, 'Use warmer colors');
  const changed = await runToEnd(site.id);
  assert.equal(changed.status, 'ready');
  assert.equal(changed.design.palette.brand, '#b45309');
  assert.ok(changed.files['src/index.css'].includes('--color-brand: #b45309'));
  assert.ok(contrast(changed.design.palette.brandInk, '#b45309') >= 4.5);

  await requestChange(site.id, 'Add a preferred date field to the form');
  const withField = await runToEnd(site.id);
  assert.ok(withField.files['src/components/ContactForm.jsx'].includes('cf-preferredDay'));
  assert.ok(withField.files['server/contact/schema.js'].includes('preferredDay'));

  const second = await approveStage(site.id, 'backend');
  assert.equal(second.command.kind, 'commit');
  await allowAndRun(second.command.id);
  assert.equal((await waitFor(second.command.id)).status, 'done');

  // Going back is marked risky and restores the files from git.
  const restore = await requestRestore(site.id, version.id);
  assert.equal(restore.risk, 'overwrite');
  await allowAndRun(restore.id);
  assert.equal((await waitFor(restore.id)).status, 'done');
  const restored = await sites.get(site.id);
  assert.ok(!restored.files['src/components/ContactForm.jsx'].includes('cf-preferredDay'), 'the form is back to the design-approved version');
});

test('a denied command never runs and deleting is marked risky', async () => {
  const site = built['Ironside Strength Gym'];
  const clean = await requestClean(site.id);
  assert.equal(clean.risk, 'delete');
  assert.equal(CATALOG.deploy.risk, 'online');
  await deny(clean.id);
  await assert.rejects(allowAndRun(clean.id), /no longer waiting/);
  assert.equal((await commands.get(clean.id)).status, 'denied');
  assert.equal((await commands.get(clean.id)).output, undefined);

  const install = await requestBuild(site.id);
  assert.equal(install.kind, 'install');
  assert.equal(install.follow_up.kind, 'build');
  assert.equal(install.status, 'pending');
});

test('the real install and build pass for a generated site', { skip: !process.env.FULL_BUILD }, async () => {
  const site = await sites.get(built['Saffron Table'].id);
  const install = await requestBuild(site.id);
  await allowAndRun(install.id);
  const installed = await waitFor(install.id);
  assert.equal(installed.status, 'done', installed.output);
  const build = (await commands.list(site.id)).find((c) => c.kind === 'build' && c.status === 'pending');
  assert.ok(build, 'the build is requested after install, and waits for its own Allow');
  await allowAndRun(build.id);
  const finished = await waitFor(build.id);
  assert.equal(finished.status, 'done', finished.output);
  assert.ok(fs.existsSync(path.join(process.env.WORKSPACE_DIR, site.slug, 'dist', 'index.html')));
  const after = await sites.get(site.id);
  assert.ok(after.built_hash);
  const dist = await sites.getDist(site.id);
  assert.ok(dist['index.html'], 'the production build is copied into the app for its preview');
  assert.ok(Object.keys(dist).some((p) => p.endsWith('.js')));
  assert.ok(after.runner_state.installed && after.runner_state.built);
});
