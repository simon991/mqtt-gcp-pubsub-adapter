# CloudLink MQTT Gateway Implementation Plan

## Overview
This project implements a NestJS-based MQTT adapter running on Bun runtime that serves as a bridge between IoT devices (via MQTT) and Google Cloud Pub/Sub. It provides device authentication, topic authorization, and message forwarding in both directions.

## Bun Runtime Considerations
- **Native Modules**: rmqtt-js uses native Rust bindings via NEON - ensure Bun compatibility
- **Package Management**: Use `bun install` instead of `npm install`
- **TypeScript**: Bun has built-in TypeScript support, no need for ts-node
- **Performance**: Leverage Bun's faster startup and runtime performance
- **Hot Reload**: Use `bun --hot` for development
- **Docker**: Use Bun's official Docker image as base

## Architecture

### Core Components
1. **NestJS Application** - Main application framework
2. **MQTT Broker** - Using rmqtt-js for high-performance MQTT handling
3. **PostgreSQL Database** - Device registration and authentication storage
4. **Google Pub/Sub Integration** - Message forwarding and command distribution
5. **Docker Compose Setup** - Local development environment

### Message Flow
```
Device -> MQTT (event/telemetry/command-response) -> NestJS -> Pub/Sub
Device <- MQTT (command/DEVICE_NAME) <- NestJS <- Pub/Sub (command topic)
```

## Detailed Requirements

### MQTT Broker Requirements
- **Authentication**: Devices must be registered in PostgreSQL with username/password
- **Topic Authorization**:
   - Devices can only subscribe to: `command/{DEVICE_NAME}` (their own device name) and the system broadcast topic `$SYS/broadcast`
  - Devices can only publish to: `event`, `telemetry`, `command-response`
- **Integration**: Use rmqtt-js for MQTT broker functionality

### Database Schema
```sql
-- Device registration table
CREATE TABLE devices (
  id SERIAL PRIMARY KEY,
  device_name VARCHAR(255) UNIQUE NOT NULL,
  username VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Optional: Device activity log
CREATE TABLE device_activity (
  id SERIAL PRIMARY KEY,
  device_id INTEGER REFERENCES devices(id),
   event_type VARCHAR(50) NOT NULL, -- 'connect', 'disconnect', 'publish', 'subscribe', 'unsubscribe', 'auth_success', 'auth_failed'
   topic VARCHAR(255),
   payload TEXT,
   remote_addr VARCHAR(255),
   timestamp TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_device_activity_event_type ON device_activity(event_type);
CREATE INDEX idx_device_activity_timestamp ON device_activity(timestamp);
CREATE INDEX idx_device_activity_device_id ON device_activity(device_id);
```

### Pub/Sub Integration
- **Outbound Topics** (MQTT -> Pub/Sub):
  - `event` -> `mqtt-events` Pub/Sub topic
  - `telemetry` -> `mqtt-telemetry` Pub/Sub topic
  - `command-response` -> `mqtt-command-responses` Pub/Sub topic
- **Inbound Topics** (Pub/Sub -> MQTT):
  - `command` Pub/Sub topic -> `command/{device_name}` MQTT topic
  - Message attributes must include device username for routing

## Implementation Progress

### ✅ Phase 1: Project Setup (COMPLETED)

**Status:** ✅ Complete - All components implemented and working

**Completed Items:**
- ✅ **NestJS Project Initialization**: Full NestJS setup with Bun runtime support
- ✅ **TypeScript Configuration**: Decorators enabled, proper module resolution for NestJS
- ✅ **Device Management System**: Complete CRUD API with entities, services, repositories, controllers
- ✅ **Database Integration**: TypeORM configuration with PostgreSQL support
- ✅ **Configuration Management**: Joi validation schemas for all environment variables  
- ✅ **Health Checks**: Terminus integration for application monitoring
- ✅ **Security Implementation**: bcrypt password hashing with proper salt rounds
- ✅ **Validation & DTOs**: Comprehensive input validation with class-validator
- ✅ **Repository Pattern**: Interface-driven data access layer for testability
- ✅ **Project Structure**: Clean architecture following NestJS best practices
- ✅ **Device Activity Logging**: Full entity and tracking system implemented
- ✅ **Password Validation**: Device credential validation service

