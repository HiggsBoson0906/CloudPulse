import crypto from "crypto";
import { query } from "../pool";
import { AuthRole } from "../../types/auth.types";
import {
  DEFAULT_WORKSPACE_ID,
  WorkspaceApiKeyRecord,
  WorkspaceApiKeyRow,
  WorkspaceRecord,
  WorkspaceRow,
} from "../../types/workspace.types";

export function mapRowToWorkspace(row: WorkspaceRow): WorkspaceRecord {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    ownerUserId: row.owner_user_id,
    isPublicDemo: row.is_public_demo,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function mapRowToWorkspaceApiKey(row: WorkspaceApiKeyRow): WorkspaceApiKeyRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    role: row.role as AuthRole,
    keyHint: row.key_hint,
    createdByUserId: row.created_by_user_id,
    lastUsedAt: row.last_used_at ? row.last_used_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

export function computeKeyLookupDigest(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey, "utf8").digest("hex");
}

export function createKeyHint(rawKey: string): string {
  const trimmed = rawKey;
  if (trimmed.length <= 4) {
    return `${trimmed[0] || "*"}***`;
  }
  if (trimmed.length <= 10) {
    return `${trimmed.slice(0, 2)}***${trimmed.slice(-1)}`;
  }
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export function hashApiKeySecret(rawKey: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(rawKey, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyApiKeySecret(rawKey: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const actualBuf = crypto.scryptSync(rawKey, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export async function getWorkspaceById(id: string): Promise<WorkspaceRecord | null> {
  const result = await query<WorkspaceRow>(
    `SELECT id, name, slug, owner_user_id, is_public_demo, created_at, updated_at
     FROM workspaces
     WHERE id = $1;`,
    [id]
  );
  if (result.rows.length === 0) return null;
  return mapRowToWorkspace(result.rows[0]);
}

export async function countWorkspaceServices(workspaceId: string): Promise<number> {
  const result = await query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM services WHERE workspace_id = $1;`,
    [workspaceId]
  );
  return result.rows[0]?.count ?? 0;
}

export async function ensureWorkspaceForUser(
  userId: string,
  email?: string,
  displayName?: string
): Promise<WorkspaceRecord> {
  const existing = await query<WorkspaceRow>(
    `SELECT id, name, slug, owner_user_id, is_public_demo, created_at, updated_at
     FROM workspaces
     WHERE owner_user_id = $1;`,
    [userId]
  );
  if (existing.rows.length > 0) {
    return mapRowToWorkspace(existing.rows[0]);
  }

  const baseLabel = (displayName || email?.split("@")[0] || "Personal").trim();
  const workspaceName = `${baseLabel}'s Workspace`.slice(0, 255);
  const slugBase = baseLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "user";
  const uniqueSuffix = crypto.createHash("sha256").update(userId).digest("hex").slice(0, 10);
  const slug = `${slugBase}-${uniqueSuffix}`;

  const inserted = await query<WorkspaceRow>(
    `INSERT INTO workspaces (name, slug, owner_user_id, is_public_demo)
     VALUES ($1, $2, $3, false)
     ON CONFLICT (owner_user_id) DO UPDATE
       SET updated_at = workspaces.updated_at
     RETURNING id, name, slug, owner_user_id, is_public_demo, created_at, updated_at;`,
    [workspaceName, slug, userId]
  );

  return mapRowToWorkspace(inserted.rows[0]);
}

export class KeyConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KeyConflictError";
  }
}

export async function createWorkspaceApiKey(input: {
  workspaceId: string;
  name: string;
  role: AuthRole;
  rawKey?: string;
  createdByUserId?: string;
}): Promise<{ record: WorkspaceApiKeyRecord; rawKey: string }> {
  const rawKey =
    input.rawKey && input.rawKey.length > 0
      ? input.rawKey
      : `cp_${crypto.randomBytes(24).toString("hex")}`;

  const lookupDigest = computeKeyLookupDigest(rawKey);
  const keyHash = hashApiKeySecret(rawKey);
  const keyHint = createKeyHint(rawKey);

  try {
    const result = await query<WorkspaceApiKeyRow>(
      `INSERT INTO workspace_api_keys (
        workspace_id,
        name,
        role,
        key_hash,
        lookup_digest,
        key_hint,
        created_by_user_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id, workspace_id, name, role, key_hash, lookup_digest, key_hint, created_by_user_id, last_used_at, created_at;`,
      [
        input.workspaceId,
        input.name,
        input.role,
        keyHash,
        lookupDigest,
        keyHint,
        input.createdByUserId ?? null,
      ]
    );
    return {
      record: mapRowToWorkspaceApiKey(result.rows[0]),
      rawKey,
    };
  } catch (err: unknown) {
    if (typeof err === "object" && err !== null && "code" in err && (err as { code: string }).code === "23505") {
      throw new KeyConflictError("This API key/passphrase is already in use. Please choose a more unique key.");
    }
    throw err;
  }
}

export async function verifyWorkspaceApiKey(rawKey: string): Promise<WorkspaceApiKeyRow | null> {
  if (!rawKey) return null;
  const digest = computeKeyLookupDigest(rawKey);

  const result = await query<WorkspaceApiKeyRow>(
    `SELECT id, workspace_id, name, role, key_hash, lookup_digest, key_hint, created_by_user_id, last_used_at, created_at
     FROM workspace_api_keys
     WHERE lookup_digest = $1
     LIMIT 1;`,
    [digest]
  );

  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  if (!verifyApiKeySecret(rawKey, row.key_hash)) {
    return null;
  }

  // Update last_used_at in background without blocking request latency
  void query(`UPDATE workspace_api_keys SET last_used_at = NOW() WHERE id = $1;`, [row.id]).catch(() => {});
  return row;
}

export async function listWorkspaceApiKeys(workspaceId: string): Promise<WorkspaceApiKeyRecord[]> {
  const result = await query<WorkspaceApiKeyRow>(
    `SELECT id, workspace_id, name, role, key_hash, lookup_digest, key_hint, created_by_user_id, last_used_at, created_at
     FROM workspace_api_keys
     WHERE workspace_id = $1
     ORDER BY created_at DESC;`,
    [workspaceId]
  );
  return result.rows.map(mapRowToWorkspaceApiKey);
}

export async function deleteWorkspaceApiKey(id: string, workspaceId: string): Promise<boolean> {
  const result = await query(
    `DELETE FROM workspace_api_keys WHERE id = $1 AND workspace_id = $2;`,
    [id, workspaceId]
  );
  return (result.rowCount ?? 0) > 0;
}

export { DEFAULT_WORKSPACE_ID };
