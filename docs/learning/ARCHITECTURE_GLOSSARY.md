# CloudPulse Architecture & Terminology Glossary
## Comprehensive Reference for Distributed Observability & Cloud Engineering

This glossary provides rigorous definitions of key technical concepts, distributed systems terminology, security primitives, and repository components implemented across the **CloudPulse** platform.

---

## 1. Core Observability & System Domain

### Service Registry
The centralized catalog of monitored services within CloudPulse (`services` table). Each service record stores the target's metadata, including its identifier (`id`), human-readable name (`name`), target URL (`base_url`), relative health endpoint (`health_check_path`), execution environment (`development`, `staging`, `production`), check interval (`check_interval_seconds`), timeout limit (`timeout_ms`), and operational status (`is_enabled`).

### Active Synthetic Probe
A synthetic transaction initiated by CloudPulse's monitoring worker (`src/workers/monitoring.worker.ts`) to verify external service availability. Unlike passive telemetry (e.g., application logs or tracing agents), synthetic probes actively issue HTTP GET requests on a periodic cadence to simulate client traffic and detect outages proactively.

### Health Check Result
A discrete, immutable measurement recorded following an active probe (`health_check_results` table). Contains the timestamp (`check_timestamp`), HTTP status code (`status_code`), round-trip latency in milliseconds (`latency_ms`), binary health status (`is_success`), and sanitized error details (`failure_reason`).

### Metric Aggregate
A precomputed rollup summarizing service performance over a standardized sliding or fixed window (`15m`, `1h`, `24h`) stored in `metric_aggregates`. Precomputing rollups ensures sub-millisecond dashboard query speeds without executing expensive `COUNT`, `AVG`, or `PERCENTILE_CONT` aggregations over millions of raw check rows during UI page loads.

### Alert Rule
A user-defined or global declarative specification (`alert_rules` table) that establishes degradation criteria. Supported rule types include:
- `error_rate`: Percentage of non-2xx/failed checks over a window.
- `p95_latency`: 95th percentile response time threshold in milliseconds.
- `consecutive_failures`: Number of sequential unsuccessful pings required to fire.
- `service_down`: Immediate critical notification upon total probe unavailability.

### Alert (Occurrence)
A discrete instance (`alerts` table) created when an active probe evaluation violates an alert rule. Alerts transition between two states:
- `firing`: The threshold violation is actively ongoing.
- `resolved`: The target service has recovered, and checks are succeeding within normal baselines.

### Incident
A high-level operational event (`incidents` table) that groups related firing alerts into an actionable triage unit for site reliability engineers. Incidents follow a formal lifecycle:
- `OPEN`: Automatically opened when one or more alerts fire for a service.
- `ACKNOWLEDGED`: Claimed by an operator who is actively investigating.
- `RESOLVED`: Manually closed by an operator or automatically recovered after service stabilization.

### Incident-Alert Link (`incident_alerts`)
A many-to-many junction table connecting specific firing alerts to an active incident, ensuring that cascading alerts for the same underlying failure are correlated into a single triage workflow rather than creating notification floods.

---

## 2. Distributed Systems & Message Streaming

### Apache Kafka
A horizontally scalable, distributed event streaming platform used in CloudPulse as an asynchronous message bus. Probing workers publish check telemetry to Kafka, decoupling HTTP socket execution from database writes and analytical processing.

### Event-Driven Architecture (EDA)
A software design pattern where decoupled software components communicate exclusively by producing, detecting, and consuming events. In CloudPulse, probing workers do not write directly to PostgreSQL; they emit `HealthCheckEvent` objects to Kafka, isolating the network polling layer from database backpressure.

### KRaft (Kafka Raft Metadata Mode)
The modern consensus protocol of Apache Kafka that replaces Apache ZooKeeper. In KRaft mode, Kafka brokers elect their own quorum controller, simplifying deployment into a single, lightweight container (`image: apache/kafka:3.8.0`).

### Topic
A named category or feed to which records are published in Kafka. CloudPulse utilizes two primary topics:
- `cloudpulse.health-checks.v1`: Primary high-throughput stream for probe results (partitioned).
- `cloudpulse.health-checks.dlq`: Dead-letter queue for unparseable or repeatedly failing events.

### Partition & Partition Key
A unit of parallelism within a Kafka topic. CloudPulse partitions `cloudpulse.health-checks.v1` into 3 partitions. Producers specify `payload.serviceId` as the Kafka message `key`. Kafka's murmur2 hashing guarantees that all events for a given service always land on the same partition, ensuring strictly ordered, sequential processing for each monitored target.

