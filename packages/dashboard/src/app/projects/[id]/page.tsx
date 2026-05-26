'use client';
// T070+T085: Memory entry list — filters, search, entry cards, detail modal + Stale Memory section

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { apiClient, type MemoryEntry, type Project } from '@/lib/api-client';
import { MemoryCard } from '@/components/MemoryCard';
import { MemoryDetail } from '@/components/MemoryDetail';
import { SearchBar } from '@/components/SearchBar';
import { CategoryBadge } from '@/components/CategoryBadge';
import { MEMORY_CATEGORIES } from '@codemind/shared';

const CATEGORIES = [...MEMORY_CATEGORIES];
const PAGE_SIZE = 9;

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const [project, setProject] = useState<Project | null>(null);
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [staleEntries, setStaleEntries] = useState<MemoryEntry[]>([]);
  const [selected, setSelected] = useState<MemoryEntry | null>(null);
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isSearchMode, setIsSearchMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filtering, setFiltering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // mode='init' → full loading screen | 'filter' → grid fade | 'page' → silent swap
  const loadEntries = useCallback(async (cat?: string, pageNum = 0, mode: 'init' | 'filter' | 'page' = 'init') => {
    if (mode === 'init') setLoading(true);
    else if (mode === 'filter') setFiltering(true);
    // 'page' mode: no visual effect on current grid — entries swap silently when ready
    setError(null);
    try {
      const [raw, stale] = await Promise.all([
        apiClient.listMemory(id, { category: cat, limit: PAGE_SIZE + 1, offset: pageNum * PAGE_SIZE }),
        pageNum === 0 ? apiClient.listMemory(id, { status: 'needs_review', limit: 20 }) : Promise.resolve(null),
      ]);
      // Update page + entries in the same render → no inconsistency between pagination UI and grid
      setPage(pageNum);
      setHasMore(raw.length > PAGE_SIZE);
      setEntries(raw.slice(0, PAGE_SIZE));
      if (stale !== null) setStaleEntries(stale);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load memory');
    } finally {
      setLoading(false);
      setFiltering(false);
    }
  }, [id]);

  useEffect(() => {
    apiClient.getProject(id).then(setProject).catch(() => null);
    void loadEntries();
  }, [id, loadEntries]);

  async function handleSearch(query: string) {
    if (!query.trim()) {
      setIsSearchMode(false);
      void loadEntries(category || undefined, 0, 'filter');
      return;
    }
    setIsSearchMode(true);
    setFiltering(true);
    setError(null);
    try {
      const data = await apiClient.searchMemory(id, query, 50);
      // Batch all updates together → one render
      setPage(0);
      setHasMore(false);
      setEntries(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setFiltering(false);
    }
  }

  function handleCategoryFilter(cat: string) {
    const next = cat === category ? '' : cat;
    setCategory(next);
    setIsSearchMode(false);
    void loadEntries(next || undefined, 0, 'filter');
  }

  function handlePageChange(next: number) {
    void loadEntries(category || undefined, next, 'page');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleVerified(updated: MemoryEntry) {
    setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    setSelected(updated);
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <Link href="/" className="text-slate-400 hover:text-slate-200 text-sm">← Projects</Link>
          <h1 className="text-xl font-semibold text-slate-100">{project?.name ?? 'Project'}</h1>
        </div>
        <div className="flex gap-4">
          <Link href={`/projects/${id}/members`} className="text-sm text-slate-400 hover:text-slate-200">
            Members
          </Link>
          <Link href={`/projects/${id}/settings`} className="text-sm text-slate-400 hover:text-slate-200">
            Settings
          </Link>
        </div>
      </div>

      <div className="mb-4">
        <SearchBar onSearch={(q) => void handleSearch(q)} placeholder="Search memory entries…" />
      </div>

      <div className="flex flex-wrap gap-2 mb-5 items-center">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => handleCategoryFilter(cat)}
            disabled={filtering}
            className={`text-xs px-3 py-1 rounded-full border transition-colors disabled:opacity-60 ${
              category === cat
                ? 'bg-indigo-600 border-indigo-500 text-white'
                : 'bg-slate-800 border-slate-600 text-slate-300 hover:border-indigo-500'
            }`}
          >
            {cat.replaceAll('_', ' ')}
          </button>
        ))}
        {category && (
          <button
            onClick={() => handleCategoryFilter('')}
            disabled={filtering}
            className="text-xs px-3 py-1 rounded-full border border-slate-600 text-slate-400 hover:text-slate-200 disabled:opacity-60"
          >
            Clear filter
          </button>
        )}
        {filtering && (
          <span className="text-xs text-slate-500 ml-1 animate-pulse">Filtering…</span>
        )}
      </div>

      {error && (
        <div className="bg-red-900/30 border border-red-700 rounded-lg px-4 py-3 text-sm text-red-300 mb-4">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-center py-12 text-slate-400 text-sm">Loading…</div>
      ) : entries.length === 0 ? (
        <div className="text-center py-12 text-slate-400 text-sm">No memory entries found.</div>
      ) : (
        <>
          <div className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-3 transition-opacity duration-200 ${filtering ? 'opacity-50 pointer-events-none' : 'opacity-100'}`}>
            {entries.map((entry) => (
              <MemoryCard key={entry.id} entry={entry} onClick={() => setSelected(entry)} />
            ))}
          </div>

          {/* Pagination */}
          {!isSearchMode && (page > 0 || hasMore) && (
            <div className="flex items-center justify-center gap-3 mt-8">
              {page > 0 && (
                <button
                  onClick={() => handlePageChange(page - 1)}
                  disabled={filtering}
                  className="px-3 py-1.5 text-sm rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:border-indigo-500 hover:text-white disabled:opacity-40 transition-colors"
                >
                  ← Prev
                </button>
              )}

              <div className="flex items-center gap-1">
                {Array.from({ length: page + (hasMore ? 2 : 1) }, (_, i) => i).map((p) => (
                  <button
                    key={p}
                    onClick={() => p !== page && handlePageChange(p)}
                    disabled={filtering}
                    className={`w-8 h-8 text-sm rounded-lg transition-colors disabled:cursor-default ${
                      p === page
                        ? 'bg-indigo-600 text-white font-semibold'
                        : 'bg-slate-800 border border-slate-700 text-slate-400 hover:border-indigo-500 hover:text-white'
                    }`}
                  >
                    {p + 1}
                  </button>
                ))}
                {hasMore && <span className="text-slate-600 text-sm px-1">…</span>}
              </div>

              {hasMore && (
                <button
                  onClick={() => handlePageChange(page + 1)}
                  disabled={filtering}
                  className="px-3 py-1.5 text-sm rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:border-indigo-500 hover:text-white disabled:opacity-40 transition-colors"
                >
                  Next →
                </button>
              )}
            </div>
          )}
        </>
      )}

      {/* ── Stale Memory section (T085) ─────────────────────────────────────── */}
      {staleEntries.length > 0 && (
        <div className="mt-10">
          <h2 className="text-base font-semibold text-yellow-400 mb-3 flex items-center gap-2">
            <span>⚠</span> Stale Memory ({staleEntries.length})
          </h2>
          <p className="text-xs text-slate-400 mb-4">
            These entries may be outdated. Review and approve or reject each one.
          </p>
          <div className="space-y-3">
            {staleEntries.map((entry) => (
              <StaleEntryRow
                key={entry.id}
                entry={entry}
                projectId={id}
                onResolved={(id) =>
                  setStaleEntries((prev) => prev.filter((e) => e.id !== id))
                }
              />
            ))}
          </div>
        </div>
      )}

      {selected && (
        <MemoryDetail
          entry={selected}
          onClose={() => setSelected(null)}
          onVerified={handleVerified}
        />
      )}
    </div>
  );
}

// ── StaleEntryRow ────────────────────────────────────────────────────────────

function StaleEntryRow({
  entry,
  projectId,
  onResolved,
}: {
  entry: MemoryEntry;
  projectId: string;
  onResolved: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function approve() {
    setBusy(true);
    setErr(null);
    try {
      await apiClient.patchMemory(projectId, entry.id, { status: 'superseded' });
      onResolved(entry.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    setBusy(true);
    setErr(null);
    try {
      await apiClient.patchMemory(projectId, entry.id, {
        status: 'active',
        last_verified_at: Date.now(),
      });
      onResolved(entry.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-yellow-950/20 border border-yellow-700/40 rounded-lg px-4 py-3 flex items-start gap-4">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <CategoryBadge category={entry.category} />
          <span className="text-sm font-medium text-slate-100 truncate">{entry.title}</span>
        </div>
        <p className="text-xs text-slate-400 line-clamp-2">{entry.summary}</p>
        {err && <p className="text-xs text-red-400 mt-1">{err}</p>}
      </div>
      <div className="flex gap-2 shrink-0">
        <button
          onClick={() => void approve()}
          disabled={busy}
          title="Mark as superseded (outdated)"
          className="px-3 py-1.5 text-xs bg-slate-700 hover:bg-slate-600 rounded disabled:opacity-50"
        >
          Supersede
        </button>
        <button
          onClick={() => void reject()}
          disabled={busy}
          title="Keep active and update verified timestamp"
          className="px-3 py-1.5 text-xs bg-green-800 hover:bg-green-700 rounded disabled:opacity-50"
        >
          Still valid
        </button>
      </div>
    </div>
  );
}
