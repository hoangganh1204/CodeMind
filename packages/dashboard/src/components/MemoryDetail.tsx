'use client';

import React, { useState } from 'react';
import { CategoryBadge } from './CategoryBadge';
import { ConfidenceIndicator } from './ConfidenceIndicator';
import { apiClient } from '@/lib/api-client';
import type { MemoryEntry } from '@/lib/api-client';

interface MemoryDetailProps {
  entry: MemoryEntry;
  onClose: () => void;
  onVerified?: (updated: MemoryEntry) => void;
}

const ExternalLinkIcon = ({ size = 11 }: { size?: number }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
    <polyline points="15 3 21 3 21 9"/>
    <line x1="10" y1="14" x2="21" y2="3"/>
  </svg>
);

const CopyIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
  </svg>
);

const CheckIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
);

/** Renders a subset of markdown: bullet lists, **bold**, and `code` spans. */
function MiniMarkdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];

  function renderInline(raw: string): React.ReactNode[] {
    const parts = raw.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**'))
        return <strong key={i} className="text-slate-100 font-semibold">{part.slice(2, -2)}</strong>;
      if (part.startsWith('`') && part.endsWith('`'))
        return <code key={i} className="text-indigo-300 bg-slate-800 rounded px-1 text-[11px] font-mono">{part.slice(1, -1)}</code>;
      return part;
    });
  }

  let bulletBuffer: string[] = [];

  function flushBullets() {
    if (!bulletBuffer.length) return;
    elements.push(
      <ul key={`ul-${elements.length}`} className="space-y-1.5 mb-2">
        {bulletBuffer.map((b, i) => (
          <li key={i} className="flex gap-2 text-sm text-slate-300 leading-relaxed">
            <span className="mt-1.5 shrink-0 w-1.5 h-1.5 rounded-full bg-indigo-500" />
            <span>{renderInline(b)}</span>
          </li>
        ))}
      </ul>
    );
    bulletBuffer = [];
  }

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) { flushBullets(); continue; }
    const bulletMatch = trimmed.match(/^[-*]\s+(.+)/);
    if (bulletMatch) { bulletBuffer.push(bulletMatch[1]); continue; }
    flushBullets();
    elements.push(
      <p key={`p-${elements.length}`} className="text-sm text-slate-300 leading-relaxed mb-2">
        {renderInline(trimmed)}
      </p>
    );
  }
  flushBullets();
  return <>{elements}</>;
}

export function MemoryDetail({ entry, onClose, onVerified }: MemoryDetailProps) {
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState<MemoryEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copied, setCopied] = useState(false);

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

  function copyBlobId() {
    if (!current.blob_id) return;
    void navigator.clipboard.writeText(current.blob_id).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 max-w-2xl w-full mx-4 max-h-[80vh] overflow-y-auto">

        {/* Header */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3">
            <CategoryBadge category={entry.category} />
            <ConfidenceIndicator confidence={entry.confidence} />
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-200 text-xl leading-none">×</button>
        </div>

        {/* Title */}
        <h2 className="text-lg font-semibold text-slate-100 mb-3">{current.title}</h2>

        {/* TL;DR */}
        <div className="flex gap-2 items-start mb-4">
          <span className="shrink-0 mt-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-600/30 text-indigo-300 border border-indigo-700/50 tracking-wider">
            TL;DR
          </span>
          <p className="text-slate-300 text-sm leading-relaxed">{current.summary}</p>
        </div>

        {/* Collapsible details */}
        {current.details && (
          <div className="mb-4">
            <button
              onClick={() => setDetailsOpen((v) => !v)}
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors mb-2"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                style={{ transform: detailsOpen ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform 0.15s' }}>
                <polyline points="9 18 15 12 9 6"/>
              </svg>
              {detailsOpen ? 'Hide details' : 'Show full details'}
            </button>
            {detailsOpen && (
              <div className="bg-slate-900 rounded-lg p-4 max-h-60 overflow-y-auto">
                <MiniMarkdown text={current.details} />
              </div>
            )}
          </div>
        )}

        {/* Related files */}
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

        {/* Blob ID */}
        {current.blob_id && (
          <div className="mb-2 flex items-center gap-2">
            <span className="text-xs text-slate-500">Blob:</span>
            <span className="text-xs font-mono text-slate-400">
              {current.blob_id.slice(0, 8)}…
            </span>
            <button
              onClick={copyBlobId}
              title="Copy full blob ID"
              className="text-slate-500 hover:text-slate-300 transition-colors"
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
            </button>
            <a
              href={`https://walruscan.com/testnet/blob/${current.blob_id}`}
              target="_blank"
              rel="noreferrer"
              title="View on Walrus Scan"
              className="text-indigo-400 hover:text-indigo-300 transition-colors"
            >
              <ExternalLinkIcon size={13} />
            </a>
          </div>
        )}

        {/* Last verified */}
        {current.last_verified_at && (
          <p className="text-xs text-slate-500 mb-4">
            Last verified: {new Date(current.last_verified_at).toLocaleString()}
          </p>
        )}

        {/* Verified banner */}
        {verified && (
          <div className="flex items-center justify-between mb-4 px-3 py-2 rounded bg-green-900/40 border border-green-700 text-green-400 text-sm">
            <div className="flex items-center gap-2">
              <CheckIcon />
              <span>Integrity verified — blob matches Walrus storage</span>
            </div>
            {current.blob_id && (
              <a
                href={`https://walruscan.com/testnet/blob/${current.blob_id}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-xs text-green-300 hover:text-green-200 shrink-0 ml-3 transition-colors"
              >
                <span>Walrus Scan</span>
                <ExternalLinkIcon size={11} />
              </a>
            )}
          </div>
        )}

        {error && <p className="text-sm text-red-400 mb-3">{error}</p>}

        <div className="flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded bg-slate-700 hover:bg-slate-600">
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