### Consumer Group
A set of consumers that cooperate to consume data from Kafka topics. CloudPulse assigns its event processing workers to the `cloudpulse-event-processor` group (`KAFKA_GROUPS.EVENT_PROCESSOR`). Kafka automatically distributes partitions among consumers in the group, enabling horizontal scaling across multiple container instances.

### At-Least-Once Delivery
A delivery guarantee where every message is processed one or more times. Because network interruptions or worker crashes may trigger consumer rebalances before offset commits occur, CloudPulse implements idempotent repository operations (`ON CONFLICT` clauses) to handle duplicate event deliveries safely.

### Dead-Letter Queue (DLQ)
A specialized messaging queue reserved for messages that cannot be processed successfully due to unparseable JSON payloads, persistent database constraint failures, or unrecoverable exceptions. After 3 failed consumer retries with exponential backoff, messages are published to `cloudpulse.health-checks.dlq` for offline inspection without stalling the primary pipeline.

---

## 3. High-Performance Caching & Resilient State

### Redis (Remote Dictionary Server)
An in-memory key-value data store used in CloudPulse for low-latency operational caching, dashboard rollup pre-buffering, and atomic API rate limiting.

### Fail-Soft / Graceful Degradation
An engineering practice where an application continues serving traffic with reduced capability if a secondary component becomes unavailable. CloudPulse's Redis client (`src/redis/client.ts`) uses `enableOfflineQueue: false` and wraps all calls in safe helper functions (`safeRedisGet`, `safeRedisSet`). If Redis crashes, CloudPulse logs a warning and transparently falls back to PostgreSQL queries and in-memory rate limiting.

### TTL (Time-To-Live)
An automated expiration window set on Redis keys. CloudPulse employs strategic TTL policies:
- `cloudpulse:service:status:<id>`: `300s` (5 minutes) for instant UI badge rendering.
- `cloudpulse:dashboard:summary`: `30s` for aggregate system health metrics.
- `cloudpulse:ratelimit:<ip>`: `60s` for fixed-window request count resets.

### Atomic Rate Limiting
A security mechanism that caps the number of requests a client IP can issue in a given window. Using Redis `INCR` and `EXPIRE` commands, CloudPulse atomically increments the request counter on the first request and sets the window expiry without race conditions.

### Cache Invalidation
The process of clearing or updating stale cache entries when the source of truth changes. In CloudPulse, creating, updating, or deleting a service triggers `cacheService.invalidateServiceCache(serviceId)`, immediately removing the cached status and dashboard rollup.

---

## 4. Application Security & Defensive Engineering

### Server-Side Request Forgery (SSRF)
A vulnerability where an attacker manipulates a server into issuing unauthorized requests to unintended network locations. Because CloudPulse allows administrators to register arbitrary target URLs for monitoring, robust SSRF protection is mandatory.

### DNS Rebinding & TOCTOU (Time-of-Check to Time-of-Use)
An exploit technique where an attacker configures a malicious DNS server to return a benign, public IP address during initial URL validation (Time-of-Check), but returns a restricted private or cloud metadata IP (e.g., `169.254.169.254`) when the HTTP request socket is actually opened (Time-of-Use). CloudPulse mitigates this vulnerability by using a custom Undici agent (`src/utils/ssrf-dispatcher.ts`) that pins the TCP connection directly to the pre-validated IP.

### Cloud Metadata Service (169.254.169.254)
A link-local IP address used by major cloud providers (AWS, GCP, Azure, DigitalOcean) to provide instance identity, network credentials, and IAM session tokens to virtual machines. CloudPulse unconditionally blocks requests targeting `169.254.169.254`, `169.254.170.2`, and `fd00:ec2::254`.

### RFC 1918 Private IP Ranges
Standardized IPv4 ranges reserved for private, non-routable networks:
- `10.0.0.0/8` (`10.0.0.0` - `10.255.255.255`)
- `172.16.0.0/12` (`172.16.0.0` - `172.31.255.255`)
- `192.168.0.0/16` (`192.168.0.0` - `192.255.255.255`)
CloudPulse blocks these ranges in production unless an explicit hostname whitelist is supplied via `ALLOWED_PRIVATE_HOSTS`.

