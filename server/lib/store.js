// Saves sites, versions, command requests and contact messages.
// Uses Supabase when it is configured, otherwise JSON files in the data folder, so the app
// also runs on a laptop with no database at all.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import config from './config.js';

const TABLES = { sites: 'wb_sites', versions: 'wb_versions', commands: 'wb_commands', messages: 'wb_messages' };
const now = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

/* ---------- File store ---------- */
class FileStore {
  constructor(dir) {
    this.dir = dir;
    this.cache = {};
  }
  file(name) {
    return path.join(this.dir, `${name}.json`);
  }
  load(name) {
    if (!this.cache[name]) {
      try {
        this.cache[name] = JSON.parse(fs.readFileSync(this.file(name), 'utf8'));
      } catch {
        this.cache[name] = [];
      }
    }
    return this.cache[name];
  }
  save(name) {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file(name)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.cache[name]));
    fs.renameSync(tmp, this.file(name));
  }
  async insert(name, row) {
    const rows = this.load(name);
    const full = { id: newId(), created_at: now(), ...row };
    rows.push(full);
    this.save(name);
    return structuredClone(full);
  }
  async get(name, id) {
    const row = this.load(name).find((r) => r.id === id);
    return row ? structuredClone(row) : null;
  }
  async update(name, id, patch) {
    const rows = this.load(name);
    const row = rows.find((r) => r.id === id);
    if (!row) return null;
    Object.assign(row, patch);
    this.save(name);
    return structuredClone(row);
  }
  async remove(name, filter) {
    this.cache[name] = this.load(name).filter((r) => !Object.entries(filter).every(([k, v]) => r[k] === v));
    this.save(name);
  }
  async list(name, filter = {}, { order = 'created_at', ascending = false, limit = 200, since } = {}) {
    let rows = this.load(name).filter((r) => Object.entries(filter).every(([k, v]) => r[k] === v));
    if (since) rows = rows.filter((r) => r.created_at >= since);
    rows.sort((a, b) => (a[order] < b[order] ? -1 : 1) * (ascending ? 1 : -1));
    return structuredClone(rows.slice(0, limit));
  }
  // Only one browser tab should move a site forward at a time.
  async lease(id, ms) {
    const rows = this.load('sites');
    const row = rows.find((r) => r.id === id);
    if (!row) return false;
    if (row.lease_until && row.lease_until > now()) return false;
    row.lease_until = new Date(Date.now() + ms).toISOString();
    this.save('sites');
    return true;
  }
}

/* ---------- Supabase store ---------- */
class SupabaseStore {
  constructor(url, key) {
    this.db = createClient(url, key, { auth: { persistSession: false } });
  }
  table(name) {
    return this.db.from(TABLES[name]);
  }
  static check({ data, error }) {
    if (error) throw new Error(`Database: ${error.message}`);
    return data;
  }
  async insert(name, row) {
    return SupabaseStore.check(await this.table(name).insert(row).select().single());
  }
  async get(name, id, columns = '*') {
    return SupabaseStore.check(await this.table(name).select(columns).eq('id', id).maybeSingle());
  }
  async update(name, id, patch) {
    const columns = name === 'sites' ? SITE_COLUMNS : '*';
    return SupabaseStore.check(await this.table(name).update(patch).eq('id', id).select(columns).maybeSingle());
  }
  async remove(name, filter) {
    let q = this.table(name).delete();
    for (const [k, v] of Object.entries(filter)) q = q.eq(k, v);
    SupabaseStore.check(await q);
  }
  async list(name, filter = {}, { order = 'created_at', ascending = false, limit = 200, since, columns = '*' } = {}) {
    let q = this.table(name).select(columns);
    for (const [k, v] of Object.entries(filter)) q = q.eq(k, v);
    if (since) q = q.gte('created_at', since);
    return SupabaseStore.check(await q.order(order, { ascending }).limit(limit));
  }
  async lease(id, ms) {
    const until = new Date(Date.now() + ms).toISOString();
    const data = SupabaseStore.check(
      await this.table('sites').update({ lease_until: until }).eq('id', id).or(`lease_until.is.null,lease_until.lt.${now()}`).select('id'),
    );
    return data.length > 0;
  }
}

let backend = null;
export function useStore(custom) {
  backend = custom;
}
function db() {
  if (!backend) {
    backend =
      config.supabase.url && config.supabase.secretKey
        ? new SupabaseStore(config.supabase.url, config.supabase.secretKey)
        : new FileStore(config.dataDir);
  }
  return backend;
}
export function fileStore(dir) {
  return new FileStore(dir);
}

/* ---------- Sites ---------- */
// Every column but the production build, which is only read by its preview.
const SITE_COLUMNS =
  'id,created_at,updated_at,name,slug,status,step,visitor,intake,plan,assets,design,form,files,review,pending_fixes,review_rounds,model_reviewed,change_request,events,models,stages,seed,preview_rev,inbox_key,git_epoch,built_hash,built_at,live_url,deployments,featured,error,lease_until,runner_state';

export const sites = {
  create: (row) => db().insert('sites', { ...row, updated_at: now() }),
  get: async (id) => {
    const row = await db().get('sites', id, SITE_COLUMNS);
    if (row) delete row.dist;
    return row;
  },
  getDist: async (id) => (await db().get('sites', id, 'id,dist'))?.dist || null,
  update: async (id, patch) => {
    const row = await db().update('sites', id, { ...patch, updated_at: now() });
    if (row) delete row.dist;
    return row;
  },
  list: (filter = {}, opts = {}) =>
    db().list('sites', filter, {
      limit: 60,
      columns: 'id,name,slug,status,step,intake,design,live_url,featured,visitor,created_at,updated_at,error',
      ...opts,
    }),
  countSince: async (filter, since) => (await db().list('sites', filter, { since, limit: 1000, columns: 'id' })).length,
  lease: (id, ms = 170_000) => db().lease(id, ms),
  release: (id) => db().update('sites', id, { lease_until: null }),
  remove: async (id) => {
    for (const t of ['versions', 'commands', 'messages']) await db().remove(t, { site_id: id });
    await db().remove('sites', { id });
  },
};

export const versions = {
  add: (row) => db().insert('versions', row),
  list: (siteId) => db().list('versions', { site_id: siteId }, { columns: 'id,site_id,label,stage,commit_hash,created_at' }),
  get: (id) => db().get('versions', id),
  update: (id, patch) => db().update('versions', id, patch),
};

export const commands = {
  add: (row) => db().insert('commands', { status: 'pending', ...row }),
  get: (id) => db().get('commands', id),
  update: (id, patch) => db().update('commands', id, patch),
  list: (siteId) => db().list('commands', { site_id: siteId }, { ascending: true }),
};

export const messages = {
  add: (row) => db().insert('messages', row),
  list: (siteId) => db().list('messages', { site_id: siteId }),
  countSince: async (siteId, since) => (await db().list('messages', { site_id: siteId }, { since, columns: 'id', limit: 500 })).length,
};