**Key Files Created:**
- `src/main.ts` - Application bootstrap
- `src/app.module.ts` - Root application module
- `src/modules/device/` - Complete device management module (entities, controllers, services, repositories, DTOs)
- `src/modules/health/` - Health check module with Terminus
- `src/config/` - Configuration management with Joi validation
- `src/common/` - Shared DTOs and utilities

**Git Commits:** 
- `f9b0374` - "feat: Phase 1 - Set up NestJS project structure with Bun runtime"
- `a717222` - "feat: Add comprehensive testing suite for Phase 1"

**Testing Coverage:**
- ✅ **43 tests passing** across 4 test suites
- ✅ **65.26% statement coverage** with comprehensive edge cases
- ✅ **Unit Tests**: Entity (6), Repository (15), Service (19) 
- ✅ **Integration Tests**: Full service layer workflow (3)
- ✅ **CI/CD Ready**: Fast execution without external dependencies

### ✅ Phase 2: MQTT Integration (FULLY COMPLETED)

**Status:** ✅ All features implemented ✅ All tests passing (100% functionality)

**Completed Items:**
- ✅ **MQTT Configuration Management**: Environment-based config with Joi validation, TLS support
- ✅ **MQTT Broker Service**: rmqtt-js integration with full NestJS lifecycle management
- ✅ **Authentication Service**: Database-backed device authentication with bcrypt validation
- ✅ **Authorization Service**: Topic-based restrictions (command/{device} subscriptions, event/telemetry publishing)
- ✅ **Topic Constants & Validation**: Centralized topic management with validation helpers
- ✅ **MQTT Module Integration**: Full module with dependency injection and exports
- ✅ **Device Authentication Rules**: Enforced clientId = username requirement
- ✅ **Comprehensive Logging**: Connection, authentication, and message lifecycle logging
- ✅ **Complete Test Coverage**: All MQTT specs run against a real client with shared helpers and pass consistently
- ✅ **Containerization Tooling**: Added multi-stage `Dockerfile`, wired Compose build context, and documented the workflow in `README.md`.
- ✅ **Local Orchestration**: Introduced `docker-compose.yml` with Postgres, Google Pub/Sub emulator (using the Java-enabled `google/cloud-sdk:emulators` image), and the application service.
- ✅ **TypeORM Lifecycle**: Created `database/providers/typeorm-data-source.ts`, CLI runner scripts (`migration:run`, `migration:revert`, `seed:run`), and committed the inaugural migration `1758989462901-DeviceSchema` with indexes and enum support.
- ✅ **Seed Data**: Added `database/seeds/seed-initial-data.ts` to provision a demo device for quick local testing.
- ✅ **Device Activity Persistence**: Implemented `DeviceActivityRepository` and `DeviceActivityService`, updated `DeviceModule`, and instrumented MQTT auth/broker hooks and tests to record activity events end-to-end.
- ✅ **Bun Test Configuration**: Added `bunfig.toml` to preload `reflect-metadata` and keep Jest setup lean.
- ✅ **Documentation Refresh**: Expanded `README.md` with migration workflow and Compose usage; synced this implementation plan with the shipped work.
- ✅ **Device Lookup Caching**: Added short-lived in-memory caches (configurable via `DEVICE_CACHE_TTL_MS`) for device authentication/authorization lookups with targeted unit coverage.
- ✅ **Database E2E Coverage**: Added a PGlite-backed integration suite that boots the real TypeORM migrations against an in-memory Postgres instance, exercises the device lifecycle services, and verifies activity logging with hashed credentials. Jest now runs through the project scripts via Node’s `--experimental-vm-modules` flag so the WASM driver can load during tests.

**Key Files Created:**
- `src/config/mqtt.config.ts` - MQTT configuration with TLS support
- `src/modules/mqtt/mqtt.module.ts` - MQTT module integration
- `src/modules/mqtt/services/mqtt-broker.service.ts` - Core broker with rmqtt-js
- `src/modules/mqtt/services/mqtt-auth.service.ts` - Device authentication
- `src/modules/mqtt/services/mqtt-authorization.service.ts` - Topic authorization
- `src/modules/mqtt/constants/mqtt-topics.constant.ts` - Topic validation helpers
- `src/modules/mqtt/test-utils/mqtt-test.utils.ts` - Shared utilities for end-to-end MQTT specs using a real client

**Git Commits:**
- `d51cfe6` - "feat: Implement MQTT broker integration with authentication and authorization"
- **Latest:** All test fixes applied for 100% passing test suite