### Unique Local Address (ULA) & IPv6 Mapped IPv4
The IPv6 equivalents of private and hybrid addresses:
- `fc00::/7` (Unique Local Addresses).
- `::ffff:127.0.0.1` (IPv4-mapped IPv6). CloudPulse strips `::ffff:` prefixes before performing octet boundary evaluations.

### Timing Attack & Constant-Time String Comparison
A cryptographic side-channel attack where an adversary measures minute differences in execution time (nanoseconds) when a server compares authentication strings character-by-character. CloudPulse defends against timing attacks using `crypto.timingSafeEqual` over fixed-length buffer representations (`src/middleware/auth.middleware.ts`).

### Role-Based Access Control (RBAC)
An authorization model that restricts system operations based on assigned caller roles. CloudPulse defines a 3-tier hierarchy:
1. `viewer` (Level 1): Read-only access to services, metrics, alerts, and incidents.
2. `operator` (Level 2): Inherits viewer permissions; authorized to acknowledge and resolve active incidents.
3. `admin` (Level 3): Full system control; authorized to create, update, and delete services and alert rules.

### CORS (Cross-Origin Resource Sharing)
A browser security mechanism that restricts web applications running at one origin from interacting with resources hosted at a different origin. CloudPulse implements custom CORS middleware supporting wildcard subdomain matching (e.g., `*.vercel.app`) and preflight `OPTIONS` caching.

---

## 5. Relational Modeling & Database Engineering

### PostgreSQL
The enterprise-grade relational database management system serving as CloudPulse's durable source of truth.

### Connection Pool (`pg.Pool`)
A cache of reusable database connection handles managed by the Node.js process (`src/db/pool.ts`). Pooling prevents connection exhaustion by recycling connections across asynchronous requests, configured with a maximum size (`max: 20`) and idle timeout (`30000ms`).

### Transactional Migrations
Database schema changes executed inside atomic `BEGIN ... COMMIT` blocks (`src/db/migrate.ts`). If any SQL statement fails during execution, the migration runner automatically issues `ROLLBACK`, preventing corrupted or half-migrated database schemas.

### UUIDv4 & `gen_random_uuid()`
128-bit universally unique identifiers generated cryptographically via PostgreSQL's `pgcrypto` extension. Used across all primary keys in CloudPulse to prevent enumeration attacks and simplify distributed data ingestion.

### Foreign Key Constraints & Cascade Delete
Relational integrity rules ensuring that child records (such as checks, alerts, and aggregates) are automatically removed (`ON DELETE CASCADE`) when a parent service record is deleted, avoiding orphaned records.

---

## 6. Frontend Observability & UX Architecture

### Observability Terminal Philosophy
A design aesthetic characterized by deep contrast, high data density, monospaced numerical formatting, zero distracting clutter, and rapid keyboard-friendly navigation. CloudPulse features two curated palettes:
- **Obsidian Black**: Deep neutral dark mode (`#0B0B0C` canvas, `#141416` surface, `#22C55E` emerald status).
- **Warm Parchment**: Muted ivory light mode (`#EDE9DF` canvas, `#F5F1E8` surface, `#211F1A` typography).

### Availability SLA Window
The percentage of successful HTTP probes relative to total probes evaluated over a specific time window:
$$\text{Availability } (\%) = \left(\frac{\text{Successful Checks}}{\text{Total Checks}}\right) \times 100$$
CloudPulse classifies service health into three tiers:
- **Healthy**: Availability $\ge 99.0\%$.
- **Degraded**: Availability between $90.0\%$ and $98.9\%$.
- **Failing**: Availability $< 90.0\%$.

### Percentile Latency (P95, P99)
Statistical measures indicating the latency threshold below which 95% or 99% of observed requests fall. P95 and P99 are far more reliable indicators of user experience than arithmetic averages because they reveal latency spikes caused by tail events, garbage collection pauses, or database lock contention.

### Pure SVG Latency Chart
CloudPulse's zero-dependency telemetry chart component (`LatencyChart.tsx`). Renders responsive vector paths, target threshold baseline guides, and interactive hover tooltips using native browser SVG primitives without importing bloated visualization libraries.

---

## 7. Complete Repository Component Reference Map

