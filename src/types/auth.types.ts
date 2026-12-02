export type AuthRole = "admin" | "operator" | "viewer";

export type AuthMethod =
  | "neon-auth"
  | "workspace-key"
  | "global-key"
  | "public-read"
  | "auth-disabled";

export interface AuthenticatedUser {
  role: AuthRole;
  keyId: string;
  name: string;
  workspaceId: string;
  userId?: string;
  email?: string;
  authMethod?: AuthMethod;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