**Testing Status:**
- ✅ **MQTT Auth Service**: 9/9 tests passing (real-client integration + unit coverage)
- ✅ **MQTT Broker Service**: 15/15 tests passing (real client verifies lifecycle hooks)
- ✅ **MQTT Authorization Service**: 12/12 tests passing (hook outcomes validated via real publish/subscribe flows)
- ✅ **Device Integration**: 3/3 tests passing (build artifact issues resolved)
- ✅ **Overall**: 84/84 tests passing (MQTT suites exercise a live broker end-to-end)

### ✅ Phase 3: Pub/Sub Integration & Command Pipeline (COMPLETED)

**Status:** ✅ Complete – Bi‑directional Pub/Sub pipeline, resilience primitives, and command distribution delivered

**Completed Items:**
- ✅ **PubsubModule & Config**: Dedicated `PubsubModule` with DI tokens, Joi‑validated config (`createPubsubConfig`) and environment wiring.
- ✅ **Resilient Client Service**: `PubsubClientService` encapsulating publish/subscribe provisioning, idempotent topic/subscription creation, retry with exponential backoff, and circuit breaker execution path.
- ✅ **Circuit Breaker**: `PubsubCircuitBreakerService` tracking consecutive failures with half‑open reset logic and targeted unit coverage.
- ✅ **Health Integration**: Pub/Sub health indicator exported into global `/health` endpoint (dependency liveness & breaker state surfaced).
- ✅ **Outbound Transformation**: `MqttMessageTransformerService` validates payload size, auto‑detects JSON, enriches with device metadata & schema/version attributes, and maps MQTT topics → Pub/Sub topics (`mqtt-events`, `mqtt-telemetry`, `mqtt-command-responses`).
- ✅ **Forwarder with Backpressure**: `MqttMessageForwarderService` provides bounded concurrency, queue length guarding, duplicate suppression, and retry strategy leveraging the resilient client + circuit breaker.
- ✅ **Inbound Command Distribution**: `CommandDistributorService` consumes `command` subscription, applies device lookup caching, resolves target broker (initially local), and publishes to `command/{device}` with proper QoS mapping and acks/negative acks.
- ✅ **Caching Layer**: Short‑lived in‑memory TTL caches for device credential & existence lookups to reduce DB round trips in high RPS command scenarios.
- ✅ **Error Handling & Metrics Hooks**: Structured logging (publish latency, retry counts, breaker transitions) and placeholder hooks for forthcoming metrics export (planned in Phase 5 hardening).
- ✅ **Graceful Shutdown**: Forwarder and subscription listeners drain/flush before process exit; circuit breaker state reset logic validated.
- ✅ **Documentation Update**: README and this plan updated to describe Pub/Sub topics, command routing, and reliability strategies.

**Key Files Created / Updated:**
- `src/modules/pubsub/pubsub.module.ts` – Module & provider wiring
- `src/modules/pubsub/services/pubsub-client.service.ts` – Core resilient Pub/Sub client
- `src/modules/pubsub/services/pubsub-circuit-breaker.service.ts` – Failure threshold tracking
- `src/modules/pubsub/services/mqtt-message-transformer.service.ts` – Outbound normalization/enrichment
- `src/modules/pubsub/services/mqtt-message-forwarder.service.ts` – Concurrency, queueing, retries
- `src/modules/pubsub/services/command-distributor.service.ts` – Inbound command handling pipeline
- `src/config/pubsub.config.ts` – Configuration factory & schema
- Health indicator class (exported via Health module) referencing Pub/Sub client

**Testing Coverage:**
- ✅ **Circuit Breaker Specs**: Threshold trip, half‑open reset, and success recovery paths.
- ✅ **Client Publish Retry Specs**: Simulated transient failures with backoff & breaker escalation.
- ✅ **Forwarder Queue Specs**: Concurrency cap, backlog rejection, deduplication, retry success.
- ✅ **Command Distribution Specs**: Local command delivery, invalid device handling, retry on transient publish failure.
- ✅ **Integration Flow**: End‑to‑end MQTT publish → Pub/Sub topic assertion and Pub/Sub command → MQTT subscription delivery validated against emulator.

**Result:** Stable, observable, and backpressure‑aware Pub/Sub bridge in place, enabling Phase 3.5 horizontal routing work (Redis registry) without refactoring core pipelines.


## Implementation Steps

