import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Laptop, RefreshCw, Smartphone, Tablet } from 'lucide-react';

const DEVICES = [
  { id: 'desktop', label: 'Desktop', width: 1280, icon: Laptop },
  { id: 'tablet', label: 'Tablet', width: 820, icon: Tablet },
  { id: 'phone', label: 'Phone', width: 390, icon: Smartphone },
];

/** The page in a sandboxed frame, scaled to fit, at desktop, tablet or phone width. */
export default function Preview({ site, empty }) {
  const [device, setDevice] = useState('desktop');
  const [mode, setMode] = useState('instant');
  const [reload, setReload] = useState(0);
  const [box, setBox] = useState({ width: 900, height: 700 });
  const ref = useRef(null);
  const built = Boolean(site.has_dist);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => setBox({ width: entry.contentRect.width, height: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!built && mode === 'build') setMode('instant');
  }, [built, mode]);

  const d = DEVICES.find((x) => x.id === device);
  const scale = Math.min(1, (box.width - 32) / d.width);
  const height = (box.height - 32) / scale;
  const src = mode === 'build' ? `/preview/${site.id}/dist/index.html?r=${reload}` : `/preview/${site.id}?rev=${site.preview_rev || 0}&r=${reload}`;

  return (
    <div className="flex h-full min-h-0 flex-col bg-zinc-100">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-white px-3 py-2">
        <div className="flex items-center gap-1 rounded-lg border border-line bg-zinc-50 p-0.5">
          {DEVICES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setDevice(id)}
              aria-pressed={device === id}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${device === id ? 'bg-white text-ink shadow-sm ring-1 ring-line' : 'text-muted hover:text-ink'}`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" /> <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <select className="rounded-md border border-line bg-white px-2 py-1 text-xs" value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Preview source">
            <option value="instant">Live preview</option>
            <option value="build" disabled={!built}>
              Production build{built ? '' : ' (build first)'}
            </option>
          </select>
          <button type="button" className="btn-ghost px-2 py-1" onClick={() => setReload((r) => r + 1)} aria-label="Reload preview" title="Reload preview">
            <RefreshCw className="h-4 w-4" />
          </button>
          <a className="btn-ghost px-2 py-1" href={src} target="_blank" rel="noreferrer" aria-label="Open preview in a new tab" title="Open in a new tab">
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>
      <div ref={ref} className="relative min-h-0 flex-1 overflow-hidden">
        {empty ? (
          <div className="grid h-full place-items-center p-6 text-center text-sm text-muted">{empty}</div>
        ) : (
          <div className="absolute left-1/2 top-4 origin-top -translate-x-1/2" style={{ width: d.width * scale, height: height * scale }}>
            <iframe
              key={`${mode}-${site.preview_rev}-${reload}`}
              title={`${site.name} preview`}
              src={src}
              sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
              className="origin-top-left rounded-lg border border-line bg-white shadow-sm"
              style={{ width: d.width, height, transform: `scale(${scale})` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
