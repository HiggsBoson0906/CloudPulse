import express, { Express } from "express";
import authRouter from "./routes/auth.routes";
import workspaceRouter from "./routes/workspace.routes";
import healthRouter from "./routes/health.routes";
import servicesRouter from "./routes/services.routes";
import metricsRouter from "./routes/metrics.routes";
import alertsRouter from "./routes/alerts.routes";
import incidentsRouter from "./routes/incidents.routes";
import { requestLogger } from "./middleware/request-logger";
import { createRateLimiter } from "./middleware/rate-limiter";
import { errorHandler } from "./middleware/error.middleware";
import { securityHeaders } from "./middleware/security-headers";
import { corsMiddleware } from "./middleware/cors";

export function createApp(): Express {
  const app: Express = express();

  // Trust first reverse proxy hop (Render, Vercel, Cloudflare, Nginx)
  app.set("trust proxy", 1);

  // Security headers & CORS
  app.use(securityHeaders);
  app.use(corsMiddleware);

  // Parsing & logging
  app.use(express.json());
  app.use(requestLogger);

  // IP Rate limiting
  app.use(createRateLimiter({ limit: 300, windowSeconds: 60 }));

  // Mount API Routers
  app.use(authRouter);
  app.use(workspaceRouter);
  app.use(healthRouter);
  app.use(servicesRouter);
  app.use(metricsRouter);
  app.use(alertsRouter);
  app.use(incidentsRouter);

  // Global error handler
  app.use(errorHandler);

  return app;
}

const app = createApp();

export default app;