> Status Source of Truth: Phase status indicators (✅ / in progress / planned) are maintained exclusively in the **Implementation Progress** section above. The subsections below are a consolidated, historical breakdown of requirements for each phase. Phases 1 – 3.5 are already delivered (see progress section) and retained here for context; Phases 4 and 5 remain future / planned work.

### Phase 1: Project Setup (delivered – reference only)
1. **Initialize NestJS Project for Bun**
   - Use `bun create` or manual setup for NestJS with Bun
   - Verify rmqtt-js compatibility with Bun runtime
   - Configure TypeScript (Bun native support), ESLint, Prettier
   - Set up proper module resolution for Bun
   - Configure bun.lockb for dependency management

2. **Database Setup with Best Practices**
   - Install TypeORM with PostgreSQL driver (ensure Bun compatibility)
   - Implement proper repository pattern with interfaces
   - Use database configuration factory pattern
   - Set up proper database migrations with versioning
   - Implement proper transaction management
   - Create comprehensive seed data with proper error handling

3. **Docker Compose Configuration**
   - PostgreSQL container with persistent volume and proper initialization
   - Google Pub/Sub emulator container with health checks
   - Bun-based application container (use official Bun image)
   - Proper networking, environment variables, and service dependencies
   - Development vs production configurations

### Phase 2: Core MQTT Integration (delivered – reference only)
1. **MQTT Broker Service with Proper Architecture**
   - Create dedicated MQTT module with clear separation of concerns
   - Implement MQTT service as singleton with proper lifecycle management
   - Use dependency injection for all dependencies (no hard coupling)
   - Implement proper error handling and logging
   - Create interfaces for all MQTT-related services
   - Configure multi-protocol listeners (TCP, WebSocket) with proper validation
   - Implement graceful startup/shutdown with proper cleanup

2. **Authentication Hook with Security Best Practices**
   - Implement repository pattern for device authentication
   - Use proper password hashing with salt (bcrypt with proper rounds)
   - Implement rate limiting to prevent brute force attacks
   - Add proper error handling without information leakage
   - Implement audit logging for authentication attempts
   - Use proper async/await patterns
   - Implement connection pooling for database queries

3. **Authorization Hooks with Validation**
   - Create dedicated authorization service with clear interfaces
   - Implement proper topic validation with regex patterns
   - Use enums for allowed topics (avoid magic strings)
   - Implement proper error responses with security considerations
   - Add comprehensive logging for authorization decisions
   - Create reusable validation functions
   - Implement caching for frequently accessed device data

### Phase 3: Pub/Sub Integration with Enterprise Patterns (delivered – reference only)
1. **Pub/Sub Service Architecture**
   - ✅ Dedicated `PubsubModule` with DI tokens for the Google client and configuration factory (`createPubsubConfig`).
   - ✅ Configured runtime options for retries, timeouts, and circuit breaker thresholds via `AppConfig` + Joi validation.
   - ✅ Resilient `PubsubClientService` encapsulating publish, topic/subscription provisioning, retry-with-backoff, circuit breaker execution, and graceful shutdown.
   - ✅ `PubsubCircuitBreakerService` tracking failure thresholds with auto reset, plus targeted unit tests.
   - ✅ Health integration: `PubsubHealthIndicator` wired into `/health` endpoint for dependency reporting.
   - ✅ Dependency management (`@google-cloud/pubsub`), README + `.env` documentation, and jest specs for service behaviour.

2. **Message Forwarding (MQTT -> Pub/Sub) with Reliability**
   - ✅ `MqttMessageTransformerService` validates payload size, infers JSON bodies, maps MQTT topics to Pub/Sub, and enriches data with device metadata + schema versions.
   - ✅ `MqttMessageForwarderService` provides bounded concurrency, backlog-aware queueing, deduplication, and exponential backoff built on the resilient Pub/Sub client.
   - ✅ MQTT broker publish hook streams authorized client traffic through the forwarder with coverage for happy paths, retries, deduped duplicates, and queue saturation.
   - 🔜 Extend monitoring by exporting forwarder metrics and wiring them into health indicators and telemetry sinks.

3. **Command Distribution (Pub/Sub -> MQTT) with Resilience**
   - ✅ Implement proper subscription management with auto-recovery
   - ✅ Use message acknowledgment patterns properly
   - ✅ Add proper device lookup caching with TTL
   - ✅ Implement proper error handling and retry logic
   - ✅ Add message ordering guarantees where needed
   - ✅ Use proper concurrent processing with back-pressure
   - ✅ Implement proper cleanup for disconnected devices

