'use client';

import { useState, useRef, useEffect } from 'react';
import { ConnectModal, useCurrentAccount, useDisconnectWallet } from '@mysten/dapp-kit';
import { clearStoredToken } from '@/lib/api-client';

function truncate(addr: string) {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function WalletConnect() {
  return <WalletStatus />;
}

export function WalletStatus() {
  const account = useCurrentAccount();
  const { mutate: disconnect } = useDisconnectWallet();
  const [open, setOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  if (!account) {
    return (
      <ConnectModal
        trigger={
          <button className="flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors">
            <WalletIcon />
            Connect Wallet
          </button>
        }
        open={open}
        onOpenChange={setOpen}
      />
    );
  }

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setDropdownOpen((v) => !v)}
        className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-sm font-mono transition-colors"
      >
        {/* Green connected dot */}
        <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
        <span className="text-slate-100">{truncate(account.address)}</span>
        <ChevronIcon open={dropdownOpen} />
      </button>

      {dropdownOpen && (
        <div className="absolute right-0 mt-2 w-52 rounded-lg bg-slate-800 border border-slate-700 shadow-xl z-50 py-1">
          {/* Full address */}
          <div className="px-3 py-2 border-b border-slate-700">
            <p className="text-xs text-slate-400 mb-1">Connected wallet</p>
            <p className="text-xs font-mono text-slate-200 break-all">{account.address}</p>
          </div>

          {/* Disconnect */}
          <button
            onClick={() => {
              disconnect();
              clearStoredToken();
              setDropdownOpen(false);
              window.location.href = '/auth';
            }}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:bg-slate-700 transition-colors"
          >
            <DisconnectIcon />
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}

function WalletIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M16 12h2" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className={`transition-transform ${open ? 'rotate-180' : ''}`}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function DisconnectIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}
