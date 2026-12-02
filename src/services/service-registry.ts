import * as servicesRepo from "../db/repositories/services.repo";
import * as workspacesRepo from "../db/repositories/workspaces.repo";
import { cacheService } from "../redis/cache.service";
import { config } from "../config";
import {
  CreateServiceInput,
  ServiceRecord,
  UpdateServiceInput,
} from "../types/service.types";
import { DEFAULT_WORKSPACE_ID } from "../types/workspace.types";

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

export class QuotaExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuotaExceededError";
  }
}

export async function createService(input: CreateServiceInput): Promise<ServiceRecord> {
  const workspaceId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;

  // Enforce per-workspace service quota for user workspaces (protects shared free-tier workers)
  if (workspaceId !== DEFAULT_WORKSPACE_ID) {
    const currentCount = await workspacesRepo.countWorkspaceServices(workspaceId);
    if (currentCount >= config.limits.maxServicesPerWorkspace) {
      throw new QuotaExceededError(
        `Workspace limit reached (${config.limits.maxServicesPerWorkspace} monitored services max). Delete an existing service to add a new one.`
      );
    }
  }

  // Check for duplicate service registration in the same workspace & environment
  const existing = await servicesRepo.findByNameAndEnvironment(
    input.name,
    input.environment,
    workspaceId
  );
  if (existing) {
    throw new ConflictError(
      `A service with name '${input.name}' is already registered in environment '${input.environment}'`
    );
  }

  const created = await servicesRepo.createService({ ...input, workspaceId });
  await cacheService.invalidateServiceCache(created.id, workspaceId);
  return created;
}

export async function listServices(filter?: {
  workspaceId?: string;
  environment?: string;
  isEnabled?: boolean;
}): Promise<ServiceRecord[]> {
  return servicesRepo.listServices(filter);
}

export async function getServiceById(
  id: string,
  workspaceId?: string
): Promise<ServiceRecord | null> {
  return servicesRepo.getServiceById(id, workspaceId);
}

export async function updateService(
  id: string,
  input: UpdateServiceInput,
  workspaceId?: string
): Promise<ServiceRecord | null> {
  if (input.name) {
    const existing = await servicesRepo.getServiceById(id, workspaceId);
    if (existing) {
      const targetEnv = input.environment ?? existing.environment;
      const duplicate = await servicesRepo.findByNameAndEnvironment(
        input.name,
        targetEnv,
        existing.workspaceId
      );
      if (duplicate && duplicate.id !== id) {
        throw new ConflictError(
          `A service with name '${input.name}' already exists in environment '${targetEnv}'`
        );
      }
    }
  }

  const updated = await servicesRepo.updateService(id, input, workspaceId);
  if (updated) {
    await cacheService.invalidateServiceCache(id, updated.workspaceId);
  }
  return updated;
}

export async function deleteService(id: string, workspaceId?: string): Promise<boolean> {
  const existing = await servicesRepo.getServiceById(id, workspaceId);
  const deleted = await servicesRepo.deleteService(id, workspaceId);
  if (deleted) {
    await cacheService.invalidateServiceCache(id, existing?.workspaceId ?? workspaceId);
  }
  return deleted;
}
