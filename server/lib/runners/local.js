// Runs commands on the computer this app runs on, in workspace/<site>. Used when you run
// the app yourself with npm run dev or npm start.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { siteDir, syncToDisk, folderState } from '../workspace.js';

const SAFE_ARG = /^[\w./:=@-]+$/;

function runStep(argv, cwd, env, onOutput, timeoutMs) {
  return new Promise((resolve) => {
    const [cmd, ...rest] = argv;
    const windows = process.platform === 'win32';
    // Windows needs a shell to start npm and npx; the arguments come from a fixed list and are quoted.
    const child = windows
      ? spawn([cmd, ...rest.map((a) => (SAFE_ARG.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`))].join(' '), { cwd, env, shell: true })
      : spawn(cmd, rest, { cwd, env });
    const timer = setTimeout(() => {
      onOutput(`\nStopped after ${Math.round(timeoutMs / 1000)} seconds.\n`);
      child.kill('SIGTERM');
    }, timeoutMs);
    child.stdout.on('data', (d) => onOutput(d.toString()));
    child.stderr.on('data', (d) => onOutput(d.toString()));
    child.on('error', (err) => {
      clearTimeout(timer);
      onOutput(`\n${err.message}\n`);
      resolve(1);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code ?? 1);
    });
  });
}

export const localRunner = {
  name: 'local',
  label: 'this computer',
  // A normal server keeps running after the response, so commands run in the background.
  awaitInRequest: false,
  folder: (site) => `workspace/${site.slug}`,
  state: (site) => folderState(site),
  async sync(site) {
    syncToDisk(site);
  },
  async run(site, argv, { env, onOutput, timeoutMs }) {
    return runStep(argv, siteDir(site), { ...process.env, ...env }, onOutput, timeoutMs);
  },
  async readFiles(site, paths) {
    const dir = siteDir(site);
    const out = {};
    for (const rel of paths) {
      const full = path.join(dir, rel);
      if (full.startsWith(dir + path.sep) && fs.existsSync(full) && fs.statSync(full).isFile()) out[rel] = fs.readFileSync(full);
    }
    return out;
  },
};
