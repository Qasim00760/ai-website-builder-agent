// Runs commands in a Vercel Sandbox: a private Linux microVM with its own disk, used when
// the app is hosted on Vercel, where the app's own functions cannot run terminal commands.
// Each site gets its own named, persistent sandbox, so installed packages and git history
// are still there the next time a command runs.
import { Sandbox } from '@vercel/sandbox';
import config from '../config.js';

const DIR = '/vercel/sandbox/site';

function credentials() {
  // On Vercel the SDK signs in with the project's OIDC token by itself.
  const { teamId, projectId, token } = config.sandbox;
  return teamId && projectId && token ? { teamId, projectId, token } : {};
}

async function open(site) {
  const params = { name: `wb-${site.slug}`.slice(0, 60), resources: { vcpus: 2 }, timeout: 15 * 60 * 1000, ...credentials() };
  try {
    // Singapore is the closest region to Pakistan.
    return await Sandbox.getOrCreate({ ...params, region: 'sin1' });
  } catch (err) {
    if (!/region/i.test(err.message)) throw err;
    return Sandbox.getOrCreate(params);
  }
}

export const sandboxRunner = {
  name: 'sandbox',
  label: 'a Vercel Sandbox',
  // A serverless function stops when it answers, so the request waits for the command.
  awaitInRequest: true,
  folder: (site) => `wb-${site.slug}:${DIR}`,
  // The sandbox is not on this machine, so its state is recorded after each command.
  state: (site) => ({ exists: Boolean(site.runner_state?.exists), git: Boolean(site.runner_state?.git), installed: Boolean(site.runner_state?.installed), built: Boolean(site.runner_state?.built) }),
  async sync(site) {
    const sbx = await open(site);
    const files = Object.entries(site.files || {}).map(([rel, entry]) => ({
      path: `${DIR}/${rel}`,
      content: typeof entry === 'string' ? Buffer.from(entry) : Buffer.from(entry.base64, 'base64'),
    }));
    await sbx.writeFiles(files);
  },
  async run(site, argv, { env, onOutput, timeoutMs }) {
    const sbx = await open(site);
    const [cmd, ...args] = argv;
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const running = await sbx.runCommand({ cmd, args, cwd: DIR, env, detached: true, signal });
      for await (const line of running.logs({ signal })) onOutput(line.data);
      const finished = await running.wait({ signal });
      return finished.exitCode ?? 1;
    } catch (err) {
      onOutput(`\n${signal.aborted ? `Stopped after ${Math.round(timeoutMs / 1000)} seconds.` : err.message}\n`);
      return 1;
    }
  },
  async readFiles(site, paths) {
    const sbx = await open(site);
    const out = {};
    for (const rel of paths) {
      const buf = await sbx.readFileToBuffer({ path: `${DIR}/${rel}` }).catch(() => null);
      if (buf) out[rel] = buf;
    }
    return out;
  },
};
