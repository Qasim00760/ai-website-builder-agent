import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CircleAlert, FileCode2, History, Inbox, RotateCcw } from 'lucide-react';
import { api } from '../lib/api';
import { AGENTS, ago } from '../lib/format';
import { Badge, Empty, ErrorNote, Spinner } from './ui';

export function ReviewPanel({ site }) {
  const review = site.review;
  const p = site.design?.palette;
  return (
    <div className="space-y-5 p-4">
      {!review ? (
        <Empty icon={CheckCircle2} title="No review yet">The orchestrator reviews the page once the design and backend agents finish.</Empty>
      ) : (
        <>
          <div>
            <div className="flex items-center justify-between">
              <p className="label">Orchestrator review</p>
              <span className="text-xs text-muted">Round {review.round}</span>
            </div>
            {review.summary && <p className="mt-2 text-sm text-ink-2">{review.summary}</p>}
            {review.score && <p className="mt-1 text-xs text-muted">Score {review.score} of 10</p>}
          </div>
          <ul className="space-y-1.5">
            {(review.passed || []).map((t) => (
              <li key={t} className="flex items-center gap-2 text-sm">
                <CheckCircle2 className="h-4 w-4 text-brand" aria-hidden="true" /> {t}
              </li>
            ))}
          </ul>
          {review.issues?.length > 0 && site.status === 'ready' && (
            <div>
              <p className="label mb-2">Still open after the fix rounds</p>
              <ul className="space-y-2">
                {review.issues.map((i) => (
                  <li key={`${i.file}${i.problem}`} className="rounded-lg border border-line p-3 text-sm">
                    <p className="flex items-center gap-2">
                      <CircleAlert className="h-4 w-4 text-gold" aria-hidden="true" /> {i.problem}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {AGENTS[i.agent]?.name} · {i.file}
                    </p>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">Ask for a change below to send these back to the agents.</p>
            </div>
          )}
        </>
      )}

      {site.plan?.ownerChecklist?.length > 0 && (
        <div>
          <p className="label mb-2">Check before publishing</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
            {site.plan.ownerChecklist.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}

      {site.design && (
        <div>
          <p className="label mb-2">Design system</p>
          <p className="text-sm font-medium">{site.design.direction}</p>
          {site.design.rationale && <p className="mt-0.5 text-xs text-muted">{site.design.rationale}</p>}
          <div className="mt-3 grid grid-cols-6 gap-1.5">
            {['brand', 'accent', 'surface', 'surfaceAlt', 'ink', 'dark'].map((k) => (
              <div key={k} className="text-center">
                <span className="block h-8 rounded-md ring-1 ring-black/5" style={{ background: p[k] }} />
                <span className="mt-1 block truncate font-mono text-[10px] text-muted">{p[k]}</span>
              </div>
            ))}
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div>
              <dt className="text-muted">Headings</dt>
              <dd>{site.design.fonts.display}</dd>
            </div>
            <div>
              <dt className="text-muted">Body text</dt>
              <dd>{site.design.fonts.body}</dd>
            </div>
            <div>
              <dt className="text-muted">Hero layout</dt>
              <dd className="capitalize">{site.design.heroLayout.replace('-', ' ')}</dd>
            </div>
            <div>
              <dt className="text-muted">Text contrast</dt>
              <dd>{site.design.contrast?.bodyText}:1</dd>
            </div>
          </dl>
        </div>
      )}

      {site.assets?.images && (
        <div>
          <p className="label mb-2">Photos</p>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(site.assets.images).map(([slot, img]) => (
              <figure key={slot}>
                <img src={img.url} alt={img.alt} className="aspect-[4/3] w-full rounded-md object-cover" loading="lazy" />
                <figcaption className="mt-1 truncate text-[11px] text-muted">
                  {slot}
                  {img.credit ? (
                    <>
                      {' '}
                      ·{' '}
                      <a href={img.creditUrl} target="_blank" rel="noreferrer" className="underline">
                        {img.credit}
                      </a>{' '}
                      on {img.source}
                    </>
                  ) : (
                    ' · placeholder'
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
          {site.assets.photoCredit && (
            <p className="mt-2 text-[11px] text-muted">
              Photos provided by{' '}
              <a className="underline" href={site.assets.photoCredit === 'Pexels' ? 'https://www.pexels.com' : 'https://unsplash.com'} target="_blank" rel="noreferrer">
                {site.assets.photoCredit}
              </a>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function VersionsPanel({ site, onChanged }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  async function restore(id) {
    setBusy(id);
    setError(null);
    try {
      await api.post(`/sites/${site.id}/restore`, { versionId: id });
      await onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }
  if (!site.versions.length) {
    return (
      <Empty icon={History} title="No saved versions yet">
        Approve the design or the contact form, and the execution agent asks to save that stage as a git commit.
      </Empty>
    );
  }
  return (
    <div className="space-y-2 p-4">
      <ErrorNote error={error} />
      {site.versions.map((v) => (
        <div key={v.id} className="flex items-center justify-between gap-3 rounded-lg border border-line p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">{v.label}</p>
            <p className="text-xs text-muted">
              {ago(v.created_at)}
              {v.commit_hash ? <span className="ml-1 font-mono">· {v.commit_hash}</span> : ' · not committed yet'}
            </p>
          </div>
          {v.restorable ? (
            <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => restore(v.id)} disabled={busy === v.id}>
              {busy === v.id ? <Spinner className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />} Go back
            </button>
          ) : (
            v.commit_hash && <span className="text-[11px] text-muted">Not in this folder</span>
          )}
        </div>
      ))}
      <p className="pt-1 text-xs text-muted">Going back asks for permission first, because git replaces the current files.</p>
    </div>
  );
}

// Show answers in the order the form asks them, and leave out optional fields left empty.
function fieldsInFormOrder(fields, spec = []) {
  const order = spec.map((f) => f.name);
  const rank = (k) => (order.includes(k) ? order.indexOf(k) : order.length);
  return Object.entries(fields).filter(([, v]) => String(v ?? '').trim() !== '').sort(([a], [b]) => rank(a) - rank(b));
}

export function InboxPanel({ site }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    const load = () => api.get(`/sites/${site.id}/messages`).then((d) => setList(d.messages)).catch(setError);
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [site.id]);
  if (error) return <div className="p-4"><ErrorNote error={error} /></div>;
  if (!list) return <div className="flex justify-center p-8 text-muted"><Spinner /></div>;
  if (!list.length) {
    return (
      <Empty icon={Inbox} title="No messages yet">
        Messages sent through the contact form arrive here, from the preview and from the live site.
      </Empty>
    );
  }
  return (
    <ul className="space-y-2 p-4">
      {list.map((m) => (
        <li key={m.id} className="rounded-lg border border-line p-3">
          <div className="flex items-center justify-between">
            <Badge tone={m.source === 'live' ? 'green' : 'gray'}>{m.source === 'live' ? 'Live site' : 'Preview test'}</Badge>
            <span className="text-xs text-muted">{ago(m.created_at)}</span>
          </div>
          <dl className="mt-2 space-y-1 text-sm">
            {fieldsInFormOrder(m.fields, site.form?.fields).map(([k, v]) => (
              <div key={k} className="grid grid-cols-[110px_1fr] gap-2">
                <dt className="truncate text-muted">{site.form?.fields?.find((f) => f.name === k)?.label || k}</dt>
                <dd className="whitespace-pre-wrap break-words">{v}</dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}

export function CodePanel({ site }) {
  const files = useMemo(() => Object.keys(site.files || {}).filter((f) => typeof site.files[f] === 'string').sort(), [site.files]);
  const [current, setCurrent] = useState('src/App.jsx');
  const file = files.includes(current) ? current : files[0];
  if (!files.length) return <Empty icon={FileCode2} title="No code yet">The design agent writes the files after planning.</Empty>;
  const owner = (f) => (/ContactForm|^api\/|^server\//.test(f) ? 'backend' : /Logo|site\.config|favicon/.test(f) ? 'asset' : /^src\//.test(f) ? 'design' : 'template');
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-line p-3">
        <select className="input font-mono text-xs" value={file} onChange={(e) => setCurrent(e.target.value)} aria-label="File">
          {files.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <p className="mt-1.5 text-[11px] text-muted">Written by: {owner(file) === 'template' ? 'project template' : AGENTS[owner(file)].name}</p>
      </div>
      <pre className="scroll-thin min-h-0 flex-1 overflow-auto bg-zinc-50 p-3 font-mono text-[11.5px] leading-relaxed text-ink-2">{site.files[file]}</pre>
    </div>
  );
}
