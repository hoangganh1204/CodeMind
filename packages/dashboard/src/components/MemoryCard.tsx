'use client';
// T072: MemoryCard component

import { CategoryBadge } from './CategoryBadge';
import { ConfidenceIndicator } from './ConfidenceIndicator';
import type { MemoryEntry } from '@/lib/api-client';

interface MemoryCardProps {
  entry: MemoryEntry;
  onClick?: () => void;
}

export function MemoryCard({ entry, onClick }: MemoryCardProps) {
  return (
    <div
      className="bg-slate-800 border border-slate-700 rounded-lg p-4 hover:border-indigo-500 cursor-pointer transition-colors"
      onClick={onClick}
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <h3 className="font-medium text-slate-100 text-sm leading-snug">{entry.title}</h3>
        <CategoryBadge category={entry.category} />
      </div>
      <p className="text-slate-400 text-xs mb-3 line-clamp-2">{entry.summary}</p>
      <div className="flex items-center justify-between">
        <ConfidenceIndicator confidence={entry.confidence} />
        {entry.related_files?.length > 0 && (
          <span className="text-xs text-slate-500 truncate max-w-[160px]">
            {entry.related_files[0]}
            {entry.related_files.length > 1 ? ` +${entry.related_files.length - 1}` : ''}
          </span>
        )}
      </div>
      {entry.tags?.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-2">
          {entry.tags.slice(0, 4).map((tag) => (
            <span key={tag} className="text-xs bg-slate-700 text-slate-300 px-1.5 py-0.5 rounded">
              {tag}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
