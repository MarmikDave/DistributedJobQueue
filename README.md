# 🚀 Distributed Job Queue Engine

[![Node.js](https://img.shields.io/badge/Node.js-v20-339933?logo=nodedotjs)](https://nodejs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-v11-E0234E?logo=nestjs)](https://nestjs.com/)
[![React](https://img.shields.io/badge/React-v19-61DAFB?logo=react)](https://reactjs.org/)
[![Vite](https://img.shields.io/badge/Vite-v6-646CFF?logo=vite)](https://vitejs.dev/)
[![Redis](https://img.shields.io/badge/Redis-v7_Streams-DC382D?logo=redis)](https://redis.io/)
[![MySQL](https://img.shields.io/badge/MySQL-v8-4479A1?logo=mysql)](https://www.mysql.com/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker)](https://www.docker.com/)
[![Kubernetes](https://img.shields.io/badge/Kubernetes-KEDA-326CE5?logo=kubernetes)](https://keda.sh/)
[![Prometheus](https://img.shields.io/badge/Prometheus-Monitoring-E6522C?logo=prometheus)](https://prometheus.io/)

A high-performance, fault-tolerant, multi-tenant **Distributed Job Queue Engine** built with **NestJS**, **Redis Streams**, **MySQL**, **React/Vite**, and **Socket.io**. Designed for enterprise-grade background task processing, featuring 3-tier priority queueing, dynamic priority aging, atomic Lua-driven delayed scheduling, worker auto-claim recovery, real-time WebSocket metrics, and KEDA autoscaling.

---

## 📑 Table of Contents

- [System Architecture](#-system-architecture)
- [Key Features & Engineering Highlights](#-key-features--engineering-highlights)
- [Job Lifecycle State Machine](#-job-lifecycle-state-machine)
- [Worker Resiliency & Crash Recovery](#-worker-resiliency--crash-recovery)
- [Tech Stack](#-tech-stack)
- [API Reference](#-api-reference)
- [Database & Queue Data Model](#-database--queue-data-model)
- [Observability & Monitoring](#-observability--monitoring)
- [Local Quickstart](#-local-quickstart)
- [Production & Kubernetes Deployment](#-production--kubernetes-deployment)
- [Performance & Stress Testing](#-performance--stress-testing)

---

## 🏗 System Architecture

The system follows a decoupled, event-driven architecture separating the API Gateway, Worker Processing Nodes, Background Schedulers, and Real-time Dashboard.

```mermaid
flowchart TB
    subgraph Clients["Clients & Producers"]
        UI["React 19 Dashboard (Vite + Socket.io)"]
        API_CLIENT["External API Clients / SDKs"]
    end

    subgraph GatewayLayer["API Gateway Layer (NestJS)"]
        API["NestJS API Gateway (Port 3000)"]
        AUTH_GUARD["RS256 JWT Auth & RBAC Guard"]
        TENANT_LIMIT["Sliding-Window Rate Limiter"]
    end

    subgraph StorageLayer["Data & Messaging Storage"]
        REDIS[("Redis 7 (Streams, ZSETs, Lua Scripts)")]
        MYSQL[("MySQL 8 (Persistence & Audit Trail)")]
    end

    subgraph WorkerPool["Worker Processing Pool"]
        W1["Worker Node 1 (Multi-tenant Poll)"]
        W2["Worker Node 2 (Multi-tenant Poll)"]
        W3["Worker Node N (KEDA Scaled)"]
    end

    subgraph SchedulerPool["Background Schedulers"]
        SCHED_DELAY["Delayed Job Scheduler (Lua + Batch MySQL)"]
        SCHED_AGE["Priority Aging Scheduler (XRANGE -> XADD)"]
        SCHED_HEALTH["Worker Health Scheduler (XAUTOCLAIM)"]
    end

    subgraph Observability["Observability Stack"]
        PROM["Prometheus (Metrics Exporter)"]
        GRAF["Grafana Dashboards"]
        ALERT["AlertManager (SLO & Deadlock Alerts)"]
    end

    UI <-->|HTTP / Socket.io| API
    API_CLIENT -->|REST API| API
    API --> AUTH_GUARD --> TENANT_LIMIT
    TENANT_LIMIT -->|XADD Stream / ZADD Delayed| REDIS
    TENANT_LIMIT -->|Save Job State| MYSQL

    REDIS <-->|XREADGROUP / XACK| WorkerPool
    WorkerPool <-->|Batch Status Updates| MYSQL
    WorkerPool -->|Emit Progress Event| API

    SCHED_DELAY <-->|Promote ZSET -> Stream| REDIS
    SCHED_DELAY <-->|Update State QUEUED| MYSQL

    SCHED_AGE <-->|Promote Low -> High Tier| REDIS
    SCHED_HEALTH <-->|XAUTOCLAIM Orphaned Messages| REDIS

    API -->|Prometheus Scrape /metrics| PROM
    SCHED_DELAY -->|Metrics| PROM
    PROM --> GRAF
    PROM --> ALERT
```

---

## ✨ Key Features & Engineering Highlights

### ⚡ 1. Multi-Tenant Stream Isolation & Priority Tiers

- **Isolated Redis Streams**: Queues are namespaced per tenant and priority tier:  
  `queue:{tenantId:queueName}:high`, `queue:{tenantId:queueName}:normal`, `queue:{tenantId:queueName}:low`
- **Consumer Groups**: Workers process streams using Redis Consumer Groups (`XREADGROUP`), providing competing consumer semantics across horizontally scaled worker replicas.

### ⏳ 2. Dynamic Priority Aging (Starvation Prevention)

- Low-priority jobs can suffer from starvation during high load.
- The **Priority Aging Scheduler** inspects low-priority streams using `XRANGE`. Jobs exceeding the aging threshold are atomically deleted (`XDEL`) and re-enqueued (`XADD`) into normal/high-priority streams.

### ⏱ 3. Atomic Delayed Scheduling (Custom Lua Scripts)

- Delayed jobs are placed into Redis Sorted Sets (`ZSET`) keyed by execution timestamp.
- An **Atomic Lua Script** (`promote-delayed.lua`) queries ready jobs (`ZRANGEBYSCORE`), extracts member metadata (`jobId:queueId:priority:attemptCount`), and routes them directly into the appropriate priority stream tier in a single atomic Redis round-trip.
- **No N+1 Database Bottlenecks**: Promoted jobs are flushed to MySQL in single-query batch updates.

### 🛡 4. Worker Auto-Claim & Fault Recovery

- **Heartbeat Service**: Workers publish periodic heartbeats (`worker:heartbeat:{workerId}`).
- **Orphaned Message Reclamation**: If a worker node crashes mid-execution, the **Worker Health Scheduler** detects the stale worker and invokes `XAUTOCLAIM` on the Pending Entries List (PEL), transferring orphaned jobs to healthy workers or routing them to the Dead Letter Queue (DLQ).
- **Database Outage Buffer**: Workers contain an in-memory buffer mechanism (`bufferedUpdates`). If MySQL experiences transient connection dropouts, completed job acknowledgments are buffered locally and replayed upon DB reconnection.

### 🔒 5. Enterprise Security & Multi-Tenancy

- **RS256 Asymmetric JWT Authentication**: Uses public/private key pairs for token signing and verification.
- **Machine-to-Machine (M2M) Worker Auth**: Workers authenticate with dedicated worker JWT claim types.
- **Tenant Encryption Key Rotation**: Built-in `RotateTenantKeyCommandHandler` allows re-encrypting sensitive payload secrets with newly generated keys in a single database transaction.
- **Audit Interceptor**: Intercepts user operations, recording before/after state snapshots, actor IP addresses, and user-agent metadata.

### 📊 6. Real-Time Dashboard & Observability

- **React 19 + Socket.io Dashboard**: Connects to `tenant:{tenantId}` rooms to stream real-time throughput metrics, queue depths, worker status, and job state transitions.
- **Virtualized Job Tables**: Uses custom virtual scrolling (`useVirtualScroll`) to effortlessly render 10,000+ jobs without DOM degradation.
- **Prometheus & Grafana Alerting**: Pre-configured alert rules for `SchedulerLagHigh`, `RedisPELSizeCritical`, `DBPoolWaiting`, and `JobLatencySLOBreach`.

---

## 🔄 Job Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> ENQUEUED: Enqueue Request
    ENQUEUED --> QUEUED: Immediate Execution
    ENQUEUED --> DELAYED: Scheduled / Delayed Execution

    DELAYED --> QUEUED: Scheduled Time Reached (Lua Promote)
    DELAYED --> EXPIRED: TTL Expired Before Execution

    QUEUED --> RESERVED: Worker Fetches Message
    RESERVED --> PROCESSING: Execution Begins

    PROCESSING --> COMPLETED: Execution Success
    PROCESSING --> FAILED: Exception / Timeout

    FAILED --> QUEUED: Retry Attempt Allowed (Exponential Backoff)
    FAILED --> DLQ: Max Attempts Exceeded

    DLQ --> QUEUED: Manual / Bulk Requeue Action
    DLQ --> [*]: Purged

    COMPLETED --> [*]
    EXPIRED --> [*]
```

---

## 🛡 Worker Resiliency & Crash Recovery

```mermaid
sequenceDiagram
    autonumber
    participant W as Worker Node
    participant R as Redis Stream
    participant S as Worker Health Scheduler
    participant DB as MySQL DB

    W->>R: XREADGROUP GROUP g1 CONSUMER w1 BLOCK 2000 STREAMS queue:1:high >
    R-->>W: Deliver Job Message (ID: 101)
    Note over W,R: Job 101 added to Pending Entries List (PEL)
    W->>DB: Mark Job RESERVED -> PROCESSING

    alt Normal Execution
        W->>W: Run Task Handler
        W->>DB: Mark Job COMPLETED
        W->>R: XACK & XDEL Message ID 101
    else Worker Crash / Power Loss
        Note over W: Worker Node dies mid-task
        S->>R: Scan Worker Heartbeats & PEL (XPENDING)
        S->>S: Detect Worker w1 stale (> 15s)
        S->>R: XAUTOCLAIM queue:1:high g1 scheduler-recovery 15000 0-0 COUNT 10
        R-->>S: Return Orphaned Job 101
        alt Retries Remaining
            S->>DB: Increment Attempt Count & Mark QUEUED
            S->>R: XADD queue:1:high (Re-enqueue)
        else Max Retries Exceeded
            S->>DB: Mark Job DLQ
            S->>R: XADD dlq:1:high
        end
    end
```

---

## 🛠 Tech Stack

| Layer                 | Technology                     | Description                                                                                                              |
| :-------------------- | :----------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| **Backend Framework** | **NestJS v11**                 | TypeScript framework with CQRS pattern and modular dependency injection.                                                 |
| **Database & ORM**    | **MySQL 8 + TypeORM**          | Relational database storage for jobs, queues, tenants, users, and audit logs.                                            |
| **Queue & Messaging** | **Redis 7 (Streams)**          | In-memory message broker utilizing Streams (`XADD`, `XREADGROUP`, `XACK`), Sorted Sets (`ZSET`), and custom Lua scripts. |
| **Frontend UI**       | **React 19 + Vite + Tailwind** | Modern SPA with virtualized lists, Lucide icons, and Recharts.                                                           |
| **State & Real-time** | **Zustand + Socket.io**        | Lightweight state management paired with WebSockets for live throughput feeds.                                           |
| **Observability**     | **Prometheus + Grafana**       | Metrics exporter collecting queue depths, PEL sizes, DB pool saturation, and E2E latency.                                |
| **Autoscaling**       | **Kubernetes + KEDA**          | Event-driven autoscaler dynamically scaling worker replicas based on aggregate stream backlog.                           |
| **Testing**           | **Jest + Testcontainers**      | Unit and integration testing using real containerized MySQL and Redis instances.                                         |

---

## 📡 API Reference

### 🔐 Authentication

- `POST /auth/login` — Authenticate user and receive RS256 JWT access/refresh tokens.
- `POST /auth/refresh` — Refresh expired access token.

### 📋 Queue Management

- `GET /queues` — List all queues for active tenant.
- `POST /queues` — Create a new queue configuration.
- `GET /queues/:id` — Get queue metrics, state, and depth.
- `DELETE /queues/:id` — Soft-delete queue and purge active Redis streams.

### ⚙️ Job Operations

- `POST /queues/:id/jobs` — Enqueue a new job (supports priority, delay, timeout, payload encryption).
- `GET /jobs` — Paginated list of jobs (supports filtering by queue, status, tenant).
- `GET /jobs/:id` — Detailed job execution view (timeline, attempts, result, execution node).
- `POST /jobs/:id/cancel` — Cancel pending/queued job.

### 💀 Dead Letter Queue (DLQ)

- `GET /dlq` — List failed jobs in Dead Letter Queue.
- `POST /dlq/retry` — Bulk requeue failed DLQ jobs (up to 1,000 jobs per request).
- `DELETE /dlq/purge` — Purge DLQ messages.

### 👷 Workers & Monitoring

- `GET /workers` — Active worker node registry and heartbeat statuses.
- `POST /workers/:id/pause` — Pause worker polling.
- `POST /workers/:id/resume` — Resume worker polling.
- `GET /health` — Kubernetes liveness & readiness probe endpoint.
- `GET /metrics` — Prometheus metrics scrape endpoint.

---

## 🗄 Database & Queue Data Model

```mermaid
erDiagram
    TENANTS ||--o{ QUEUES : owns
    TENANTS ||--o{ USERS : has
    QUEUES ||--o{ JOBS : contains
    JOBS ||--o{ JOB_ATTEMPTS : logs
    TENANTS ||--o{ AUDIT_LOGS : generates

    TENANTS {
        string id PK
        string name
        string keyHash
        int maxJobsSec
        datetime createdAt
    }

    QUEUES {
        string id PK
        string tenantId FK
        string name
        string description
        int maxRetries
        datetime createdAt
    }

    JOBS {
        string id PK
        string queueId FK
        string tenantId FK
        string state
        string priority
        json payload
        json result
        int attemptCount
        int maxAttempts
        int timeoutSeconds
        datetime executeAt
        datetime completedAt
    }

    JOB_ATTEMPTS {
        string id PK
        string jobId FK
        int attemptNumber
        string workerId
        string errorLog
        int durationMs
        datetime timestamp
    }

    AUDIT_LOGS {
        string id PK
        string tenantId FK
        string userId
        string action
        string ipAddress
        json metadata
        datetime timestamp
    }
```

---

## 📊 Observability & Monitoring

The engine exposes detailed metrics at `/metrics` formatted for Prometheus:

```ini
# Redis Stream Lengths
queue_stream_length{tenant="tenant_1", queue="emails", priority="high"} 42

# Pending Entries List (PEL) Depth
queue_pel_size{tenant="tenant_1", queue="emails"} 3

# End-to-End Latency Histogram
job_end_to_end_latency_ms_bucket{le="100"} 1250
job_end_to_end_latency_ms_bucket{le="500"} 1980

# Active Worker Count
worker_registered_count{status="active"} 4

# Database Pool Saturation
db_pool_connections_active 8
db_pool_connections_idle 22
db_pool_connections_waiting 0
```

---

## 🚀 Local Quickstart

### Prerequisites

- **Node.js** >= v20
- **pnpm** >= v9
- **Docker Desktop** & **Docker Compose**

### 1. Clone & Setup Environment

```bash
git clone https://github.com/MarmikDave/Distributed-Job-Queue.git
cd Distributed-Job-Queue

# Copy environment template
cp .env.example .env
```

### 2. Generate RSA Key Pair (for JWT Auth)

```bash
cd backend
node generate-keys.js
cd ..
```

### 3. Spin Up Local Stack via Docker Compose

```bash
docker compose up -d
```

This starts:

- **API Gateway**: `http://localhost:3000`
- **React Dashboard**: `http://localhost:5173`
- **MySQL 8**: `localhost:3307`
- **Redis 7**: `localhost:6379`
- **Prometheus**: `http://localhost:9090`
- **Grafana**: `http://localhost:3001` (User: `admin`, Pass: `admin`)

---

## ☸️ Production & Kubernetes Deployment

The repository includes ready-to-use Kubernetes manifests and KEDA scalers under `/infra/k8s/`:

```bash
# Apply ConfigMaps & Secrets
kubectl apply -f infra/k8s/configmap.yaml
kubectl apply -f infra/k8s/secrets.yaml

# Deploy Databases / Stateful Services
kubectl apply -f infra/k8s/mysql-statefulset.yaml
kubectl apply -f infra/k8s/redis-deployment.yaml

# Deploy Backend API & Worker Nodes
kubectl apply -f infra/k8s/api-deployment.yaml
kubectl apply -f infra/k8s/worker-deployment.yaml

# Apply KEDA Worker Autoscaler
kubectl apply -f infra/k8s/worker-keda-scaler.yaml
```

---

## ⚡ Performance & Stress Testing

Includes a load-testing script using **k6** (`test/load/enqueue_stress.js`) to benchmark throughput, enqueue latency, and worker crash recovery under load.

```bash
k6 run test/load/enqueue_stress.js
```

Run it yourself to see current numbers on your setup.

---

## 📜 License

Distributed under the UNLICENSED / MIT License. See `LICENSE` for more information.
