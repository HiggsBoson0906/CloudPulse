import { AuthRole } from "./auth.types";

export const DEFAULT_WORKSPACE_ID = "00000000-0000-0000-0000-000000000001";

export interface WorkspaceRecord {
  id: string;
  name: string;
  slug: string;
  ownerUserId: string | null;
  isPublicDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  owner_user_id: string | null;
  is_public_demo: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface WorkspaceApiKeyRecord {
  id: string;
  workspaceId: string;
  name: string;
  role: AuthRole;
  keyHint: string;
  createdByUserId: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface WorkspaceApiKeyRow {
  id: string;
  workspace_id: string;
  name: string;
  role: string;
  key_hash: string;
  lookup_digest: string;
  key_hint: string;
  created_by_user_id: string | null;
  last_used_at: Date | null;
  created_at: Date;
}
