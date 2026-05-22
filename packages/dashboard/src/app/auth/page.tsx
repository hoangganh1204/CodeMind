'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiClient, setStoredToken } from '@/lib/api-client';

const DEMO_WALLET = '0x0000000000000000000000000000000000000000000000000000000000000001';

export default function AuthPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignIn() {
    setLoading(true);
    setError(null);
    try {
      const { message } = await apiClient.getNonce(DEMO_WALLET);
      // Prototype: backend accepts any non-empty signature
      const { token } = await apiClient.verify(DEMO_WALLET, message);
      setStoredToken(token);
      router.push('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-900">
      <div className="bg-slate-800 border border-slate-700 rounded-xl p-8 w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-indigo-400 mb-2">CodeMind</h1>
          <p className="text-slate-400 text-sm">Sign in with your Sui wallet</p>
        </div>

        <div className="space-y-4">
          <div className="bg-slate-900 rounded-lg px-4 py-3 text-xs font-mono text-slate-300 break-all">
            {DEMO_WALLET}
          </div>
          {error && <p className="text-sm text-red-400 text-center">{error}</p>}
          <button
            onClick={() => void handleSignIn()}
            disabled={loading}
            className="w-full py-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-medium text-sm disabled:opacity-50"
          >
            {loading ? 'Signing…' : 'Sign In'}
          </button>
        </div>
      </div>
    </div>
  );
}
