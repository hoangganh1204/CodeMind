'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ConnectModal, useCurrentAccount, useSignPersonalMessage } from '@mysten/dapp-kit';
import { apiClient, setStoredToken, getStoredToken } from '@/lib/api-client';

function truncate(addr: string) {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export default function AuthPage() {
  const router = useRouter();
  const account = useCurrentAccount();
  const { mutateAsync: signMessage } = useSignPersonalMessage();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);

  // Already signed in → go home
  useEffect(() => {
    if (getStoredToken()) router.replace('/');
  }, [router]);

  // Wallet just connected → auto sign-in
  useEffect(() => {
    if (account && !getStoredToken()) {
      void handleSignIn();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.address]);

  async function handleSignIn() {
    if (!account) return;
    setLoading(true);
    setError(null);
    try {
      const { message } = await apiClient.getNonce(account.address);
      const { signature } = await signMessage({
        message: new TextEncoder().encode(message),
      });
      const { token } = await apiClient.verify(account.address, signature);
      setStoredToken(token);
      router.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-900">
      <div className="bg-slate-800 border border-slate-700 rounded-xl p-8 w-full max-w-sm shadow-2xl">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-indigo-600 mb-3">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="5" width="20" height="14" rx="2" />
              <path d="M16 12h2" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-white mb-1">CodeMind</h1>
          <p className="text-slate-400 text-sm">Sign in with your Sui wallet</p>
        </div>

        {!account ? (
          /* Step 1: connect wallet */
          <ConnectModal
            trigger={
              <button className="w-full flex items-center justify-center gap-2 py-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-medium text-sm transition-colors">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="5" width="20" height="14" rx="2" />
                  <path d="M16 12h2" />
                </svg>
                Connect Wallet
              </button>
            }
            open={connectOpen}
            onOpenChange={setConnectOpen}
          />
        ) : loading ? (
          /* Step 2: signing in progress */
          <div className="flex flex-col items-center gap-3 py-2">
            <div className="flex items-center gap-2 text-sm text-slate-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
              <span className="font-mono">{truncate(account.address)}</span>
            </div>
            <div className="flex items-center gap-2 text-slate-400 text-sm">
              <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12a9 9 0 1 1-6.219-8.56" />
              </svg>
              Awaiting signature…
            </div>
          </div>
        ) : (
          /* Step 2b: error — show retry */
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm text-slate-300 justify-center">
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
              <span className="font-mono">{truncate(account.address)}</span>
            </div>
            {error && <p className="text-sm text-red-400 text-center">{error}</p>}
            <button
              onClick={() => void handleSignIn()}
              className="w-full py-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-medium text-sm transition-colors"
            >
              Try again
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
