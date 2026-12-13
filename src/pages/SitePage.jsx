import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Check, Download, Globe, Hammer, LayoutTemplate, Mail, RefreshCw, Send } from 'lucide-react';
import { api, download } from '../lib/api';
import { runAudit } from '../lib/audit';
import { Badge, ErrorNote, Spinner, Tabs } from '../components/ui';
import AgentActivity from '../components/AgentActivity';
import CommandCard from '../components/CommandCard';
import Preview from '../components/Preview';
import { CodePanel, InboxPanel, ReviewPanel, VersionsPanel } from '../components/Panels';
import { statusBadge } from './Home';

function useSite(id) {
  const [site, setSite] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    try {
      const s = await api.get(`/sites/${id}`);
      setSite(s);
      setError(null);
      return s;
    } catch (err) {
      setError(err);
      return null;
    }
  }, [id]);
  useEffect(() => {
    setSite(null);
    load();
  }, [load]);
  // Poll faster while agents work or a command is waiting or running.
  const active = site && (site.status === 'building' || site.commands.some((c) => c.status === 'running'));
  const waiting = site && site.commands.some((c) => c.status === 'pending');
  useEffect(() => {
    const t = setInterval(load, active ? 1800 : waiting ? 4000 : 9000);
    return () => clearInterval(t);
  }, [load, active, waiting]);
  return { site, error, load };
}

/** Moves the build forward one step at a time while this page is open. */
function useDriver(site, load) {
  const running = useRef(false);
  const [note, setNote] = useState('');
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!site || !site.mine || site.status !== 'building' || running.current) return;
    running.current = true;
    (async () => {
      let failures = 0;
      try {
        let audits;
        for (let i = 0; i < 25; i += 1) {
          let out;
          try {
            out = await api.post(`/sites/${site.id}/advance`, audits ? { audits } : {});
            failures = 0;
          } catch (err) {
            // A slow step can end the request before the server answers; the work is saved, so try again.
            failures += 1;
            if (failures > 3) throw err;
            setNote('Still working, reconnecting');
            await new Promise((r) => setTimeout(r, 5000));
            continue;
          }
          audits = undefined;
          if (out.needAudit) {
            setNote('Checking the page at desktop and phone widths');
            audits = await runAudit(site.id);
            setNote('');
            continue;
          }
          setNote('');
          await load();
          if (out.busy) await new Promise((r) => setTimeout(r, 4000));
          if (out.status !== 'building') break;
        }
      } catch (err) {
        setNote(err.message);
      } finally {
        running.current = false;
        const fresh = await load();
        if (fresh?.status === 'building') setTimeout(() => setRound((r) => r + 1), 3000);
      }
    })();
  }, [site?.id, site?.status, site?.mine, load, round]); // eslint-disable-line react-hooks/exhaustive-deps
  return note;
}

