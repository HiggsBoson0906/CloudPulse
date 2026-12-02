import { Request, Response } from "express";
import { config } from "../config";
import {
  extractToken,
  resolveAuthenticatedUser,
  ROLE_HIERARCHY,
} from "../middleware/auth.middleware";
import * as workspacesRepo from "../db/repositories/workspaces.repo";
import { AuthMethod, AuthRole } from "../types/auth.types";
import { DEFAULT_WORKSPACE_ID } from "../types/workspace.types";

export interface AuthSessionResponse {
  authEnabled: boolean;
  neonAuthEnabled: boolean;
  publicReadAccess: boolean;
  authenticated: boolean;
  keyProvided: boolean;
  keyValid: boolean | null;
  role: AuthRole | null;
  effectiveRole: AuthRole | null;
  authMethod: AuthMethod | null;
  name: string;
  workspaceId: string | null;
  workspaceName: string | null;
  isPublicDemo: boolean;
  user: {
    id: string;
    email?: string;
    name: string;
  } | null;
  canRead: boolean;
  canOperate: boolean;
  canAdmin: boolean;
}

async function resolveWorkspaceMeta(workspaceId: string): Promise<{
  workspaceName: string;
  isPublicDemo: boolean;
}> {
  try {
    const ws = await workspacesRepo.getWorkspaceById(workspaceId);
    if (ws) {
      return { workspaceName: ws.name, isPublicDemo: ws.isPublicDemo };
    }
  } catch {
    // Fallback if DB is not connected (e.g. unit tests)
  }
  return {
    workspaceName:
      workspaceId === DEFAULT_WORKSPACE_ID ? "Public Demo Workspace" : "Personal Workspace",
    isPublicDemo: workspaceId === DEFAULT_WORKSPACE_ID,
  };
}

export async function buildAuthSession(req: Request): Promise<{
  status: number;
  body: AuthSessionResponse & { error?: string; message?: string };
}> {
  const authEnabled = config.auth.enabled;
  const neonAuthEnabled = Boolean(config.auth.neonAuthBaseUrl);
  const publicReadAccess = config.auth.publicReadAccess;

  if (!authEnabled) {
    const wsMeta = await resolveWorkspaceMeta(DEFAULT_WORKSPACE_ID);
    return {
      status: 200,
      body: {
        authEnabled: false,
        neonAuthEnabled,
        publicReadAccess: true,
        authenticated: true,
        keyProvided: false,
        keyValid: null,
        role: "admin",
        effectiveRole: "admin",
        authMethod: "auth-disabled",
        name: "Open Access",
        workspaceId: DEFAULT_WORKSPACE_ID,
        workspaceName: wsMeta.workspaceName,
        isPublicDemo: wsMeta.isPublicDemo,
        user: null,
        canRead: true,
        canOperate: true,
        canAdmin: true,
      },
    };
  }

  const token = extractToken(req);

  if (token) {
    const user = await resolveAuthenticatedUser(token);
    if (!user) {
      return {
        status: 401,
        body: {
          error: "Authentication failed",
          message: "Invalid API key or token",
          authEnabled: true,
          neonAuthEnabled,
          publicReadAccess,
          authenticated: false,
          keyProvided: true,
          keyValid: false,
          role: null,
          effectiveRole: publicReadAccess ? "viewer" : null,
          authMethod: null,
          name: "Invalid Credentials",
          workspaceId: publicReadAccess ? DEFAULT_WORKSPACE_ID : null,
          workspaceName: publicReadAccess ? "Public Demo Workspace" : null,
          isPublicDemo: publicReadAccess,
          user: null,
          canRead: publicReadAccess,
          canOperate: false,
          canAdmin: false,
        },
      };
    }

    const level = ROLE_HIERARCHY[user.role];
    const wsMeta = await resolveWorkspaceMeta(user.workspaceId);
    return {
      status: 200,
      body: {
        authEnabled: true,
        neonAuthEnabled,
        publicReadAccess,
        authenticated: true,
        keyProvided: true,
        keyValid: true,
        role: user.role,
        effectiveRole: user.role,
        authMethod: user.authMethod ?? null,
        name: user.name,
        workspaceId: user.workspaceId,
        workspaceName: wsMeta.workspaceName,
        isPublicDemo: wsMeta.isPublicDemo,
        user: user.userId
          ? { id: user.userId, email: user.email, name: user.name }
          : null,
        canRead: level >= ROLE_HIERARCHY.viewer,
        canOperate: level >= ROLE_HIERARCHY.operator,
        canAdmin: level >= ROLE_HIERARCHY.admin,
      },
    };
  }

  return {
    status: 200,
    body: {
      authEnabled: true,
      neonAuthEnabled,
      publicReadAccess,
      authenticated: false,
      keyProvided: false,
      keyValid: null,
      role: null,
      effectiveRole: publicReadAccess ? "viewer" : null,
      authMethod: publicReadAccess ? "public-read" : null,
      name: publicReadAccess ? "Public Viewer" : "Unauthenticated",
      workspaceId: publicReadAccess ? DEFAULT_WORKSPACE_ID : null,
      workspaceName: publicReadAccess ? "Public Demo Workspace" : null,
      isPublicDemo: publicReadAccess,
      user: null,
      canRead: publicReadAccess,
      canOperate: false,
      canAdmin: false,
    },
  };
}

export async function getAuthSessionHandler(req: Request, res: Response): Promise<void> {
  const { status, body } = await buildAuthSession(req);
  res.status(status).json(body);
}
