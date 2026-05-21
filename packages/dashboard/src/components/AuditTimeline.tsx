'use client';
// T086: AuditTimeline — chronological view of project audit log entries

import type { AuditLogEntry } from '@/lib/api-client';

const ACTION_COLORS: Record<string, string> = {
  create: 'bg-green-500',
  update: 'bg-blue-500',
  delete: 'bg-red-500',
  flag_stale: 'bg-yellow-500',
  verify: 'bg-indigo-500',
  add_member: 'bg-teal-500',
  remove_member: 'bg-orange-500',
  change_role: 'bg-purple-500',
};

function actionColor(action: string): string {
  return ACTION_COLORS[action] ?? 'bg-slate-500';
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function truncateWallet(wallet: string): string {
  if (wallet.length <= 14) return wallet;
  return `${wallet.slice(0, 8)}…${wallet.slice(-6)}`;
}

interface AuditTimelineProps {
  entries: AuditLogEntry[];
  loading?: boolean;
}

export function AuditTimeline({ entries, loading }: AuditTimelineProps) {
  if (loading) {
    return <div className="text-slate-400 text-sm py-4">Loading audit log…</div>;
  }

  if (entries.length === 0) {
    return <div className="text-slate-500 text-sm py-4">No audit events yet.</div>;
  }

  return (
    <ol className="relative border-l border-slate-700 ml-3 space-y-6">
      {entries.map((entry) => (
        <li key={entry.id} className="ml-6">
          {/* Timeline dot */}
          <span
            className={`absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border border-slate-900 ${actionColor(entry.action)}`}
          />

          <div className="flex flex-wrap items-center gap-2 mb-0.5">
            <span className="text-xs font-mono bg-slate-700 text-slate-200 px-2 py-0.5 rounded">
              {entry.action}
            </span>
            <span className="text-xs text-slate-400">{entry.target_type}/{entry.target_id.slice(0, 8)}</span>
            <span className="text-xs text-slate-500 ml-auto">{formatTime(entry.timestamp)}</span>
          </div>

          <p className="text-xs text-slate-400">
            by{' '}
            <span className="font-mono text-slate-300">
              {truncateWallet(entry.actor_wallet)}
            </span>
          </p>

          {entry.after_state && (
            <details className="mt-1">
              <summary className="text-xs text-slate-500 cursor-pointer hover:text-slate-300">
                Details
              </summary>
              <pre className="mt-1 text-xs text-slate-400 bg-slate-900 rounded p-2 overflow-x-auto whitespace-pre-wrap break-all">
                {entry.after_state}
              </pre>
            </details>
          )}
        </li>
      ))}
    </ol>
  );
}
