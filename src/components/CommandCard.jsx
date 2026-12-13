import { useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Globe, Terminal, X } from 'lucide-react';
import { api } from '../lib/api';
import { AGENTS, ago } from '../lib/format';
import { Badge, ErrorNote, Spinner } from './ui';

const RISK_STYLE = {
  write: { tone: 'gray', box: 'border-line', icon: Terminal },
  overwrite: { tone: 'red', box: 'border-red-300 ring-1 ring-red-200', icon: AlertTriangle },
  delete: { tone: 'red', box: 'border-red-300 ring-1 ring-red-200', icon: AlertTriangle },
  online: { tone: 'amber', box: 'border-amber-300 ring-1 ring-amber-200', icon: Globe },
};

const STATUS = {
  pending: ['amber', 'Waiting for you'],
  running: ['blue', 'Running'],
  done: ['green', 'Finished'],
  failed: ['red', 'Failed'],
  denied: ['gray', 'Denied'],
};

/** One command request: what will run, why, and how risky it is. */
export default function CommandCard({ command, risk, onChanged, compact = false }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(command.status === 'running' || command.status === 'failed');
  const style = RISK_STYLE[command.risk] || RISK_STYLE.write;
  const Icon = style.icon;
  const riskInfo = risk?.[command.risk];
  const [tone, label] = STATUS[command.status] || STATUS.pending;
  const pending = command.status === 'pending';

  async function answer(kind) {
    setBusy(kind);
    setError(null);
    try {
      // When the app runs on Vercel the request lasts as long as the command, so the card
      // does not wait for it: progress shows through the regular refresh.
      const call = api.post(`/commands/${command.id}/${kind}`);
      await Promise.race([call, new Promise((r) => setTimeout(r, 2500))]);
      call.then(() => onChanged?.()).catch((err) => setError(err));
      setOpen(kind === 'allow');
      await onChanged?.();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={`rounded-xl border bg-white ${pending ? style.box : 'border-line'}`}>
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Icon className={`h-4 w-4 shrink-0 ${command.risk === 'write' ? 'text-muted' : command.risk === 'online' ? 'text-amber-600' : 'text-red-600'}`} aria-hidden="true" />
              {command.title}
            </p>
            <p className="mt-0.5 text-xs text-muted">
              Asked by the {AGENTS[command.requested_by]?.name.replace(' agent', '') || command.requested_by} agent{command.requested_by === 'orchestrator' ? '' : ''} · {ago(command.created_at)}
            </p>
          </div>
          <Badge tone={tone}>{label}</Badge>
        </div>

        {(pending || !compact) && (
          <>
            <div className="terminal mt-3">
              <span className="select-none text-zinc-500">{command.folder} $ </span>
              {command.display}
            </div>
            <p className="mt-3 text-sm text-ink-2">{command.explanation}</p>
            {command.reason && <p className="mt-1.5 text-xs text-muted">Why now: {command.reason}</p>}
            {riskInfo && (
              <p className={`mt-3 rounded-lg px-3 py-2 text-xs ${command.risk === 'write' ? 'bg-zinc-50 text-ink-2' : command.risk === 'online' ? 'bg-amber-50 text-amber-900' : 'bg-red-50 text-red-800'}`}>
                <span className="font-semibold">{riskInfo.label}.</span> {riskInfo.note}
              </p>
            )}
          </>
        )}

        {pending && (
          <div className="mt-4 flex gap-2">
            <button type="button" className={command.risk === 'overwrite' || command.risk === 'delete' ? 'btn border border-red-600 bg-red-600 text-white hover:bg-red-700' : 'btn-primary'} onClick={() => answer('allow')} disabled={Boolean(busy)}>
              {busy === 'allow' ? <Spinner /> : <Check className="h-4 w-4" aria-hidden="true" />} Allow
            </button>
            <button type="button" className="btn-secondary" onClick={() => answer('deny')} disabled={Boolean(busy)}>
              {busy === 'deny' ? <Spinner /> : <X className="h-4 w-4" aria-hidden="true" />} Deny
            </button>
          </div>
        )}
        {error && (
          <div className="mt-3">
            <ErrorNote error={error} />
          </div>
        )}
      </div>

      {!pending && command.status !== 'denied' && (
        <div className="border-t border-line">
          <button type="button" className="flex w-full items-center justify-between px-4 py-2 text-xs font-medium text-muted hover:text-ink" onClick={() => setOpen(!open)} aria-expanded={open}>
            <span className="flex items-center gap-2">
              {command.status === 'running' && <Spinner className="h-3.5 w-3.5" />}
              Output{command.exit_code !== undefined && command.exit_code !== null ? ` (exit code ${command.exit_code})` : ''}
            </span>
            <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {open && <pre className="terminal mx-3 mb-3 max-h-64">{command.output || 'Starting...'}</pre>}
        </div>
      )}
    </div>
  );
}
