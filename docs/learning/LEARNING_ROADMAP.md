# CloudPulse Learning Roadmap
## Zero-to-Hero Curriculum for Distributed Systems & Observability

Welcome to the **CloudPulse Master Learning Roadmap**. This curriculum guides undergraduate computer science students, junior engineers, and distributed systems enthusiasts through the end-to-end design, construction, debugging, and deployment of **CloudPulse** — an enterprise-grade, distributed service health monitoring and alerting platform.

---

## 1. Prerequisites & Environment Readiness

Before beginning the implementation chapters, ensure you have the following prerequisites installed and configured on your machine.

| Tool / Technology | Minimum Version | Purpose in CloudPulse | Verification Command |
| :--- | :--- | :--- | :--- |
| **Node.js** | `v20.0.0` (Recommended `v22.x`) | Backend runtime, workers, and frontend tooling | `node -v` |
| **npm** | `v10.0.0+` | Package management and script orchestration | `npm -v` |
| **TypeScript** | `v5.7.0+` | Static type checking and interface contracts | `npx tsc -v` |
| **Docker & Docker Compose** | Docker 24+, Compose v2 | Local container orchestration (Postgres, Redis, Kafka) | `docker --version`<br>`docker compose version` |
| **Git** | `v2.40+` | Source control and version tracking | `git --version` |
| **PostgreSQL Client (Optional)** | `psql v16` | Direct database inspection | `psql --version` |
| **Modern Browser** | Chrome, Edge, Firefox | UI interaction and DevTools inspection | — |

---

## 2. Pedagogical Progression (The 6 Phases)

The curriculum is structured into **6 distinct architectural phases** across **18 chapters**. Each phase builds directly upon the code and concepts established in prior phases.

```mermaid
flowchart TD
    P1["Phase 1: Foundations & Architecture (Ch. 1–3)"] --> P2["Phase 2: Persistence & Service Registry (Ch. 4–6)"]
    P2 --> P3["Phase 3: Resilient Caching & Probing (Ch. 7–9)"]
    P3 --> P4["Phase 4: Event Streaming & Alerting (Ch. 10–13)"]
    P4 --> P5["Phase 5: Observability Frontend Terminal (Ch. 14–15)"]
    P5 --> P6["Phase 6: Containers, Deployment & Runbook (Ch. 16–18)"]
```

---

## 3. Chapter Breakdown & Milestones

### Phase 1: Architecture, Tooling & HTTP Foundations
* **Chapter 1: CloudPulse Architectural Blueprint & System Philosophy**
  * *Milestone*: Understand the observability problem space, decoupled event architectures, and draw the system topology.
* **Chapter 2: Project Scaffolding, Tooling & Environment Configuration**
  * *Milestone*: Set up root TypeScript configuration, type-safe environment parsing (`src/config/index.ts`), startup fail-fast validation (`src/config/validator.ts`), and contextual logging (`src/utils/logger.ts`).
* **Chapter 3: Defense-in-Depth HTTP API & Middleware Architecture**
  * *Milestone*: Build the Express server (`src/app.ts`, `src/server.ts`), security headers, dynamic CORS, request logging, error handling, and health/readiness endpoints (`/health`, `/ready`).

### Phase 2: Security, Database Schema & Core Domain
* **Chapter 4: Authentication, Constant-Time Comparison & Role-Based Access Control**
  * *Milestone*: Implement timing-safe API key comparison (`crypto.timingSafeEqual`) and hierarchical RBAC (`Admin`, `Operator`, `Viewer`) in `src/middleware/auth.middleware.ts`.
* **Chapter 5: PostgreSQL Database Architecture, Connection Pooling & Migrations**
  * *Milestone*: Configure connection pooling (`src/db/pool.ts`), transactional SQL migration runner (`src/db/migrate.ts`), and author the database schema (`migrations/001_...sql`, `002_...sql`).
* **Chapter 6: The Service Registry Domain & Persistence Layer**
  * *Milestone*: Implement the service catalog CRUD API, duplicate validation, repository queries (`src/db/repositories/services.repo.ts`), and service registry business logic (`src/services/service-registry.ts`).

### Phase 3: High-Performance Caching & Resilient Probing
* **Chapter 7: Redis Caching, Atomic Rate Limiting & Graceful Degradation**
  * *Milestone*: Configure `ioredis` with fail-soft fallback (`src/redis/client.ts`), service status caching, 30s summary caching, and atomic IP rate limiting with in-memory fallback (`src/redis/cache.service.ts`).
* **Chapter 8: Server-Side Request Forgery (SSRF) Defense & TCP Socket Pinning**
  * *Milestone*: Build comprehensive SSRF IP blacklist validation (`src/utils/ssrf-validator.ts`), multi-hop redirect checking, and TCP-level socket IP pinning using custom Undici agents (`src/utils/ssrf-dispatcher.ts`) to eliminate DNS rebinding.
