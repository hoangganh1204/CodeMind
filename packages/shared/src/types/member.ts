export type MemberRole = 'owner' | 'editor' | 'viewer';

export interface Member {
  id: string;
  project_id: string;
  wallet_address: string;
  role: MemberRole;
  status: 'active' | 'removed';
  created_at: number;
  created_by: string; // inviter wallet
  updated_at: number;
  updated_by: string;
}
