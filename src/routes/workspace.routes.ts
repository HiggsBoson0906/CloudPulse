import { Router } from "express";
import {
  createWorkspaceKeyHandler,
  deleteWorkspaceKeyHandler,
  getWorkspaceHandler,
  listWorkspaceKeysHandler,
} from "../controllers/workspace.controller";
import { requireAdmin, requireViewer } from "../middleware/auth.middleware";

const router = Router();

router.get("/workspace", requireViewer, getWorkspaceHandler);
router.get("/workspace/keys", requireAdmin, listWorkspaceKeysHandler);
router.post("/workspace/keys", requireAdmin, createWorkspaceKeyHandler);
router.delete("/workspace/keys/:id", requireAdmin, deleteWorkspaceKeyHandler);

export default router;
