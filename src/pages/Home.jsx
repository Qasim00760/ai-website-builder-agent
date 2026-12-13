import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Compass, Image, LayoutTemplate, Mail, Plus, ShieldCheck, TerminalSquare } from 'lucide-react';
import { api } from '../lib/api';
import { ago } from '../lib/format';
import { Badge, Empty, ErrorNote, Spinner } from '../components/ui';

const TEAM = [
  { icon: Compass, name: 'Orchestrator', text: 'Plans the sections for this kind of business, briefs each agent and reviews their work.' },
  { icon: Image, name: 'Asset agent', text: 'Picks Lucide icons, finds stock photos and makes a logo mark if you have none.' },
  { icon: LayoutTemplate, name: 'Design agent', text: 'Chooses colors and fonts, then writes the page in React and Tailwind CSS.' },
  { icon: Mail, name: 'Backend agent', text: 'Builds the contact form and the function that delivers each message.' },
  { icon: TerminalSquare, name: 'Execution agent', text: 'Shows every command in plain words and runs it only when you allow it.' },
];

export function statusBadge(site) {
  if (site.live_url) return <Badge tone="green">Live</Badge>;
  if (site.status === 'ready') return <Badge tone="brand">Ready to review</Badge>;
  if (site.status === 'failed') return <Badge tone="red">Stopped</Badge>;
  return <Badge tone="amber">Building</Badge>;
}

function SiteCard({ site, hideFont = false }) {
  const p = site.design?.palette;
  return (
    <Link to={`/sites/${site.id}`} className="card group flex flex-col p-5 transition hover:border-zinc-300 hover:shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{site.name}</p>
          <p className="mt-0.5 text-xs text-muted">{ago(site.updated_at || site.created_at)}</p>
        </div>
        {statusBadge(site)}
      </div>
      <p className="mt-3 line-clamp-2 text-sm text-ink-2">{site.intake?.description}</p>
      <div className="mt-auto flex items-center justify-between pt-4">
        <div className="flex -space-x-1">
          {p ? ['brand', 'accent', 'surfaceAlt', 'dark'].map((k) => <span key={k} className="h-5 w-5 rounded-full ring-2 ring-white" style={{ background: p[k] }} title={k} />) : <span className="text-xs text-muted">Choosing colors</span>}
        </div>
        {site.design?.fonts && !hideFont && <span className="text-xs text-muted">{site.design.fonts.display}</span>}
      </div>
    </Link>
  );
}

export default function Home({ session }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.get('/sites').then(setData).catch(setError);
  }, [session?.owner]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <section className="grid gap-8 lg:grid-cols-[1.1fr_1fr] lg:items-end">
          <div>
            <p className="label">AI Agents project</p>
            <h1 className="mt-3 max-w-xl text-3xl font-semibold leading-tight sm:text-4xl">Describe a business. Five agents build its landing page.</h1>
            <p className="mt-4 max-w-xl text-ink-2">
              They plan the sections, find photos and icons, write real React and Tailwind code and a working contact form, then check each other's work. Nothing runs on the computer until you press Allow.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/new" className="btn-primary">
                <Plus className="h-4 w-4" aria-hidden="true" /> Build a landing page
              </Link>
            </div>
          </div>
          <div className="card flex items-start gap-3 bg-gold-soft/60 p-5">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
            <p className="text-sm text-ink-2">
              <span className="font-medium text-ink">Permission first.</span> Installing packages, building, saving versions with git and publishing all go through the execution agent. Each one shows the exact command and what it does, and commands that overwrite or delete files are marked as risky.
            </p>
          </div>
        </section>

        <section className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {TEAM.map(({ icon: Icon, name, text }) => (
            <div key={name} className="card p-4">
              <Icon className="h-5 w-5 text-brand" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold">{name}</p>
              <p className="mt-1 text-[13px] leading-snug text-muted">{text}</p>
            </div>
          ))}
        </section>

        <ErrorNote error={error} />
        {!data && !error && (
          <div className="mt-12 flex justify-center text-muted">
            <Spinner className="h-5 w-5" />
          </div>
        )}

        {data && (
          <>
            <section className="mt-12">
              <div className="flex items-end justify-between">
                <h2 className="text-lg font-semibold">{session?.owner && session?.passwordSet ? 'All sites' : 'Your sites'}</h2>
              </div>
              {data.sites.length ? (
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {data.sites.map((s) => (
                    <SiteCard key={s.id} site={s} />
                  ))}
                </div>
              ) : (
                <div className="card mt-4">
                  <Empty icon={LayoutTemplate} title="No sites yet">
                    Start with a short description of a business. The first page takes two to four minutes.
                  </Empty>
                </div>
              )}
            </section>

            {data.featured.length > 0 && (
              <section className="mt-12">
                <h2 className="text-lg font-semibold">Sample sites</h2>
                <p className="mt-1 text-sm text-muted">Built with this app for three different kinds of business.</p>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {data.featured.map((s) => (
                    <div key={s.id} className="relative">
                      <SiteCard site={s} hideFont />
                      {s.live_url && (
                        <a href={s.live_url} target="_blank" rel="noreferrer" className="absolute bottom-4 right-4 inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">
                          Live site <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
