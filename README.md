# CloudLink MQTT Gateway

![status badge](https://img.shields.io/badge/status-experimental-orange)
![runtime badge](https://img.shields.io/badge/runtime-bun-000?logo=bun&logoColor=fff)
![framework badge](https://img.shields.io/badge/framework-nestjs-E0234E?logo=nestjs&logoColor=white)

> **CloudLink MQTT Gateway** is a Bun-powered NestJS service that fuses an embedded rmqtt-js broker with Google Cloud Pub/Sub, pairing device-grade authentication and authorization with resilient message forwarding. The project stays in the **experimental** lane while Bun, rmqtt-js, and our distributed story continue to evolve.

## Table of Contents
- [CloudLink MQTT Gateway](#cloudlink-mqtt-gateway)
  - [Table of Contents](#table-of-contents)
  - [Status](#status)
  - [Why CloudLink?](#why-cloudlink)
  - [Feature Highlights](#feature-highlights)
  - [Architecture at a Glance](#architecture-at-a-glance)
  - [Quickstart](#quickstart)
    - [Prerequisites](#prerequisites)
    - [Bootstrap the local stack](#bootstrap-the-local-stack)
    - [Run the API (development)](#run-the-api-development)
    - [Run in Docker](#run-in-docker)
  - [Operational Workflow](#operational-workflow)
  - [Hands-on End-to-End Demo](#hands-on-end-to-end-demo)
    - [Prerequisites](#prerequisites-1)
    - [1. Create a device with Bruno](#1-create-a-device-with-bruno)
    - [2. Connect an MQTT test client](#2-connect-an-mqtt-test-client)
    - [3. Publish a device event over MQTT](#3-publish-a-device-event-over-mqtt)
    - [4. Send a command from Pub/Sub back to MQTT](#4-send-a-command-from-pubsub-back-to-mqtt)
  - [Testing \& Quality Gates](#testing--quality-gates)
  - [Configuration Cheat Sheet](#configuration-cheat-sheet)
  - [Tooling \& Ecosystem](#tooling--ecosystem)
  - [Roadmap \& Known Gaps](#roadmap--known-gaps)
  - [Community \& Contributing](#community--contributing)
  - [License](#license)

## Status
> ⚠️ **Experimental** — Expect API drift, sharp edges around Bun-native modules, and fast-moving documentation. If you ship this to production, please do so with rigorous staging, observability, and backups.

## Why CloudLink?
- **Unified IoT bridge**: Forward authenticated MQTT telemetry, events, and command responses directly into Google Cloud Pub/Sub.
- **Device-first security**: Enforces topic-level permissions, short-lived cache-backed credential lookups, and activity logging.
- **Cloud-ready resilience**: Built-in retries, circuit breaking, deduplication, and queue backpressure keep the broker stable under load.
- **Developer velocity**: Bun runtime, TypeScript-first NestJS modules, and a batteries-included local environment (`docker-compose`, seed scripts, Bruno collection).

## Feature Highlights
- **MQTT broker integration** via `rmqtt-js` with authentication hooks wired to PostgreSQL through TypeORM.
- **Topic authorization** locking device sessions to `command/{deviceName}`, `$SYS/broadcast`, `event`, `telemetry`, and `command-response`.
- **Pub/Sub outbound pipeline** with payload validation, deterministic topic mapping (`event` → `mqtt-events`, etc.), dedupe windows, and telemetry counters.
- **Command distributor** that streams Pub/Sub messages back to MQTT with ordering guarantees, QoS 1 delivery, and per-device flow control.
- **Centralized connection registry** backed by Redis/Memorystore to route device commands to the owning pod in horizontally-scaled deployments.
- **Health & observability** through Nest Terminus, structured logging, and forwarder metrics ready for future exporters.
- **Test suites** running real infrastructure (in-memory PGlite, rmqtt-js broker, Testcontainers Pub/Sub emulator) for end-to-end confidence.

## Architecture at a Glance
```
Devices ──MQTT──▶ rmqtt-js broker ──> NestJS MQTT hooks ──> Message transformer ──┐
                                                                              │
Google Cloud Pub/Sub ◀─ Command distributor ◀──── resilient Pub/Sub client ◀──┘
           ▲                              │
           └────────────── PostgreSQL / TypeORM / Device Services ────────────┘
```
Modules:
- `DeviceModule` – entities, repositories, DTOs, caching, and activity logging.
- `MqttModule` – broker lifecycle, auth/authorization hooks, forwarder integration.
- `PubsubModule` – resilient Pub/Sub client, forwarder, command distributor, health indicator.
- `HealthModule` – `/health` endpoint, dependency checks, and readiness surfaces.

## Quickstart
### Prerequisites
- [Bun](https://bun.sh/) ≥ 1.2.22
- Docker Desktop (for Postgres + Pub/Sub emulator)
- Node compatibility layer enabled (handled automatically by Bun)

### Bootstrap the local stack
```bash
bun install
docker-compose up -d postgres redis pubsub pubsub-ui
bun run migration:run
bun run seed:run # optional, seeds demo device credentials
```

- Postgres listens on `5432`.
- Redis listens on `6379` and powers the centralized connection registry.
- Pub/Sub emulator exposes `8681` (UI available at `http://localhost:4200`).

### Run the API (development)
```bash
bun run start:dev
```
- API available at `http://localhost:3000/api/v1`.
- MQTT broker TCP socket on `1883`, WebSocket on `8080`.

### Run in Docker
```bash
docker-compose up app
```
The compose service mounts the repo for hot reload and routes ports `3000/1883/8080` from the container.

## Operational Workflow
- **Generate migrations:** `bun run migration:generate -- database/migrations/<Name>`
- **Apply migrations:** `bun run migration:run`
- **Revert latest migration:** `bun run migration:revert`
- **Seed data:** `bun run seed:run`
- **Bruno API collection:** `bruno-collection/Cloudlink MQTT Gateway` (select `environments/local.bru`).
- **Health check:** `GET http://localhost:3000/api/v1/health`.
- **Pub/Sub emulator UI:** Browse to `http://localhost:4200`, click **Attach new project**, and enter the same project ID used by `GOOGLE_CLOUD_PROJECT_ID` (default `cloudlink-mqtt-gateway-dev`). Once attached you should see the seeded topics (`command`, `mqtt-events`, `mqtt-telemetry`, `mqtt-command-responses`) and the `mqtt-command-distributor` subscription created by `pubsub-init`.

## Horizontal Scaling & Connection Registry
The gateway maintains a centralized Redis registry that maps each connected device (`device:<clientId>`) to the pod IP that currently owns its MQTT session. Pub/Sub command messages consult this registry to determine whether a command can be published locally or must be forwarded to a peer via the internal `/api/v1/internal/command` endpoint.

- **Local development:** `docker-compose up redis app` now spins up Redis alongside Postgres and the Pub/Sub emulator. The app service sets `INSTANCE_IP=app`, which resolves to the compose service name and simulates intra-cluster routing.
- **Multi-instance simulation:** Bring up an additional replica with `docker-compose up app app-2` (or add `app-2` to your existing `up` command). The second container advertises `INSTANCE_IP=app-2`, shares Redis/Postgres/Pub/Sub and has no host port bindings, so only one instance exposes HTTP/MQTT to your workstation.
- **Production / GKE:** Point `REDIS_HOST` and `REDIS_PORT` at your Memorystore instance. Set `INSTANCE_IP` via the Kubernetes Downward API so that each pod advertises its own IP address.

Sample deployment snippet:

```yaml
env:
  - name: REDIS_HOST
    value: redis-memorystore.default.svc.cluster.local
  - name: REDIS_PORT
    value: "6379"
  - name: INSTANCE_IP
    valueFrom:
      fieldRef:
        fieldPath: status.podIP
lifecycle:
  preStop:
    exec:
      # Allow the NestJS SIGTERM handler to flush Redis keys before kubelet kills the pod
      command: ["/bin/sh", "-c", "sleep 20"]
```

The graceful shutdown handler listens for `SIGTERM`, removes all locally connected device keys from Redis, and then stops the broker so that the scheduler never routes commands to a terminating pod.

## Hands-on End-to-End Demo
Walk through the complete device ↔ cloud round trip using the Bruno collection, an MQTT client, and the Pub/Sub emulator UI.

### Prerequisites
- The docker compose stack is running (`docker compose up`), including Postgres, the Pub/Sub emulator, and the application container.
- You have [Bruno](https://www.usebruno.com/) installed.
- An MQTT client CLI such as [MQTTX CLI](https://mqttx.app/cli) (`npm install -g mqttx-cli`) or `mosquitto-clients` is available locally.

### 1. Create a device with Bruno
1. Open Bruno and import the collection at `bruno-collection/Cloudlink MQTT Gateway`.
2. Select the **Local** environment (`environments/local.bru`) so requests target `http://localhost:3000/api/v1`.
3. Run the **Devices → Create device** request. You can keep the defaults or update the body, for example:

   ```json
   {
     "deviceName": "edge-sensor-01",
     "username": "edge-sensor-01",
     "password": "supersafePass123!"
   }
   ```

4. The response echoes metadata about the device but not the password hash. Copy the `username` and `password` you just submitted—they will be needed for MQTT authentication.

### 2. Connect an MQTT test client
Subscribe to the device’s command topic so you can see messages forwarded from Pub/Sub. With MQTTX CLI:

```bash
mqttx sub \
  -h localhost \
  -p 1883 \
  -u edge-sensor-01 \
  -P supersafePass123! \
  -t "command/edge-sensor-01" \
  -i edge-sensor-01-cli
```

> _Alternative:_ with `mosquitto_sub` use `mosquitto_sub -h localhost -p 1883 -t command/edge-sensor-01 -u edge-sensor-01 -P supersafePass123! -i edge-sensor-01-cli`.

Keep this terminal open—the client will log any command messages pushed from the cloud.

### 3. Publish a device event over MQTT
Use the same credentials to publish on the `event` topic. This will be transformed into the `mqtt-events` Pub/Sub topic.

```bash
mqttx pub \
  -h localhost \
  -p 1883 \
  -u edge-sensor-01 \
  -P supersafePass123! \
  -t "event" \
  -m '{"device":"edge-sensor-01","temperature":22.5,"unit":"c"}'
```

Check the Pub/Sub emulator UI (`http://localhost:4200`) → project `cloudlink-mqtt-gateway-dev` → topic `mqtt-events` to see the message arrive. If you enable **Message ordering**, you can inspect the payload from the emulator directly.

### 4. Send a command from Pub/Sub back to MQTT

**Command topic schema**

The command distributor consumes ordered messages from the `command` topic using these fields:

- **Data** (`message.data`): binary payload forwarded directly to MQTT. We recommend publishing UTF-8 JSON so it is human readable (the Pub/Sub UI base64-encodes the text automatically).
- **Attributes** (`message.attributes`):
  - `deviceUsername` *(required)* – primary lookup key; must match the MQTT username that authenticated.
  - `deviceName` *(optional)* – overrides the MQTT topic suffix (`command/{deviceName}`) when you want to use a friendly name instead of the username.
  - `commandId` *(optional)* – used for logging and remote forwarding; defaults to the Pub/Sub message id.
  - `mqttQos` *(optional)* – `0`, `1`, or `2`; defaults to QoS 1.
  - `mqttRetain` *(optional)* – `true`/`false`; defaults to `false`.

If the connection registry reports that the device is connected to a different gateway instance, the service automatically forwards the payload to `/api/v1/internal/command` on that instance. When no active session exists the message is acknowledged and skipped (see `command-distributor.service.spec.ts` for edge cases).

**Publish from the emulator UI**

1. Browse to `http://localhost:4200`, attach project `cloudlink-mqtt-gateway-dev`, open the `command` topic, and click **Publish message**.
2. In **Message attributes**, add the keys above. At minimum set:
  - `deviceUsername`: `edge-sensor-01`
  - (optional) `deviceName`: `edge-sensor-01`
  - (optional) `commandId`: `cmd-001`
  - (optional) `mqttQos`: `1`
  - (optional) `mqttRetain`: `false`
3. Switch the payload editor to **Text** mode and provide the JSON you want to deliver (the UI handles base64 encoding). Example:

  ```json
  {
    "command": "set-threshold",
    "value": 18
  }
  ```

4. Publish the message. Watch the MQTT subscriber from step 2 print the payload almost immediately. Try disconnecting the MQTT client or changing attributes to see retry and offline scenarios that the unit/integration tests cover.

## Testing & Quality Gates
| Goal | Command | Notes |
| ---- | ------- | ----- |
| Full test suite | `bun run test` | Launches Jest via Node with `--experimental-vm-modules` so PGlite can load. |
| Watch mode | `bun run test:watch` | Useful for device & MQTT unit specs. |
| Coverage report | `bun run test:cov` | Outputs coverage summary and lcov data. |
| Lint | `bun run lint` | ESLint across `src` and `test`. |
| Lint (fix) | `bun run lint:fix` | Applies autofixes. |
| Type check | `bun run typecheck` | Runs `tsc --noEmit`. |

Each MQTT or Pub/Sub integration spec spins up real infrastructure; keep runs sequential for deterministic results. The device module integration suite runs TypeORM migrations against an in-memory PGlite instance, while the Pub/Sub command distributor spec launches the Google emulator through Testcontainers—make sure Docker Desktop is running before executing those tests or isolate them with `bun run test -- <path>`.

## Configuration Cheat Sheet
| Environment variable | Default | Purpose |
| -------------------- | ------- | ------- |
| `API_PORT` | `3000` | HTTP API port (`/api/v1`). |
| `DATABASE_HOST` / `DATABASE_PORT` | `localhost` / `5432` | PostgreSQL connection target. |
| `DATABASE_NAME` / `DATABASE_USERNAME` / `DATABASE_PASSWORD` | `cloudlink_mqtt_gateway` / `postgres` / `postgres` | Database credentials (mirrors docker compose defaults). |
| `MQTT_TCP_PORT` / `MQTT_WS_PORT` | `1883` / `8080` | Broker TCP & WebSocket listeners. |
| `REDIS_HOST` | `localhost` | Redis/Memorystore endpoint for the connection registry. |
| `REDIS_PORT` | `6379` | Redis/Memorystore port. |
| `INSTANCE_IP` | `127.0.0.1` | Pod-local IP (inject via Downward API in Kubernetes). |
| `GOOGLE_CLOUD_PROJECT_ID` | `cloudlink-mqtt-gateway-dev` | Pub/Sub project ID for emulator or production. |
| `PUBSUB_EMULATOR_HOST` | `localhost:8681` | Routes Pub/Sub SDK to emulator. Leave unset in production. |
| `PUBSUB_REQUEST_TIMEOUT_MS` | `10000` | Pub/Sub RPC timeout per request. |
| `PUBSUB_MAX_RETRIES` | `3` | Retry cap for transient failures. |
| `PUBSUB_COMMAND_TOPIC` | `command` | Source topic for commands pushed to devices. |
| `PUBSUB_COMMAND_SUBSCRIPTION` | `mqtt-command-distributor` | Subscription consumed by command distributor service. |
| `PUBSUB_COMMAND_ACK_DEADLINE_SECONDS` | `30` | Ack deadline applied to Pub/Sub command subscription. |
| `PUBSUB_COMMAND_MAX_MESSAGES` | `10` | Upper bound on concurrent Pub/Sub messages processed by the distributor. |
| `PUBSUB_COMMAND_MAX_DELIVERY_ATTEMPTS` | `5` | Number of retries before a command is dropped as a dead letter. |
| `MQTT_FORWARDER_MAX_CONCURRENCY` | `4` | Concurrent Pub/Sub publish operations. |
| `MQTT_FORWARDER_QUEUE_CAPACITY` | `500` | Total in-flight + queued MQTT publishes before backpressure kicks in. |
| `MQTT_FORWARDER_DEDUP_TTL_MS` | `60000` | Window in which duplicate MQTT payloads are suppressed. |
| `MQTT_FORWARDER_MAX_ATTEMPTS` | `4` | Publish attempts (initial + retries) before a message is marked failed. |
| `MQTT_FORWARDER_RETRY_BACKOFF_MS` | `100` | Base delay in milliseconds for exponential retry backoff. |
| `PUBSUB_HEALTHCHECK_TIMEOUT_MS` | `5000` | Timeout for health indicator checks against Pub/Sub. |
| `PUBSUB_CIRCUIT_BREAKER_FAILURE_THRESHOLD` | `5` | Consecutive failures required to open the Pub/Sub circuit breaker. |
| `PUBSUB_CIRCUIT_BREAKER_RESET_TIMEOUT_MS` | `30000` | Cooldown period before the circuit breaker transitions to half-open. |

> See `src/config/*.ts` for full Joi validation schemas and additional options (circuit breaker thresholds, dedupe TTL, etc.).

## Tooling & Ecosystem
- **Bun runtime** handles package management, TypeScript compilation, and hot reload.
- **TypeORM** with code-first migrations and dedicated scripts.
- **Docker Compose** orchestrates Postgres, Pub/Sub emulator, UI, and the application container.
- **Jest + Testcontainers** drive integration coverage (PGlite database, Pub/Sub emulator).
- **Bruno collection** offers ready-made API calls for device lifecycle testing.

## Roadmap & Known Gaps
- TLS termination and certificate rotation for MQTT listeners.
- Pluggable metrics exporter (Prometheus / OpenTelemetry) for forwarder counters.
- Horizontal scaling patterns and clustering guidance for rmqtt-js.
- Advanced API authentication (JWT/RBAC) for device admin endpoints.
- Production hardening stories: connection pooling tuning, chaos testing, cold start analysis.

Have an idea or ran into friction? [Open an issue](https://github.com/simon991/CloudLink-MQTT-Gateway/issues) and tell us how we can de-risk the experimental bits.

## Community & Contributing
We welcome design discussions, benchmarks, and integration stories. Jump in via:
- Issues for bug reports, feature ideas, or Bun compatibility findings.
- Pull requests with targeted fixes or documentation improvements (please include tests when changing behavior).
- Discussions in the repository for architectural proposals.

If you are new to the project, start with documentation or test improvements—they are the fastest path to understanding the codebase.

## License
Distributed under the MIT License. See `LICENSE` for details.
