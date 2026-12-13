// Execution agent: the only part of the system that runs commands on this computer.
//
// Other agents never run anything. They call request(), which saves a command request
// with the exact command, a plain-language explanation and a risk level. The request runs
// only when the user presses Allow, through allowAndRun(), and each request runs once.
// The agent works from a fixed list of known commands instead of a language model,
// because what matters here is being reliable and consistent every single time.
import config from '../lib/config.js';
import { commands, sites } from '../lib/store.js';
import { runner } from '../lib/runners/index.js';
import { log } from '../lib/log.js';

export const RISK = {
  write: { label: 'Writes files', note: 'Adds or updates files inside this project folder only.' },
  overwrite: { label: 'Risky: overwrites files', note: 'Replaces the current source files. Changes made since that version are lost.' },
  delete: { label: 'Risky: deletes files', note: 'Deletes a folder inside the project.' },
  online: { label: 'Publishes online', note: 'Uploads the project and makes it public on the internet.' },
};

// A secret is never stored in a request. The step keeps a marker, the real value is added
// only at run time, and the command shown to the user hides it.
const SECRET = (name) => ({ secret: name });

const safeMessage = (text) => String(text || 'Update').replace(/[^\w .,:()-]/g, '').slice(0, 72) || 'Update';

export const CATALOG = {
  'git-init': {
    title: 'Start version history',
    explain: (a) =>
      `Creates a git repository in the project folder and saves the current files as the first version, named "${safeMessage(a.message)}". You can return to this version later.`,
    risk: 'write',
    steps: (a) => [
      ['git', 'init', '-b', 'main'],
      ['git', 'config', 'user.name', 'Website Builder Agent'],
      ['git', 'config', 'user.email', 'builder@localhost'],
      ['git', 'add', '-A'],
      ['git', 'commit', '-m', safeMessage(a.message)],
    ],
    timeout: 60,
  },
  commit: {
    title: 'Save a version',
    explain: (a) => `Saves the current files as a new version named "${safeMessage(a.message)}". Nothing on the page changes.`,
    risk: 'write',
    steps: (a) => [
      ['git', 'add', '-A'],
      ['git', 'commit', '--allow-empty', '-m', safeMessage(a.message)],
    ],
    timeout: 60,
  },
  install: {
    title: 'Install packages',
    explain: () =>
      'Downloads the packages the page needs (React, Lucide icons, Vite and Tailwind CSS) from the npm registry into the node_modules folder. It can take a minute.',
    risk: 'write',
    steps: () => [['npm', 'install', '--no-audit', '--no-fund']],
    timeout: 420,
  },
  build: {
    title: 'Build the page',
    explain: () => 'Builds the production version of the page into the dist folder and checks that the code compiles. The source files are not changed.',
    risk: 'write',
    steps: () => [['npm', 'run', 'build']],
    timeout: 240,
  },
  clean: {
    title: 'Remove the old build',
    explain: () => 'Deletes the dist folder that holds the last production build. Source files are not touched, and the next build creates the folder again.',
    risk: 'delete',
    steps: () => [['npm', 'run', 'clean']],
    timeout: 60,
  },
  restore: {
    title: 'Go back to a saved version',
    explain: (a) =>
      `Replaces the source files with the saved version "${safeMessage(a.label)}". Any change made after that version is lost unless it was saved as a version too.`,
    risk: 'overwrite',
    steps: (a) => [['git', 'checkout', String(a.hash).replace(/[^0-9a-f]/gi, ''), '--', '.']],
    timeout: 60,
  },
  deploy: {
    title: 'Put the site online',
    explain: (a) =>
      `Uploads the project to Vercel, builds it there and publishes it at a public address${a.slug ? ` based on the name "${a.slug}"` : ''}. Anyone with the link can see it, and contact form messages will arrive in this app's inbox.`,
    risk: 'online',
    steps: (a) => {
      const step = ['npx', '--yes', 'vercel@69', 'deploy', '--prod', '--yes', '--token', SECRET('DEPLOY_TOKEN')];
      if (config.deploy.vercelScope) step.push('--scope', config.deploy.vercelScope);
      // Every site gets its own Vercel project. Without this, all sites share the folder name "site" and each publish replaces the last one.
      const project = String(a.slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
      if (project) step.push('--project', project, '--create-if-missing');
      if (a.inboxUrl) step.push('--env', `CONTACT_INBOX_URL=${a.inboxUrl}`, '--env', SECRET_ENV('CONTACT_SITE_KEY', a.siteKey));
      return [step];
    },
    timeout: 420,
  },
};

// An environment value that is secret but belongs to the site, not to the app.
function SECRET_ENV(name, value) {
  return { secretEnv: name, value };
}

const quote = (arg) => (/^[\w./:=@-]+$/.test(arg) ? arg : `"${arg.replace(/(["\\$`])/g, '\\$1')}"`);