function StageButton({ icon: Icon, title, done, children }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${done ? 'bg-brand text-white' : 'bg-zinc-100 text-muted'}`}>
        {done ? <Check className="h-4 w-4" aria-hidden="true" /> : <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
      </span>
      <div className="min-w-0 flex-1 text-[13px] font-medium">{title}</div>
      {children}
    </div>
  );
}

function Stages({ site, session, reload }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const ready = site.status === 'ready';
  const pendingKinds = new Set(site.commands.filter((c) => c.status === 'pending' || c.status === 'running').map((c) => c.kind));

  async function act(key, path, body) {
    setBusy(key);
    setError(null);
    try {
      await api.post(path, body);
      await reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  const stage = (key) => site.stages?.[key];
  const approveLabel = (key) => (stage(key)?.approved ? (stage(key).changed ? 'Approve again' : null) : 'Approve');
  const small = 'btn-secondary px-2.5 py-1 text-xs';

  return (
    <div className="border-b border-line px-4 py-2">
      <div className="divide-y divide-line">
        <StageButton icon={LayoutTemplate} title="Design" done={stage('design')?.approved && !stage('design').changed}>
          {approveLabel('design') && (
            <button type="button" className={small} disabled={!ready || busy} onClick={() => act('design', `/sites/${site.id}/approve`, { stage: 'design' })}>
              {busy === 'design' && <Spinner className="h-3.5 w-3.5" />} {approveLabel('design')}
            </button>
          )}
        </StageButton>
        <StageButton icon={Mail} title="Contact form" done={stage('backend')?.approved && !stage('backend').changed}>
          {approveLabel('backend') && (
            <button type="button" className={small} disabled={!ready || busy} onClick={() => act('backend', `/sites/${site.id}/approve`, { stage: 'backend' })}>
              {busy === 'backend' && <Spinner className="h-3.5 w-3.5" />} {approveLabel('backend')}
            </button>
          )}
        </StageButton>
        <StageButton icon={Hammer} title="Production build" done={site.built_current}>
          {!site.built_current && (
            <button type="button" className={small} disabled={!ready || busy || pendingKinds.has('install') || pendingKinds.has('build')} onClick={() => act('build', `/sites/${site.id}/build`)}>
              {busy === 'build' && <Spinner className="h-3.5 w-3.5" />} {site.folder?.installed ? 'Build' : 'Install and build'}
            </button>
          )}
        </StageButton>
        <StageButton icon={Globe} title={site.live_url ? 'Online' : 'Publish'} done={Boolean(site.live_url)}>
          {site.live_url && (
            <a href={site.live_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">
              {site.live_url.replace('https://', '')} <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          {session?.owner ? (
            <button
              type="button"
              className={site.live_url ? `${small} ml-1` : 'btn-primary px-2.5 py-1 text-xs'}
              disabled={!ready || busy || !site.built_current || pendingKinds.has('deploy') || !session.canDeploy}
              title={!session.canDeploy ? 'DEPLOY_TOKEN is not set on the server' : !site.built_current ? 'Build the latest version first' : ''}
              onClick={() => act('deploy', `/sites/${site.id}/deploy`)}
            >
              {busy === 'deploy' && <Spinner className="h-3.5 w-3.5" />} {site.live_url ? 'Update' : 'Put it online'}
            </button>
          ) : (
            !site.live_url && <span className="text-[11px] text-muted">Owner only</span>
          )}
        </StageButton>
      </div>
      {error && (
        <div className="pb-2">
          <ErrorNote error={error} />
        </div>
      )}
    </div>
  );
}

function ChangeBox({ site, reload }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const disabled = site.status !== 'ready';
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/sites/${site.id}/changes`, { text });
      setText('');
      await reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="shrink-0 border-t border-line bg-white p-3">
      {error && (
        <div className="mb-2">
          <ErrorNote error={error} />
        </div>
      )}
      <label htmlFor="change" className="sr-only">
        Describe a change
      </label>
      <div className="flex items-end gap-2 rounded-xl border border-line bg-white p-1.5 focus-within:border-brand-2 focus-within:ring-2 focus-within:ring-brand-2/15">
        <textarea
          id="change"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && text.trim().length > 3 && !disabled) submit(e);
          }}
          disabled={disabled}
          placeholder={disabled ? 'You can ask for changes when the agents finish' : 'Ask for a change, for example: make the hero photo bigger, or add a phone number field'}
          className="min-h-0 flex-1 resize-none bg-transparent px-2 py-1 text-sm outline-none placeholder:text-zinc-400"
          maxLength={1000}
        />
        <button type="submit" className="btn-primary h-9 w-9 shrink-0 p-0" disabled={disabled || busy || text.trim().length < 4} aria-label="Send change request">
          {busy ? <Spinner /> : <Send className="h-4 w-4" />}
        </button>
      </div>
    </form>
  );
}