### Phase 3.5: Centralized Connection Registry for Horizontal Scaling (delivered – reference only)

**Completed Items:**
- ✅ **Redis Connection Registry**: `ConnectionRegistryService` persists `device:<clientId>` → `instance_ip` mappings during MQTT connect/disconnect, with reconnect-safe client management and detailed logging.
- ✅ **Configuration Enhancements**: `AppConfig` and Joi schema expose `REDIS_HOST`, `REDIS_PORT`, and `INSTANCE_IP`; `ioredis` dependency added and lazy connections wired for Bun.
- ✅ **Pub/Sub Command Routing**: `CommandDistributorService` consults Redis, short-circuits offline devices, publishes locally when possible, and forwards remotely via fetch with timeout/backoff and automatic key cleanup on failure.
- ✅ **Internal Forwarding API**: `/api/v1/internal/command` accepts base64 payloads, normalizes QoS/retain flags, and relays to the local rmqtt-js broker with guarded error handling.
- ✅ **Graceful Shutdown Hygiene**: MQTT broker teardown and the global SIGTERM handler both flush local device keys before closing, preventing stale registry entries across replicas.
- ✅ **Local Orchestration Updates**: `docker-compose.yml` adds a Redis service, injects cluster env vars (including `INSTANCE_IP` comment for compose DNS), and provides a second app replica for multi-instance smoke tests.
- ✅ **Documentation**: README now explains the Redis registry flow, adds Kubernetes Downward API + `preStop` examples, and calls out Redis/Memorystore requirements.

**Testing Strategy & Results:**
- ✅ Unit coverage across the registry service, command distributor (local vs. remote routing, offline handling, retry paths), and internal controller.
- ✅ Integration spec boots Pub/Sub emulator + rmqtt-js to verify commands traverse Redis lookups and reach subscribed MQTT clients.
- ✅ Full Jest suite (`bun run test`) passes: 14 suites / 126 tests in ~36s, exercising registry lifecycle hooks and shutdown flows.

### Phase 4: Device Management API with Production-Ready Patterns (planned)
1. **REST API with Best Practices**
   - Implement proper controller-service-repository pattern
   - Use DTOs for all request/response objects with validation
   - Implement proper HTTP status codes and error responses
   - Add comprehensive API documentation with OpenAPI/Swagger
   - Implement proper pagination for list endpoints
   - Use proper HTTP methods and RESTful conventions
   - Add API versioning strategy from the start
   
   **Endpoints:**
   - `POST /api/v1/devices` - Register new device
   - `GET /api/v1/devices` - List registered devices (with pagination)
   - `GET /api/v1/devices/:id` - Get device details
   - `PUT /api/v1/devices/:id` - Update device details
   - `PATCH /api/v1/devices/:id/status` - Activate/deactivate device
   - `POST /api/v1/devices/:id/reset-password` - Reset device password
   - `GET /api/v1/devices/:id/activity` - Get device activity log

2. **Security and Validation with Enterprise Standards**
   - Implement proper DTO validation with class-validator and class-transformer
   - Add custom validation decorators for business rules
   - Use proper password policies and validation
   - Implement API authentication with JWT tokens and refresh tokens
   - Add role-based access control (RBAC) for different user types
   - Implement rate limiting with Redis backend
   - Add request/response logging with proper sanitization
   - Implement CORS policies properly
   - Add security headers (helmet middleware)
   - Implement input sanitization and XSS protection
   - Enable TLS/WSS listener configuration once certificates are available, add connection pooling, rate limiting, and audit logging hooks mentioned in Phase 2 requirements.

### Phase 5: Configuration, Monitoring, and Testing with Production Standards (planned)
1. **Configuration Management with Validation**
   - Use NestJS ConfigModule with proper typing
   - Implement configuration validation schemas with Joi or class-validator
   - Use proper environment variable naming conventions
   - Implement configuration hot-reloading for non-critical settings
   - Add configuration documentation and examples
   - Implement secure secret management (no secrets in code)
   - Use proper configuration hierarchy (defaults < env < files)
   - Add configuration validation at startup

2. **Comprehensive Logging and Monitoring**
   - Implement structured logging with Winston and proper log levels
   - Use correlation IDs for request tracing
   - Implement proper log rotation and retention
   - Add business metrics and KPIs tracking
   - Implement health checks with dependencies (DB, Pub/Sub, MQTT)
   - Add performance monitoring and profiling
   - Implement proper error tracking and alerting
   - Add audit logging for security events
   - Use proper log aggregation for production

