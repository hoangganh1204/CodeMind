'use client';
// T072: WalletConnect + WalletStatus components

import { ConnectButton, useCurrentAccount } from '@mysten/dapp-kit';
import { truncateAddress } from '@codemind/shared';

export function WalletConnect() {
  return <ConnectButton />;
}

export function WalletStatus() {
  const account = useCurrentAccount();
  if (!account) {
    return (
      <div className="flex items-center gap-3">
        <span className="text-sm text-slate-400">Not connected</span>
        <ConnectButton />
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3">
      <span className="text-sm font-mono text-slate-300">{truncateAddress(account.address)}</span>
      <ConnectButton />
    </div>
  );
}
