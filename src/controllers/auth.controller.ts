import { Request, Response } from "express";
import { config } from "../config";
import { extractToken, resolveUser, ROLE_HIERARCHY } from "../middleware/auth.middleware";
import { AuthRole } from "../types/auth.types";

export interface AuthSessionResponse {
  authEnabled: boolean;
  publicReadAccess: boolean;
  authenticated: boolean;
  keyProvided: boolean;
  keyValid: boolean | null;
  role: AuthRole | null;
  effectiveRole: AuthRole | null;
  name: string;
  canRead: boolean;
  canOperate: boolean;
  canAdmin: boolean;
}

export function buildAuthSession(req: Request): {
  status: number;
  body: AuthSessionResponse & { error?: string; message?: string };
} {
  const authEnabled = config.auth.enabled;
  const publicReadAccess = config.auth.publicReadAccess;

  if (!authEnabled) {
    return {
      status: 200,
      body: {
        authEnabled: false,
        publicReadAccess: true,
        authenticated: true,
        keyProvided: false,
        keyValid: null,
        role: "admin",
        effectiveRole: "admin",
        name: "Open Access",
        canRead: true,
        canOperate: true,
        canAdmin: true,
      },
    };
  }

  const token = extractToken(req);

  if (token) {
    const user = resolveUser(token);
    if (!user) {
      return {
        status: 401,
        body: {
          error: "Authentication failed",
          message: "Invalid API key or token",
          authEnabled: true,
          publicReadAccess,
          authenticated: false,
          keyProvided: true,
          keyValid: false,
          role: null,
          effectiveRole: publicReadAccess ? "viewer" : null,
          name: "Invalid Credentials",
          canRead: publicReadAccess,
          canOperate: false,
          canAdmin: false,
        },
      };
    }

    const level = ROLE_HIERARCHY[user.role];
    return {
      status: 200,
      body: {
        authEnabled: true,
        publicReadAccess,
        authenticated: true,
        keyProvided: true,
        keyValid: true,
        role: user.role,
        effectiveRole: user.role,
        name: user.name,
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
      publicReadAccess,
      authenticated: false,
      keyProvided: false,
      keyValid: null,
      role: null,
      effectiveRole: publicReadAccess ? "viewer" : null,
      name: publicReadAccess ? "Public Viewer" : "Unauthenticated",
      canRead: publicReadAccess,
      canOperate: false,
      canAdmin: false,
    },
  };
}

export function getAuthSessionHandler(req: Request, res: Response): void {
  const { status, body } = buildAuthSession(req);
  res.status(status).json(body);
}
