'use client';
// T069: Project list page — name + member count + entry count + "New Project" button

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiClient, getStoredToken, type Project } from '@/lib/api-client';

export default function Home() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!getStoredToken()) {
      router.push('/auth');
      return;
    }
    apiClient.listProjects()
      .then(setProjects)
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [router]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-slate-400 text-sm">Loading projects…</div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-semibold text-slate-100">Projects</h1>
        <Link
          href="/projects/new"
          className="px-4 py-2 text-sm bg-indigo-600 hover:bg-indigo-500 rounded-lg font-medium"
        >
          + New Project
        </Link>
      </div>

      {error && (
        <div className="bg-red-900/30 border border-red-700 rounded-lg px-4 py-3 text-sm text-red-300 mb-4">
          {error}
        </div>
      )}

      {projects.length === 0 ? (
        <div className="text-center py-16 text-slate-400">
          <p className="text-sm">No projects yet.</p>
          <Link href="/projects/new" className="text-indigo-400 hover:underline text-sm mt-2 inline-block">
            Create your first project
          </Link>
        </div>
      ) : (
        <div className="grid gap-3">
          {projects.map((project) => (
            <Link
              key={project.id}
              href={`/projects/${project.id}`}
              className="block bg-slate-800 border border-slate-700 rounded-lg px-5 py-4 hover:border-indigo-500 transition-colors"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-medium text-slate-100">{project.name}</h2>
                  {project.description && (
                    <p className="text-slate-400 text-xs mt-0.5 line-clamp-1">{project.description}</p>
                  )}
                </div>
                <span
                  className={`text-xs px-2 py-0.5 rounded-full ${
                    project.visibility === 'public'
                      ? 'bg-green-900/40 text-green-300'
                      : 'bg-slate-700 text-slate-400'
                  }`}
                >
                  {project.visibility}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
