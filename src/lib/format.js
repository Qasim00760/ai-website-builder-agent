export function ago(iso) {
  if (!iso) return '';
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '');

export const AGENTS = {
  orchestrator: { name: 'Orchestrator', role: 'Plans, reviews and routes changes' },
  asset: { name: 'Asset agent', role: 'Photos, icons and logo' },
  design: { name: 'Design agent', role: 'React and Tailwind code' },
  backend: { name: 'Backend agent', role: 'Contact form and API' },
  execution: { name: 'Execution agent', role: 'Runs commands after you allow them' },
  owner: { name: 'You', role: '' },
};

export const STEP_ORDER = ['plan', 'assets', 'look', 'code', 'backend', 'review', 'ready'];
