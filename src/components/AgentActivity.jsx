import { Compass, Image, LayoutTemplate, Mail, TerminalSquare, User } from 'lucide-react';
import { AGENTS, clock, STEP_ORDER } from '../lib/format';
import { Spinner } from './ui';

const ICONS = { orchestrator: Compass, asset: Image, design: LayoutTemplate, backend: Mail, execution: TerminalSquare, owner: User };

const PIPELINE = [
  { step: 'plan', agent: 'orchestrator', label: 'Plan the sections' },
  { step: 'assets', agent: 'asset', label: 'Photos, icons and logo' },
  { step: 'look', agent: 'design', label: 'Colors, fonts and layout' },
  { step: 'code', agent: 'design', label: 'React and Tailwind code' },
  { step: 'backend', agent: 'backend', label: 'Contact form and API' },
  { step: 'review', agent: 'orchestrator', label: 'Review and fixes' },
];

export function PipelineSteps({ site }) {
  const current = site.step === 'fix' ? 'review' : site.step === 'change' ? 'review' : site.step;
  const index = STEP_ORDER.indexOf(current);
  return (
    <ol className="space-y-1">
      {PIPELINE.map((p, i) => {
        const done = site.status === 'ready' || i < index;
        const active = site.status === 'building' && p.step === current;
        const failed = site.status === 'failed' && p.step === current;
        const Icon = ICONS[p.agent];
        return (
          <li key={p.step} className={`flex items-center gap-3 rounded-lg px-2.5 py-1.5 ${active ? 'bg-brand-soft' : ''}`}>
            <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${done ? 'bg-brand text-white' : failed ? 'bg-red-100 text-red-700' : active ? 'bg-white text-brand ring-1 ring-brand/30' : 'bg-zinc-100 text-zinc-400'}`}>
              {active ? <Spinner className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-[13px] ${done || active ? 'text-ink' : 'text-muted'}`}>{p.label}</span>
            </span>
            <span className="text-[11px] text-muted">{AGENTS[p.agent].name.replace(' agent', '')}</span>
          </li>
        );
      })}
    </ol>
  );
}

export default function AgentActivity({ site }) {
  const events = [...(site.events || [])].reverse();
  return (
    <div className="space-y-5 p-4">
      <PipelineSteps site={site} />
      <div>
        <p className="label mb-2">Activity</p>
        <ol className="relative space-y-3 border-l border-line pl-4">
          {events.map((e, i) => {
            const Icon = ICONS[e.agent] || Compass;
            return (
              <li key={`${e.at}-${i}`} className="relative">
                <span className={`absolute -left-[25px] top-0.5 grid h-[17px] w-[17px] place-items-center rounded-full ring-4 ring-white ${e.tone === 'error' ? 'bg-red-100 text-red-700' : e.tone === 'warn' ? 'bg-amber-100 text-amber-700' : 'bg-zinc-100 text-ink-2'}`}>
                  <Icon className="h-2.5 w-2.5" aria-hidden="true" />
                </span>
                <p className="text-[11px] text-muted">
                  {AGENTS[e.agent]?.name || e.agent} · {clock(e.at)}
                  {e.model ? <span className="ml-1 font-mono">· {e.model}</span> : null}
                </p>
                <p className={`text-[13px] ${e.tone === 'error' ? 'text-red-700' : 'text-ink'}`}>{e.text}</p>
                {e.issues?.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {e.issues.slice(0, 6).map((issue) => (
                      <li key={issue} className="text-xs text-muted">
                        {issue}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