| Component / Layer | Physical Repository Path | Primary Responsibility |
| :--- | :--- | :--- |
| **API Server Entry** | `src/server.ts` | Process bootstrapping, port listening, graceful signal shutdown (`SIGTERM`, `SIGINT`). |
| **Express Application** | `src/app.ts` | Middleware mounting, route registration, global error handler. |
| **System Configuration** | `src/config/index.ts` | Type-safe environment variable parsing with defaults. |
| **Configuration Validator** | `src/config/validator.ts` | Production secret strength validation, startup fail-fast checks. |
| **Authentication & RBAC** | `src/middleware/auth.middleware.ts` | Timing-safe API key comparison, Bearer/X-API-Key extraction, RBAC enforcement. |
| **CORS Middleware** | `src/middleware/cors.ts` | Dynamic allowed origin evaluation, Vercel preview domain wildcard matching. |
| **Security Headers** | `src/middleware/security-headers.ts` | OWASP security headers (CSP, HSTS, X-Content-Type-Options, X-Frame-Options). |
| **Rate Limiter** | `src/middleware/rate-limiter.ts` | IP-based request rate limiting backed by Redis with in-memory fallback. |
| **Request Logger** | `src/middleware/request-logger.ts` | HTTP request logging with duration timing and status codes. |
| **Database Pool** | `src/db/pool.ts` | PostgreSQL client pool configuration and query execution helpers. |
| **Migration Runner** | `src/db/migrate.ts` | Transactional SQL migration execution tracking `schema_migrations`. |
| **SQL Migrations** | `migrations/001_...sql`<br>`migrations/002_...sql` | DDL defining services, checks, aggregates, rules, alerts, and incidents. |
| **Services Repository** | `src/db/repositories/services.repo.ts` | SQL queries for service catalog CRUD and duplicate checks. |
| **Checks Repository** | `src/db/repositories/checks.repo.ts` | Durable storage and retrieval of synthetic check logs. |
| **Metrics Repository** | `src/db/repositories/metrics.repo.ts` | Live rollup computation and aggregate upsert operations. |
| **Alerts Repository** | `src/db/repositories/alerts.repo.ts` | Queries for alert rules, firing alerts, and alert resolution. |
| **Incidents Repository** | `src/db/repositories/incidents.repo.ts` | Lifecycle queries for opening, acknowledging, and resolving incidents. |
| **Service Registry Service**| `src/services/service-registry.ts` | Business logic for service lifecycle, validation, and cache invalidation. |
| **Monitoring Service** | `src/services/monitoring.service.ts` | Active HTTP probe execution, redirect loops, and latency calculation. |
| **SSRF Validator** | `src/utils/ssrf-validator.ts` | IP blacklist validation (loopback, metadata, link-local, RFC 1918). |
| **SSRF Safe Dispatcher** | `src/utils/ssrf-dispatcher.ts` | Undici Agent with TCP-layer socket IP pinning against DNS rebinding. |
| **Kafka Client & Admin** | `src/kafka/client.ts` | KafkaJS configuration and automatic topic provisioning. |
| **Kafka Producer** | `src/kafka/producer.ts` | Typed event publication with `serviceId` partition keys. |
| **Kafka Consumer** | `src/kafka/consumer.ts` | Consumer group subscription, backoff retries, and DLQ forwarding. |
| **Monitoring Worker** | `src/workers/monitoring.worker.ts` | Background daemon scheduling probes and publishing to Kafka. |
| **Event Processor Worker** | `src/workers/event-processor.worker.ts` | Background daemon consuming Kafka events, writing checks, and alerting. |
| **Alert Engine Service** | `src/services/alert-engine.service.ts` | Threshold evaluation, cooldown checking, deduplication, incident linking. |
| **Metrics Service** | `src/services/metrics.service.ts` | Dashboard summary compilation and Redis caching. |
| **Frontend Shell & Nav** | `frontend/src/components/layout/` | Discord-style collapsible sidebar, header with theme switch and key status. |
| **Frontend API Client** | `frontend/src/api/client.ts` | Centralized typed HTTP client with token handling and ngrok header bypass. |
| **Design Tokens** | `frontend/src/styles/tokens.css` | Dual-theme CSS custom properties (Obsidian Dark vs Warm Parchment). |
| **Telemetry Chart** | `frontend/src/components/telemetry/` | Zero-dependency responsive SVG latency chart component. |
| **Frontend Views** | `frontend/src/views/` | Overview, Services, Service Detail, Alerts, and Incidents views. |
| **Docker Compose** | `docker-compose.yml` | Multi-container topology (Postgres, Redis, Kafka, API, workers, Mock Service). |
| **Production Dockerfile** | `Dockerfile` | Multi-stage build (Node 22 builder + lean non-root runner). |