/** The command exactly as it will run, with secrets hidden. */
export function displayCommand(steps) {
  return steps
    .map((step) =>
      step
        .map((arg) => {
          if (typeof arg === 'string') return quote(arg);
          if (arg.secret) return `$${arg.secret}`;
          if (arg.secretEnv) return `${arg.secretEnv}=********`;
          return '';
        })
        .join(' '),
    )
    .join(' && ');
}

function resolveArg(arg) {
  if (typeof arg === 'string') return arg;
  if (arg.secret) {
    const value = arg.secret === 'DEPLOY_TOKEN' ? config.deploy.vercelToken : '';
    if (!value) throw new Error(`${arg.secret} is not set on the server`);
    return value;
  }
  if (arg.secretEnv) return `${arg.secretEnv}=${arg.value}`;
  return '';
}

/**
 * Creates a command request. Nothing runs here.
 * @param {object} site
 * @param {{kind: string, requestedBy: string, reason: string, args?: object, followUp?: object}} req
 */
export async function request(site, { kind, requestedBy, reason, args = {}, followUp = null }) {
  const entry = CATALOG[kind];
  if (!entry) throw new Error(`Unknown command: ${kind}`);
  // One open request of the same kind at a time keeps the queue easy to read.
  const open = (await commands.list(site.id)).find((c) => c.kind === kind && c.status === 'pending');
  if (open) return open;
  const steps = entry.steps(args);
  return commands.add({
    site_id: site.id,
    kind,
    requested_by: requestedBy,
    title: entry.title,
    reason,
    explanation: entry.explain(args),
    risk: entry.risk,
    display: displayCommand(steps),
    steps,
    args,
    follow_up: followUp,
    folder: runner().folder(site),
  });
}

export async function deny(id) {
  const cmd = await commands.get(id);
  if (!cmd || cmd.status !== 'pending') throw Object.assign(new Error('This request is no longer waiting for an answer.'), { status: 409 });
  return commands.update(id, { status: 'denied', decided_at: new Date().toISOString() });
}

const hooks = new Map();
/** Lets other modules react when a command finishes (for example, to record a commit hash). */
export function onFinished(kind, fn) {
  hooks.set(kind, fn);
}

/**
 * Runs a request the user allowed. This is the only function in the project that starts a process.
 * It refuses anything that is not a pending request, so a request can never run twice.
 * @returns {Promise<{command: object, finished: Promise<object>}>}
 */
export async function allowAndRun(id) {
  const cmd = await commands.get(id);
  if (!cmd) throw Object.assign(new Error('Request not found'), { status: 404 });
  if (cmd.status !== 'pending') throw Object.assign(new Error('This request is no longer waiting for an answer.'), { status: 409 });
  const site = await sites.get(cmd.site_id);
  const started = await commands.update(id, { status: 'running', decided_at: new Date().toISOString(), started_at: new Date().toISOString(), output: '' });
  const finished = run(started, site).catch((err) => {
    log.error('command failed to run', { id, error: err.message });
    return commands.update(id, { status: 'failed', exit_code: 1, finished_at: new Date().toISOString(), output: `${started.output || ''}\n${err.message}` });
  });
  return { command: started, finished };
}

