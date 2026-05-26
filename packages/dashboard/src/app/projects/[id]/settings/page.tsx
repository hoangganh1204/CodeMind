'use client';
// T084: Project settings — confidence threshold, visibility, agent start/stop, webhook URL, delete

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useCurrentAccount } from '@mysten/dapp-kit';
import {
  apiClient,
  type Project,
  type AgentConfig,
  type AuditLogEntry,
} from '@/lib/api-client';
import { AuditTimeline } from '@/components/AuditTimeline';

export default function SettingsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const account = useCurrentAccount();
  const myWallet = account?.address ?? '';

  const [project, setProject] = useState<Project | null>(null);
  const [config, setConfig] = useState<AgentConfig | null>(null);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Editable fields
  const [visibility, setVisibility] = useState<'public' | 'private'>('private');
  const [threshold, setThreshold] = useState(0.7);

  useEffect(() => {
    Promise.all([
      apiClient.getProject(id),
      apiClient.getAgentConfig(id),
      apiClient.getAuditLog(id, 30),
    ])
      .then(([p, c, log]) => {
        setProject(p);
        setConfig(c);
        setAuditLog(log);
        setVisibility(p.visibility);
        setThreshold(c.confidence_threshold);
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  const isOwner = project?.owner_wallet === myWallet;
  const webhookUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/api/v1/webhooks/github?project_id=${id}`;

  async function handleSaveVisibility() {
    setSaving(true);
    setError(null);
    try {
      const updated = await apiClient.updateProject(id, { visibility });
      setProject(updated);
      setSuccess('Visibility updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveThreshold() {
    setSaving(true);
    setError(null);
    try {
      const updated = await apiClient.updateAgentConfig(id, { confidence_threshold: threshold });
      setConfig(updated);
      setSuccess('Confidence threshold updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleAgent() {
    if (!config) return;
    const next = config.observation_status === 'running' ? 'stopped' : 'running';
    setSaving(true);
    setError(null);
    try {
      const updated = await apiClient.updateAgentConfig(id, { observation_status: next });
      setConfig(updated);
      setSuccess(`Agent ${next}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update agent');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteProject() {
    if (!confirm('Delete this project? This cannot be undone.')) return;
    setSaving(true);
    try {
      await apiClient.deleteProject(id);
      router.push('/');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete');
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="text-slate-400 text-sm py-8">Loading…</div>;
  }

  return (
    <div className="max-w-2xl space-y-8">
      <div className="flex items-center gap-3">
        <Link href={`/projects/${id}`} className="text-slate-400 hover:text-slate-200 text-sm">
          ← Memory
        </Link>
        <h1 className="text-xl font-semibold text-slate-100">Settings</h1>
      </div>

      {error && (
        <div className="bg-red-900/30 border border-red-700 rounded-lg px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}
      {success && (
        <div className="bg-green-900/30 border border-green-700 rounded-lg px-4 py-3 text-sm text-green-300">
          {success}
        </div>
      )}

      {/* Visibility */}
      <section className="bg-slate-800 border border-slate-700 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-slate-200 mb-3">Visibility</h2>
        <div className="flex gap-4 mb-4">
          {(['private', 'public'] as const).map((v) => (
            <label key={v} className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="visibility"
                value={v}
                checked={visibility === v}
                onChange={() => setVisibility(v)}
                disabled={!isOwner}
                className="accent-indigo-500"
              />
              <span className="text-sm text-slate-300 capitalize">{v}</span>
            </label>
          ))}
        </div>
        {isOwner && (
          <button
            onClick={() => void handleSaveVisibility()}
            disabled={saving || visibility === project?.visibility}
            className="px-4 py-2 text-sm bg-indigo-600 hover:bg-indigo-500 rounded-lg disabled:opacity-50"
          >
            Save
          </button>
        )}
      </section>

      {/* Confidence Threshold */}
      <section className="bg-slate-800 border border-slate-700 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-slate-200 mb-1">Confidence Threshold</h2>
        <p className="text-xs text-slate-400 mb-3">
          Only memory entries above this confidence level are stored automatically.
        </p>
        <div className="flex items-center gap-4 mb-4">
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={threshold}
            onChange={(e) => setThreshold(parseFloat(e.target.value))}
            disabled={!isOwner}
            className="flex-1 accent-indigo-500"
          />
          <span className="text-sm font-mono text-slate-200 w-12 text-right">
            {threshold.toFixed(2)}
          </span>
        </div>
        {isOwner && (
          <button
            onClick={() => void handleSaveThreshold()}
            disabled={saving || threshold === config?.confidence_threshold}
            className="px-4 py-2 text-sm bg-indigo-600 hover:bg-indigo-500 rounded-lg disabled:opacity-50"
          >
            Save
          </button>
        )}
      </section>

      {/* Agent Status */}
      <section className="bg-slate-800 border border-slate-700 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-slate-200 mb-3">Agent</h2>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                config?.observation_status === 'running' ? 'bg-green-400' : 'bg-slate-500'
              }`}
            />
            <span className="text-sm text-slate-300 capitalize">
              {config?.observation_status ?? 'stopped'}
            </span>
          </div>
          {isOwner && (
            <button
              onClick={() => void handleToggleAgent()}
              disabled={saving}
              className={`px-4 py-2 text-sm rounded-lg disabled:opacity-50 ${
                config?.observation_status === 'running'
                  ? 'bg-slate-700 hover:bg-slate-600'
                  : 'bg-green-700 hover:bg-green-600'
              }`}
            >
              {config?.observation_status === 'running' ? 'Stop Agent' : 'Start Agent'}
            </button>
          )}
        </div>
      </section>

      {/* Webhook URL */}
      <section className="bg-slate-800 border border-slate-700 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-slate-200 mb-1">GitHub Webhook URL</h2>
        <p className="text-xs text-slate-400 mb-3">
          Add this URL in your GitHub repo → Settings → Webhooks. Send push and pull_request events.
        </p>
        <div className="flex items-center gap-2">
          <code className="flex-1 text-xs font-mono bg-slate-900 border border-slate-600 rounded px-3 py-2 text-slate-300 break-all">
            {webhookUrl}
          </code>
          <button
            onClick={() => void navigator.clipboard.writeText(webhookUrl)}
            className="px-3 py-2 text-xs bg-slate-700 hover:bg-slate-600 rounded-lg whitespace-nowrap"
          >
            Copy
          </button>
        </div>
      </section>

      {/* Audit Log */}
      <section className="bg-slate-800 border border-slate-700 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-slate-200 mb-4">Recent Activity</h2>
        <AuditTimeline entries={auditLog} />
      </section>

      {/* Danger Zone */}
      {isOwner && (
        <section className="bg-red-950/30 border border-red-800 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-red-300 mb-3">Danger Zone</h2>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-300">Delete this project</p>
              <p className="text-xs text-slate-400">
                Permanently removes all memory entries and members.
              </p>
            </div>
            <button
              onClick={() => void handleDeleteProject()}
              disabled={saving}
              className="px-4 py-2 text-sm bg-red-700 hover:bg-red-600 rounded-lg disabled:opacity-50"
            >
              Delete Project
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
