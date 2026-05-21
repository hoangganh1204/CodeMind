// T072: CategoryBadge component

const CATEGORY_COLORS: Record<string, string> = {
  architectural_decision: 'bg-purple-900 text-purple-200',
  convention: 'bg-blue-900 text-blue-200',
  domain_knowledge: 'bg-green-900 text-green-200',
  bug_fix: 'bg-red-900 text-red-200',
  tech_debt: 'bg-yellow-900 text-yellow-200',
  security_note: 'bg-orange-900 text-orange-200',
  performance_note: 'bg-cyan-900 text-cyan-200',
};

const CATEGORY_LABELS: Record<string, string> = {
  architectural_decision: 'Architecture',
  convention: 'Convention',
  domain_knowledge: 'Domain',
  bug_fix: 'Bug Fix',
  tech_debt: 'Tech Debt',
  security_note: 'Security',
  performance_note: 'Performance',
};

export function CategoryBadge({ category }: { category: string }) {
  const color = CATEGORY_COLORS[category] ?? 'bg-slate-700 text-slate-300';
  const label = CATEGORY_LABELS[category] ?? category;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${color}`}>
      {label}
    </span>
  );
}
