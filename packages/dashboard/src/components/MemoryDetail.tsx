'use client';
// T072: MemoryDetail modal component

import { useState } from 'react';
import { CategoryBadge } from './CategoryBadge';
import { ConfidenceIndicator } from './ConfidenceIndicator';
import { apiClient } from '@/lib/api-client';
import type { MemoryEntry } from '@/lib/api-client';

interface MemoryDetailProps {
  entry: MemoryEntry;
  onClose: () => void;
  onVerified?: (updated: MemoryEntry) => void;
}

export function MemoryDetail({ entry, onClose, onVerified }: MemoryDetailProps) {
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState<MemoryEntry | null>(null);
  const [error, setError] = useState<string | null>(null);

  const current = verified ?? entry;

  async function handleVerify() {
    setVerifying(true);
    setError(null);
    try {
      const updated = await apiClient.verifyMemory(entry.project_id, entry.id);
      setVerified(updated);
      onVerified?.(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 max-w-2xl w-full mx-4 max-h-[80vh] overflow-y-auto">
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <CategoryBadge category={entry.category} />
            <ConfidenceIndicator confidence={entry.confidence} />
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 text-xl leading-none"
          >
            ×
          </button>
        </div>

        <h2 className="text-lg font-semibold text-slate-100 mb-2">{current.title}</h2>
        <p className="text-slate-300 text-sm mb-4">{current.summary}</p>

        {current.details && (
          <div className="bg-slate-900 rounded-lg p-4 mb-4 text-sm text-slate-300 whitespace-pre-wrap">
            {current.details}
          </div>
        )}

        {current.related_files?.length > 0 && (
          <div className="mb-4">
            <span className="text-xs text-slate-500 uppercase tracking-wide">Related files</span>
            <ul className="mt-1 space-y-0.5">
              {current.related_files.map((f) => (
                <li key={f} className="text-xs font-mono text-indigo-300">{f}</li>
              ))}
            </ul>
          </div>
        )}

        {current.blob_id && (
          <p className="text-xs text-slate-500 mb-2">Blob: {current.blob_id}</p>
        )}

        {current.last_verified_at && (
          <p className="text-xs text-slate-500 mb-4">
            Last verified: {new Date(current.last_verified_at).toLocaleString()}
          </p>
        )}

        {verified && (
          <div className="flex items-center gap-2 mb-4 px-3 py-2 rounded bg-green-900/40 border border-green-700 text-green-400 text-sm">
            <span>✓</span>
            <span>Integrity verified — blob matches Walrus storage</span>
          </div>
        )}

        {error && <p className="text-sm text-red-400 mb-3">{error}</p>}

        <div className="flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm rounded bg-slate-700 hover:bg-slate-600"
          >
            Close
          </button>
          <button
            onClick={() => void handleVerify()}
            disabled={verifying}
            className="px-4 py-2 text-sm rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50"
          >
            {verifying ? 'Verifying…' : verified ? 'Re-verify' : 'Verify Integrity'}
          </button>
        </div>
      </div>
    </div>
  );
}
