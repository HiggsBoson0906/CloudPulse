import { Request, Response } from "express";
import * as workspacesRepo from "../db/repositories/workspaces.repo";
import { config } from "../config";
import { isValidUUID } from "./services.controller";
import { AuthRole } from "../types/auth.types";
import { DEFAULT_WORKSPACE_ID } from "../types/workspace.types";

const VALID_ROLES: readonly AuthRole[] = ["viewer", "operator", "admin"];

export async function getWorkspaceHandler(req: Request, res: Response): Promise<void> {
  try {
    const workspaceId = req.user?.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const workspace = await workspacesRepo.getWorkspaceById(workspaceId);
    const serviceCount = await workspacesRepo.countWorkspaceServices(workspaceId);

    res.status(200).json({
      id: workspaceId,
      name: workspace?.name ?? "Public Demo Workspace",
      slug: workspace?.slug ?? "public-demo",
      isPublicDemo: workspace?.isPublicDemo ?? workspaceId === DEFAULT_WORKSPACE_ID,
      serviceCount,
      maxServices:
        workspaceId === DEFAULT_WORKSPACE_ID ? null : config.limits.maxServicesPerWorkspace,
      minCheckIntervalSeconds:
        workspaceId === DEFAULT_WORKSPACE_ID ? 1 : config.limits.minCheckIntervalSeconds,
    });
  } catch (error: unknown) {
    console.error("[Controller] getWorkspaceHandler failed:", error);
    res.status(500).json({ error: "Failed to retrieve workspace information" });
  }
}

export async function listWorkspaceKeysHandler(req: Request, res: Response): Promise<void> {
  try {
    const workspaceId = req.user?.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const keys = await workspacesRepo.listWorkspaceApiKeys(workspaceId);
    res.status(200).json(keys);
  } catch (error: unknown) {
    console.error("[Controller] listWorkspaceKeysHandler failed:", error);
    res.status(500).json({ error: "Failed to list workspace API keys" });
  }
}

export async function createWorkspaceKeyHandler(req: Request, res: Response): Promise<void> {
  try {
    const workspaceId = req.user?.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const body = req.body as Record<string, unknown>;

    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "Request body must be a JSON object" });
      return;
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const role = body.role;
    const rawKey = typeof body.key === "string" ? body.key.trim() : undefined;

    if (!name || name.length > 120) {
      res.status(400).json({
        error: "Validation failed",
        details: ["Field 'name' is required (1-120 characters)"],
      });
      return;
    }

    if (!VALID_ROLES.includes(role as AuthRole)) {
      res.status(400).json({
        error: "Validation failed",
        details: [`Field 'role' must be one of: ${VALID_ROLES.join(", ")}`],
      });
      return;
    }

    if (rawKey !== undefined && rawKey.length > 200) {
      res.status(400).json({
        error: "Validation failed",
        details: ["Field 'key' cannot exceed 200 characters"],
      });
      return;
    }

    const created = await workspacesRepo.createWorkspaceApiKey({
      workspaceId,
      name,
      role: role as AuthRole,
      rawKey: rawKey && rawKey.length > 0 ? rawKey : undefined,
      createdByUserId: req.user?.userId,
    });

    res.status(201).json({
      key: created.record,
      rawKey: created.rawKey,
    });
  } catch (error: unknown) {
    if (error instanceof workspacesRepo.KeyConflictError) {
      res.status(409).json({ error: "Conflict", message: error.message });
      return;
    }
    console.error("[Controller] createWorkspaceKeyHandler failed:", error);
    res.status(500).json({ error: "Failed to create workspace API key" });
  }
}

export async function deleteWorkspaceKeyHandler(req: Request, res: Response): Promise<void> {
  try {
    const workspaceId = req.user?.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const rawId = req.params.id;
    const id = typeof rawId === "string" ? rawId : "";

    if (!isValidUUID(id)) {
      res.status(400).json({ error: "Invalid API key ID. Must be a valid UUID" });
      return;
    }

    const deleted = await workspacesRepo.deleteWorkspaceApiKey(id, workspaceId);
    if (!deleted) {
      res.status(404).json({ error: `API key with ID '${id}' not found in this workspace` });
      return;
    }

    res.status(204).send();
  } catch (error: unknown) {
    console.error("[Controller] deleteWorkspaceKeyHandler failed:", error);
    res.status(500).json({ error: "Failed to delete workspace API key" });
  }
}
