'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const links = [
  { href: '/', label: 'Projects' },
  { href: '/settings', label: 'Settings' },
];

export function SidebarNav() {
  const pathname = usePathname();

  return (
    <nav className="flex-1 px-2 py-4 space-y-1 text-sm">
      {links.map(({ href, label }) => {
        const active = href === '/'
          ? pathname === '/' || pathname.startsWith('/projects')
          : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={`flex items-center gap-2 px-3 py-2 rounded transition-colors ${
              active
                ? 'bg-indigo-600 text-white font-medium'
                : 'text-slate-400 hover:bg-slate-700 hover:text-slate-100'
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
