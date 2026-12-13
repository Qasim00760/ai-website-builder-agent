// Small fetch wrapper. Each browser gets a random visitor id so people only see their own sites.
const VISITOR_KEY = 'wb-visitor';
const OWNER_KEY = 'wb-owner';

export function visitorId() {
  let id = localStorage.getItem(VISITOR_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(VISITOR_KEY, id);
  }
  return id;
}

export const ownerKey = () => localStorage.getItem(OWNER_KEY) || '';
export const setOwnerKey = (v) => (v ? localStorage.setItem(OWNER_KEY, v) : localStorage.removeItem(OWNER_KEY));

async function call(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Visitor': visitorId(),
      ...(ownerKey() ? { 'X-Owner-Key': ownerKey() } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  return data;
}

export const api = {
  get: (p) => call('GET', p),
  post: (p, b = {}) => call('POST', p, b),
  patch: (p, b = {}) => call('PATCH', p, b),
  del: (p) => call('DELETE', p),
};

export async function download(path, filename) {
  const res = await fetch(`/api${path}`, { headers: { 'X-Visitor': visitorId(), ...(ownerKey() ? { 'X-Owner-Key': ownerKey() } : {}) } });
  if (!res.ok) throw new Error('Download failed');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}
