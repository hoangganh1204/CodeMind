'use client';
// T071: Member list — invite form, change role, remove member (owner only)

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useCurrentAccount } from '@mysten/dapp-kit';
import { apiClient, type Member } from '@/lib/api-client';

const ROLES = ['owner', 'editor', 'viewer'] as const;
type Role = typeof ROLES[number];

function truncate(address: string) {
  return `${address.slice(0, 8)}…${address.slice(-6)}`;
}

export default function MembersPage() {
  const { id } = useParams<{ id: string }>();
  const account = useCurrentAccount();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Invite form
  const [inviteWallet, setInviteWallet] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('viewer');
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const myWallet = account?.address ?? '';
  const myRole = members.find((m) => m.wallet_address === myWallet)?.role;
  const isOwner = myRole === 'owner';

  useEffect(() => {
    apiClient.listMembers(id)
      .then(setMembers)
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteWallet.trim()) return;
    setInviting(true);
    setInviteError(null);
    try {
      const member = await apiClient.addMember(id, { wallet_address: inviteWallet.trim(), role: inviteRole });
      setMembers((prev) => [...prev, member]);
      setInviteWallet('');
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Failed to invite member');
    } finally {
      setInviting(false);
    }
  }

  async function handleChangeRole(wallet: string, role: Role) {
    try {
      const updated = await apiClient.changeRole(id, wallet, role);
      setMembers((prev) => prev.map((m) => (m.wallet_address === wallet ? updated : m)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change role');
    }
  }

  async function handleRemove(wallet: string) {
    try {
      await apiClient.removeMember(id, wallet);
      setMembers((prev) => prev.filter((m) => m.wallet_address !== wallet));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member');
    }
  }

  return (
    <div className="max-w-2xl">
      <div className="flex items-center gap-3 mb-6">
        <Link href={`/projects/${id}`} className="text-slate-400 hover:text-slate-200 text-sm">← Memory</Link>
        <h1 className="text-xl font-semibold text-slate-100">Members</h1>
      </div>

      {error && (
        <div className="bg-red-900/30 border border-red-700 rounded-lg px-4 py-3 text-sm text-red-300 mb-4">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-slate-400 text-sm">Loading…</div>
      ) : (
        <div className="space-y-2 mb-8">
          {members.map((member) => (
            <div
              key={member.id}
              className="flex items-center justify-between bg-slate-800 border border-slate-700 rounded-lg px-4 py-3"
            >
              <div>
                <p className="text-sm font-mono text-slate-200">{truncate(member.wallet_address)}</p>
                <p className="text-xs text-slate-500 font-mono">{member.wallet_address}</p>
              </div>
              <div className="flex items-center gap-2">
                {isOwner && member.wallet_address !== myWallet ? (
                  <>
                    <select
                      value={member.role}
                      onChange={(e) => void handleChangeRole(member.wallet_address, e.target.value as Role)}
                      className="text-xs bg-slate-700 border border-slate-600 rounded px-2 py-1 text-slate-200"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                    <button
                      onClick={() => void handleRemove(member.wallet_address)}
                      className="text-xs text-red-400 hover:text-red-300 px-2 py-1"
                    >
                      Remove
                    </button>
                  </>
                ) : (
                  <span className="text-xs text-slate-400 capitalize px-2 py-1 bg-slate-700 rounded">
                    {member.role}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {isOwner && (
        <div className="bg-slate-800 border border-slate-700 rounded-lg p-4">
          <h2 className="text-sm font-medium text-slate-200 mb-3">Invite Member</h2>
          <form onSubmit={(e) => void handleInvite(e)} className="space-y-3">
            <input
              type="text"
              value={inviteWallet}
              onChange={(e) => setInviteWallet(e.target.value)}
              placeholder="0x… wallet address"
              className="w-full bg-slate-700 border border-slate-600 rounded-lg px-4 py-2.5 text-sm font-mono text-slate-100 placeholder-slate-400 focus:outline-none focus:border-indigo-500"
            />
            <div className="flex gap-3">
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as Role)}
                className="bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-200"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
              <button
                type="submit"
                disabled={inviting || !inviteWallet.trim()}
                className="flex-1 px-4 py-2 text-sm bg-indigo-600 hover:bg-indigo-500 rounded-lg font-medium disabled:opacity-50"
              >
                {inviting ? 'Inviting…' : 'Invite'}
              </button>
            </div>
            {inviteError && <p className="text-sm text-red-400">{inviteError}</p>}
          </form>
        </div>
      )}
    </div>
  );
}