export default function SitePage({ session }) {
  const { id } = useParams();
  const { site, error, load } = useSite(id);
  const note = useDriver(site, load);
  const [tab, setTab] = useState('activity');
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (site) document.title = `${site.name} | Website Builder Agent`;
  }, [site?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !site) {
    return (
      <div className="mx-auto max-w-md p-8">
        <ErrorNote error={error} />
        <Link to="/" className="btn-secondary mt-4">
          <ArrowLeft className="h-4 w-4" /> All sites
        </Link>
      </div>
    );
  }
  if (!site) {
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <Spinner className="h-5 w-5" />
      </div>
    );
  }

  const pending = site.commands.filter((c) => c.status === 'pending');
  const history = [...site.commands].filter((c) => c.status !== 'pending').reverse();
  const tabs = [
    { id: 'activity', label: 'Agents' },
    { id: 'review', label: 'Review' },
    { id: 'commands', label: 'Commands', count: site.commands.length || null },
    { id: 'versions', label: 'Versions', count: site.versions.length || null },
    ...(site.mine ? [{ id: 'inbox', label: 'Inbox' }] : []),
    { id: 'code', label: 'Code' },
  ];

  async function retry() {
    setRetrying(true);
    try {
      await api.post(`/sites/${site.id}/retry`);
      await load();
    } finally {
      setRetrying(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      <aside className="flex min-h-0 w-full shrink-0 flex-col border-line bg-white lg:w-[420px] lg:border-r">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <Link to="/" className="mb-0.5 inline-flex items-center gap-1 text-xs text-muted hover:text-ink">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> All sites
            </Link>
            <h1 className="truncate text-base font-semibold">{site.name}</h1>
          </div>
          <div className="flex items-center gap-1.5">
            {statusBadge(site)}
            <button type="button" className="btn-ghost px-2 py-1" onClick={() => download(`/sites/${site.id}/download`, `${site.slug}.zip`)} title="Download the code" aria-label="Download the code">
              <Download className="h-4 w-4" />
            </button>
          </div>
        </div>

        {site.status === 'failed' && (
          <div className="flex items-start justify-between gap-3 border-b border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <span className="min-w-0">{site.error}</span>
            {site.mine && (
              <button type="button" className="btn-secondary shrink-0 px-2.5 py-1 text-xs" onClick={retry} disabled={retrying}>
                {retrying ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />} Try again
              </button>
            )}
          </div>
        )}
        {note && site.status === 'building' && <p className="border-b border-line bg-brand-soft px-4 py-2 text-xs text-brand">{note}</p>}

        {site.mine && <Stages site={site} session={session} reload={load} />}

        <Tabs tabs={tabs} value={tab} onChange={setTab} />
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          {tab === 'activity' && <AgentActivity site={site} />}
          {tab === 'review' && <ReviewPanel site={site} />}
          {tab === 'commands' && (
            <div className="space-y-3 p-4">
              {!site.commands.length && <p className="text-sm text-muted">No commands yet. Approving a stage, building and publishing each ask here first.</p>}
              {history.map((c) => (
                <CommandCard key={c.id} command={c} risk={session?.risk} onChanged={load} compact />
              ))}
            </div>
          )}
          {tab === 'versions' && <VersionsPanel site={site} onChanged={load} />}
          {tab === 'inbox' && <InboxPanel site={site} />}
          {tab === 'code' && <CodePanel site={site} />}
        </div>
        {site.mine && <ChangeBox site={site} reload={load} />}
      </aside>

      <section className="relative min-h-[70vh] min-w-0 flex-1 lg:min-h-0">
        {pending.length > 0 && (
          <div className="absolute inset-x-3 bottom-3 z-10 sm:left-auto sm:w-[440px]" role="dialog" aria-label="Permission needed">
            <div className="scroll-thin max-h-[calc(100vh-140px)] space-y-3 overflow-y-auto rounded-2xl border border-amber-200 bg-gold-soft p-3 shadow-xl shadow-black/10">
              <p className="label px-1 text-gold">The execution agent is asking for permission</p>
              {pending.map((c) => (
                <CommandCard key={c.id} command={c} risk={session?.risk} onChanged={load} />
              ))}
            </div>
          </div>
        )}
        <Preview
          site={site}
          empty={!site.files?.['src/App.jsx'] ? (site.status === 'failed' ? 'The build stopped before the page was written.' : 'The page appears here once the design agent has written the code.') : null}
        />
      </section>
      {site.status === 'building' && (
        <div className="pointer-events-none fixed bottom-4 right-4 hidden lg:block">
          <Badge tone="amber">Agents working</Badge>
        </div>
      )}
    </div>
  );
}