* **Chapter 9: The Scheduled Monitoring Worker & Active HTTP Probing**
  * *Milestone*: Build the standalone monitoring daemon (`src/workers/monitoring.worker.ts`), concurrent batch probing (`src/services/monitoring.service.ts`), in-flight deduplication, and nested error parsing.

### Phase 4: Event Streaming, Alert Automation & Telemetry
* **Chapter 10: Apache Kafka Event Streaming, Partitioning & Dead-Letter Queues**
  * *Milestone*: Configure KRaft Kafka, partition key strategies by `serviceId`, typed event envelope (`HealthCheckEvent`), KafkaJS producer (`src/kafka/producer.ts`), and resilient consumer with exponential backoff and DLQ forwarding (`src/kafka/consumer.ts`).
* **Chapter 11: The Kafka Event Processor Worker & Persistence Pipeline**
  * *Milestone*: Implement the downstream event worker (`src/workers/event-processor.worker.ts`), durable check logging (`src/db/repositories/checks.repo.ts`), aggregate rollup calculation (`src/db/repositories/metrics.repo.ts`), and cascade error handling.
* **Chapter 12: Real-Time Alert Engine, Deduplication & Incident Lifecycle**
  * *Milestone*: Build the alert evaluation engine (`src/services/alert-engine.service.ts`), flapping prevention via cooldowns, active alert deduplication, automated incident grouping, and operator triage workflows (`src/routes/incidents.routes.ts`).
* **Chapter 13: Live Telemetry, Analytical Rollups & Dashboard Summary API**
  * *Milestone*: Implement percentile latency calculations (P95, P99), availability SLA ratios (`src/utils/metrics-calculator.ts`), aggregate overview statistics, and Redis-cached metrics endpoints (`src/routes/metrics.routes.ts`).

### Phase 5: High-Precision Frontend Observability Terminal
* **Chapter 14: Frontend Architecture: React 19, Vite, and Discord-Style Shell**
  * *Milestone*: Set up the React 19 + Vite + TypeScript frontend, unified API client (`frontend/src/api/client.ts`), token management, and Discord-style navigation rail (`Sidebar.tsx`, `AppShell.tsx`, `Header.tsx`).
* **Chapter 15: Observability Views, Telemetry Visualization & Modal Management**
  * *Milestone*: Construct the 5 primary views (`OverviewView.tsx`, `ServicesView.tsx`, `ServiceDetailView.tsx`, `IncidentsView.tsx`, `AlertsView.tsx`), pure SVG latency graphing (`LatencyChart.tsx`), theme system (Obsidian Black vs Warm Parchment), and modal managers.

### Phase 6: Orchestration, Production Deployment & Troubleshooting
* **Chapter 16: Container Orchestration & Docker Compose Topology**
  * *Milestone*: Build the multi-stage Dockerfile (`Dockerfile`), multi-container `docker-compose.yml` (Postgres, Redis, Kafka, API, workers, Mock Service), container healthchecks, and internal bridge networking.
* **Chapter 17: Hybrid Cloud Deployment: Vercel Frontend + Ngrok Tunnel + Production Roadmap**
  * *Milestone*: Configure Vercel static deployment (`vercel.json`), secure ngrok backend tunneling, ngrok browser warning header bypass, and architect a cloud-native AWS/GCP production topology.
* **Chapter 18: Testing, Verification, Debugging & Troubleshooting Runbook**
  * *Milestone*: Execute unit and integration test suites (`src/tests/runner.ts`), simulate failure modes (broker down, database stall, SSRF exploits), and master the operational diagnostic runbook.

---

## 4. Practical Hands-On Milestones (Checkpoint Checklist)

Before considering yourself a CloudPulse master, you should be able to execute and explain each of the following practical verification milestones:

- [ ] **Milestone 1**: Start Docker Compose infrastructure (`docker compose up -d postgres redis kafka mock-service`) and verify all health checks report `healthy`.
- [ ] **Milestone 2**: Execute SQL migrations from scratch (`npm run migrate`) and inspect the `schema_migrations`, `services`, `health_check_results`, and `incidents` tables.
- [ ] **Milestone 3**: Start the API server (`npm start`), authenticate using an Admin API key via `curl`, and register `mock-service` as an active service.
- [ ] **Milestone 4**: Attempt an SSRF probe against `http://169.254.169.254/latest/meta-data` and verify the probe is rejected with a `Blocked by SSRF protection` status without executing a network socket connection.
- [ ] **Milestone 5**: Launch `npm run worker:monitor` and `npm run worker:events` in separate terminal windows; observe health check events being produced to Kafka and consumed into PostgreSQL.
- [ ] **Milestone 6**: Trigger a simulated outage on the mock service (`curl http://localhost:8080/fail`); verify that after 3 consecutive failures, an active alert fires and an incident is opened.
- [ ] **Milestone 7**: Launch the frontend (`npm --prefix frontend run dev`); view the real-time latency chart on the Overview page, switch between Obsidian Dark and Warm Parchment themes, and acknowledge the open incident.
- [ ] **Milestone 8**: Run the complete test suite (`npm test`) and achieve a 100% pass rate across all unit and integration test suites.