3. **Comprehensive Testing Strategy**
   - **Unit Tests**: Test all services, controllers, and utilities in isolation
   - **Integration Tests**: Test database operations, Pub/Sub integration, MQTT flows
   - **E2E Tests**: Test complete workflows from device registration to message flow
   - **Contract Tests**: Test API contracts and message schemas
   - **Performance Tests**: Load testing for concurrent connections and message throughput
   - **Security Tests**: Test authentication, authorization, and input validation
   - **Chaos Testing**: Test system resilience and failure scenarios
   - Use proper test data management and cleanup
   - Implement test coverage reporting with meaningful thresholds



## File Structure (NestJS Best Practices)
```
src/
├── app.module.ts
├── main.ts
├── config/
│   ├── configuration.ts           # Centralized config
│   ├── validation.ts              # Config validation schemas
│   ├── database.config.ts
│   ├── mqtt.config.ts
│   └── pubsub.config.ts
├── modules/
│   ├── device/
│   │   ├── device.module.ts
│   │   ├── controllers/
│   │   │   └── device.controller.ts
│   │   ├── services/
│   │   │   ├── device.service.ts
│   │   │   └── device-auth.service.ts
│   │   ├── repositories/
│   │   │   ├── device.repository.ts
│   │   │   └── device.repository.interface.ts
│   │   ├── entities/
│   │   │   ├── device.entity.ts
│   │   │   └── device-activity.entity.ts
│   │   ├── dto/
│   │   │   ├── create-device.dto.ts
│   │   │   ├── update-device.dto.ts
│   │   │   └── device-response.dto.ts
│   │   ├── interfaces/
│   │   └── constants/
│   ├── mqtt/
│   │   ├── mqtt.module.ts
│   │   ├── services/
│   │   │   ├── mqtt-broker.service.ts
│   │   │   ├── mqtt-auth.service.ts
│   │   │   └── mqtt-message.service.ts
│   │   ├── hooks/
│   │   │   ├── authentication.hook.ts
│   │   │   ├── authorization.hook.ts
│   │   │   └── message-publish.hook.ts
│   │   ├── interfaces/
│   │   ├── constants/
│   │   │   └── mqtt-topics.constant.ts
│   │   └── types/
│   ├── pubsub/
│   │   ├── pubsub.module.ts
│   │   ├── services/
│   │   │   ├── pubsub-client.service.ts
│   │   │   ├── message-forwarder.service.ts
│   │   │   └── command-distributor.service.ts
│   │   ├── interfaces/
│   │   ├── types/
│   │   └── constants/
│   ├── health/
│   │   ├── health.module.ts
│   │   ├── health.controller.ts
│   │   └── indicators/
│   └── auth/                      # If API authentication needed
│       ├── auth.module.ts
│       ├── strategies/
│       ├── guards/
│       └── decorators/
├── common/
│   ├── constants/
│   │   ├── app.constants.ts
│   │   └── error-codes.constants.ts
│   ├── decorators/
│   ├── dto/
│   │   └── pagination.dto.ts
│   ├── enums/
│   ├── exceptions/
│   │   ├── custom-exception.filter.ts
│   │   └── business-logic.exception.ts
│   ├── guards/
│   │   └── rate-limit.guard.ts
│   ├── interceptors/
│   │   ├── logging.interceptor.ts
│   │   ├── transform.interceptor.ts
│   │   └── timeout.interceptor.ts
│   ├── interfaces/
│   ├── pipes/
│   │   └── validation.pipe.ts
│   ├── types/
│   └── utils/
│       ├── logger.util.ts
│       └── crypto.util.ts
├── database/
│   ├── migrations/
│   ├── seeds/
│   ├── factories/                 # Test data factories
│   └── database.providers.ts
└── tests/
    ├── unit/
    ├── integration/
    ├── e2e/
    └── fixtures/
```

## Bun-Specific Files
```
bun.lock                          # Bun lock file tracked in VCS
bunfig.toml                       # Bun test runner configuration (preloads reflect-metadata)
Dockerfile                        # Multi-stage Bun image used by Compose
```

