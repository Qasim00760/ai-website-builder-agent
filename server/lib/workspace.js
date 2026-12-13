// The project folder for each site on this computer. The agents write source files here;
// only the execution agent runs commands in it, and only after the user allows them.
import fs from 'node:fs';
import path from 'node:path';
import config from './config.js';

const TRACKED = ['src', 'api', 'server', 'public', 'scripts'];
const ROOT_FILES = ['package.json', 'vite.config.js', 'index.html', '.gitignore', 'README.md'];

export function siteDir(site) {
  const dir = path.join(config.workspaceDir, site.slug);
  // Slugs are made by this app, but the check keeps any path inside the workspace folder.
  if (!dir.startsWith(config.workspaceDir + path.sep)) throw new Error('Invalid site folder');
  return dir;
}

function walk(dir, base, out) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.posix.join(base, entry.name);
    if (entry.isDirectory()) walk(full, rel, out);
    else out.push(rel);
  }
  return out;
}

const isBinary = (entry) => entry && typeof entry === 'object' && typeof entry.base64 === 'string';

/** Writes the site's current source files to its folder, so the folder matches what the agents made. */
export function syncToDisk(site) {
  const dir = siteDir(site);
  fs.mkdirSync(dir, { recursive: true });
  const files = site.files || {};
  for (const [rel, entry] of Object.entries(files)) {
    const full = path.join(dir, rel);
    if (!full.startsWith(dir + path.sep)) continue;
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const data = isBinary(entry) ? Buffer.from(entry.base64, 'base64') : String(entry);
    const current = fs.existsSync(full) ? fs.readFileSync(full) : null;
    if (!current || !current.equals(Buffer.isBuffer(data) ? data : Buffer.from(data))) fs.writeFileSync(full, data);
  }
  // A source file an agent removed or renamed is removed here too.
  for (const top of TRACKED) {
    for (const rel of walk(path.join(dir, top), top, [])) if (!(rel in files)) fs.rmSync(path.join(dir, rel), { force: true });
  }
  return dir;
}

/** Reads source files back from the folder, after a command such as a git restore changed them. */
export function readFromDisk(site) {
  const dir = siteDir(site);
  const files = {};
  const list = [...ROOT_FILES.filter((f) => fs.existsSync(path.join(dir, f))), ...TRACKED.flatMap((t) => walk(path.join(dir, t), t, []))];
  for (const rel of list) {
    const buf = fs.readFileSync(path.join(dir, rel));
    files[rel] = /\.(png|jpe?g|webp|gif|ico)$/i.test(rel) ? { base64: buf.toString('base64') } : buf.toString('utf8');
  }
  return files;
}

export function folderState(site) {
  const dir = siteDir(site);
  return {
    exists: fs.existsSync(dir),
    git: fs.existsSync(path.join(dir, '.git')),
    installed: fs.existsSync(path.join(dir, 'node_modules')),
    built: fs.existsSync(path.join(dir, 'dist', 'index.html')),
  };
}

export function distFile(site, rel) {
  const dist = path.join(siteDir(site), 'dist');
  const full = path.normalize(path.join(dist, rel || 'index.html'));
  if (!full.startsWith(dist)) return null;
  if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
  return null;
}
