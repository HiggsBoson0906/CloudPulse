import { Router } from "express";
import { getAuthSessionHandler } from "../controllers/auth.controller";

const router = Router();

router.get("/auth/session", getAuthSessionHandler);

export default router;
