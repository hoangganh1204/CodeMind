'use client';
// T070: Memory entry list — filters, search, entry cards, detail modal

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { apiClient, type MemoryEntry, type Project } from '@/lib/api-client';
import { MemoryCard } from '@/components/MemoryCard';
import { MemoryDetail } from '@/components/MemoryDetail';
import { SearchBar } from '@/components/SearchBar';

const CATEGORIES = ['architecture', 'bug_fix', 'refactor', 'api_contract', 'data_model', 'deployment', 'security'];

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const [project, setProject] = useState<Project | null>(null);
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [selected, setSelected] = useState<MemoryEntry | null>(null);
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadEntries = useCallback(async (cat?: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.listMemory(id, { category: cat, limit: 50 });
      setEntries(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load memory');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    apiClient.getProject(id).then(setProject).catch(() => null);
    void loadEntries();
  }, [id, loadEntries]);

  async function handleSearch(query: string) {
    setSearching(true);
    setError(null);
    try {
      const data = await apiClient.searchMemory(id, query, 20);
      setEntries(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearching(false);
    }
  }

  function handleCategoryFilter(cat: string) {
    const next = cat === category ? '' : cat;
    setCategory(next);
    void loadEntries(next || undefined);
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
        <Link
          href={`/projects/${id}/members`}
          className="text-sm text-slate-400 hover:text-slate-200"
        >
          Members
        </Link>
      </div>

      <div className="mb-4">
        <SearchBar onSearch={(q) => void handleSearch(q)} placeholder="Search memory entries…" />
      </div>

      <div className="flex flex-wrap gap-2 mb-5">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => handleCategoryFilter(cat)}
            className={`text-xs px-3 py-1 rounded-full border transition-colors ${
              category === cat
                ? 'bg-indigo-600 border-indigo-500 text-white'
                : 'bg-slate-800 border-slate-600 text-slate-300 hover:border-indigo-500'
            }`}
          >
            {cat.replace('_', ' ')}
          </button>
        ))}
        {category && (
          <button
            onClick={() => handleCategoryFilter('')}
            className="text-xs px-3 py-1 rounded-full border border-slate-600 text-slate-400 hover:text-slate-200"
          >
            Clear filter
          </button>
        )}
      </div>

      {error && (
        <div className="bg-red-900/30 border border-red-700 rounded-lg px-4 py-3 text-sm text-red-300 mb-4">
          {error}
        </div>
      )}

      {loading || searching ? (
        <div className="text-center py-12 text-slate-400 text-sm">
          {searching ? 'Searching…' : 'Loading…'}
        </div>
      ) : entries.length === 0 ? (
        <div className="text-center py-12 text-slate-400 text-sm">
          No memory entries found.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {entries.map((entry) => (
            <MemoryCard key={entry.id} entry={entry} onClick={() => setSelected(entry)} />
          ))}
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