## Environment Variables
```env
# Database
DATABASE_HOST=localhost
DATABASE_PORT=5432
DATABASE_NAME=cloudlink_mqtt_gateway
DATABASE_USERNAME=postgres
DATABASE_PASSWORD=password

# MQTT
MQTT_TCP_PORT=1883
MQTT_WS_PORT=8080
MQTT_TLS_PORT=8883
MQTT_WSS_PORT=8443

# Pub/Sub
GOOGLE_CLOUD_PROJECT_ID=cloudlink-mqtt-gateway-dev
PUBSUB_EMULATOR_HOST=localhost:8681

# Application
NODE_ENV=development
LOG_LEVEL=info
API_PORT=3000
```

## Docker Compose Services
1. **PostgreSQL (`postgres`)**: `postgres:15-alpine` with persistent volume, health checks, and credentials sourced from the shared `.env` variables.
2. **Pub/Sub Emulator (`pubsub`)**: `google/cloud-sdk:emulators` image, started via `gcloud beta emulators pubsub start --host-port=0.0.0.0:8681`, exposing the emulator on `8681` and inheriting the project ID from `GOOGLE_CLOUD_PROJECT_ID`.
3. **Application (`app`)**: Builds from the local multi-stage `Dockerfile`, binds ports `3000`, `1883`, and `8080`, mounts the repository for live reload in development, and runs `bun run start:prod` against the production build artifact.
4. **Pub/Sub Emulator UI (`pubsub-ui`)**: `ghcr.io/neoscript/pubsub-emulator-ui:latest` serves a browser UI on port `4200` for inspecting emulator topics, subscriptions, and messages.

## Bun-Specific Docker Configuration
```dockerfile
# syntax=docker/dockerfile:1.7
FROM oven/bun:1.2.22-slim AS base
WORKDIR /app

FROM base AS deps
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM base AS builder
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN bun run build

FROM oven/bun:1.2.22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./
COPY --from=builder /app/bun.lock ./
COPY --from=deps /app/node_modules ./node_modules
EXPOSE 3000
CMD ["bun", "run", "start:prod"]
```

## Testing Strategy
1. **Unit Tests**: Individual service and hook testing
2. **Integration Tests**: MQTT client connections and message flows
3. **E2E Tests**: Complete device registration -> authentication -> message flow
4. **Load Tests**: Multiple concurrent device connections
5. **Security Tests**: Authentication bypass attempts and authorization validation

## Deployment Considerations
- **Production**: Replace emulator with real Google Pub/Sub
- **Security**: TLS certificates for MQTT broker
- **Scaling**: Consider MQTT broker clustering if needed
- **Monitoring**: Add Prometheus metrics and health checks
- **Backup**: PostgreSQL backup strategy

## Development Workflow with Bun
1. **Setup**: `bun install` (fast dependency installation)
2. **Infrastructure**: `docker-compose up -d postgres pubsub` (add `app` when you want the containerized API)
3. **Database**: `bun run migration:run` after containers are healthy
4. **Seed Data**: `bun run seed:run` to provision the demo device (optional in CI)
5. **Development**: `bun --hot src/main.ts` for local hot reload, or `docker-compose up app` for the containerized build
6. **Testing**: `bun run test` (Jest via Bun) – MQTT suites remain sequential because they exercise a live broker
7. **Linting**: `bun run lint:fix`
8. **Type Check**: `bun run typecheck`
9. **MQTT Testing**: Use mosquitto_pub/sub or custom test scripts
10. **API Testing**: Use Postman/Insomnia with OpenAPI spec

### Database Tooling Commands
- `bun run migration:generate -- database/migrations/<Name>` – diff entities against the connected database
- `bun run migration:run` – apply pending migrations via the shared TypeORM data source
- `bun run migration:revert` – roll back the latest migration
- `bun run seed:run` – apply demo seed data through the shared data source

## Key Bun Advantages
- **Faster Installation**: bun install is significantly faster than npm
- **Native TypeScript**: No need for ts-node in development
- **Hot Reload**: Built-in --hot flag for development
- **Built-in Test Runner**: Optional alternative to Jest
- **Better Performance**: Faster startup and runtime performance
- **Native Bundler**: Can replace webpack/rollup if needed

## Potential Bun Pitfalls to Watch
1. **Native Modules**: Verify rmqtt-js works with Bun (may need Node compatibility mode)
2. **Package Compatibility**: Some packages may have issues with Bun
3. **Debugging**: Ensure debugger works properly with Bun
4. **Production Readiness**: Monitor Bun's stability for production workloads
5. **CI/CD**: Update pipelines to use Bun instead of Node.js