// What the command's process may see. The app's own keys are never passed on.
function childEnv() {
  const env = { VERCEL_TELEMETRY_DISABLED: '1', npm_config_update_notifier: 'false', npm_config_fund: 'false' };
  if (runner().name === 'local') {
    Object.assign(env, process.env, env);
    for (const key of ['GEMINI_API_KEY', 'GROQ_API_KEY', 'SUPABASE_SECRET_KEY', 'PEXELS_API_KEY', 'UNSPLASH_ACCESS_KEY', 'ADMIN_PASSWORD', 'DEPLOY_TOKEN', 'VERCEL_TOKEN', 'SANDBOX_TOKEN']) delete env[key];
  }
  return env;
}

async function run(cmd, site) {
  const r = runner();
  let output = '';
  let lastSave = 0;
  const save = async (force) => {
    if (!force && Date.now() - lastSave < 1500) return;
    lastSave = Date.now();
    await commands.update(cmd.id, { output: output.slice(-12000) });
  };
  const write = (text) => {
    // Hide the token if a tool ever prints it back.
    output += config.deploy.vercelToken ? String(text).split(config.deploy.vercelToken).join('********') : String(text);
    save(false).catch(() => {});
  };

  let code = 0;
  try {
    // Source files are written before every command, so the command works on the latest page.
    // Going back to a version is the exception: git writes the files then.
    if (cmd.kind !== 'restore') await r.sync(site);
    const timeoutMs = (CATALOG[cmd.kind].timeout || config.limits.commandTimeoutSeconds) * 1000;
    for (const step of cmd.steps) {
      write(`$ ${displayCommand([step])}\n`);
      code = await r.run(site, step.map(resolveArg), { env: childEnv(), onOutput: write, timeoutMs });
      if (code !== 0) break;
    }
  } catch (err) {
    write(`\n${err.message}\n`);
    code = 1;
  }
  await save(true);
  const status = code === 0 ? 'done' : 'failed';
  const finished = await commands.update(cmd.id, { status, exit_code: code, finished_at: new Date().toISOString() });
  try {
    let fresh = await sites.get(site.id);
    const state = { ...(fresh.runner_state || {}), exists: true };
    if (status === 'done') {
      if (cmd.kind === 'git-init') state.git = true;
      if (cmd.kind === 'install') state.installed = true;
      if (cmd.kind === 'build') state.built = true;
      if (cmd.kind === 'clean') state.built = false;
    }
    fresh = await sites.update(site.id, { runner_state: state });
    if (status === 'done' && cmd.kind === 'restore') {
      // Read the files git wrote back into the app, so the preview shows the restored version.
      const back = await r.readFiles(fresh, Object.keys(fresh.files || {}));
      const files = { ...fresh.files };
      for (const [rel, buf] of Object.entries(back)) files[rel] = typeof files[rel] === 'string' ? buf.toString('utf8') : { base64: buf.toString('base64') };
      fresh = await sites.update(site.id, { files, preview_rev: (fresh.preview_rev || 0) + 1 });
    }
    const hook = hooks.get(cmd.kind);
    if (hook) await hook({ command: finished, site: fresh, output, ok: status === 'done', runner: r });
    // A follow-up is only requested, never run: it waits for its own Allow.
    if (status === 'done' && cmd.follow_up) await request(await sites.get(site.id), cmd.follow_up);
  } catch (err) {
    log.error('after command', { id: cmd.id, error: err.message });
  }
  return commands.get(cmd.id);
}

export function folderState(site) {
  return runner().state(site);
}

export const runnerInfo = () => ({ name: runner().name, label: runner().label });
