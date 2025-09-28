# CloudLink MQTT Gateway
# CloudLink MQTT Gateway is a NestJS service that bridges an embedded MQTT broker to Google Cloud Pub/Sub. The project runs on the Bun runtime and ships with fully typed device management, authentication, and authorization flows.

## Getting Started

Install dependencies and launch the development server:

```bash
bun install
bun run start:dev
```

Build and run the compiled bundle:

```bash
bun run build
bun run start
```

### Database & migrations

Postgres runs locally via the provided `docker-compose.yml` file. Start the database, Pub/Sub emulator, and optional emulator UI before generating or running migrations:

```bash
docker-compose up -d postgres pubsub pubsub-ui
```

TypeORM is configured for code-first migrations. Diff your entities against the live schema with:

```bash
bun run migration:generate -- database/migrations/<Name>
```

The command produces a timestamped file under `database/migrations/`. Always review the generated SQL, then apply the migration with:

```bash
bun run migration:run
```

To revert the most recent migration:

```bash
bun run migration:revert
```

## Testing

Tests run through Jest via the project’s Bun scripts. The `test` family of commands now launches Node with `--experimental-vm-modules` so the in-memory PGlite Postgres driver can be loaded during database integration specs.

- Full suite: `bun run test`
- Watch mode: `bun run test:watch`
- Coverage report: `bun run test:cov`
- Focus a single file: `bun run test -- src/modules/device/device.module.integration.spec.ts`

> **Note:** The Pub/Sub command distributor integration spec spins up the Google Pub/Sub emulator through Testcontainers. Ensure Docker is running locally before executing the full suite or invoke just that file with `bun run test -- src/modules/pubsub/services/command-distributor.integration.spec.ts`.

### Pub/Sub emulator UI

- The Docker Compose stack exposes the [Pub/Sub Emulator UI](https://github.com/NeoScript/pubsub-emulator-ui) on <http://localhost:4200> for quick inspection of topics, subscriptions, and messages.
- After launching the stack, add a project inside the UI that points to the emulator endpoint (use `http://localhost:8681` when browsing from your host).
- The UI depends on the `pubsub` service; Compose handles the startup order automatically when you include `pubsub-ui` in the up command shown above.

### Bruno API collection

- A ready-to-use [Bruno](https://www.usebruno.com/) collection lives in `bruno-collection/Cloudlink MQTT Gateway/`. It covers the device CRUD workflow (`create`, `list`, `get`, `update`, `delete`, `reset password`) plus the health check endpoint.
- Launch the NestJS API (`bun run start:dev`) and supporting services (`docker-compose up -d postgres pubsub`) before firing requests.
- Open the collection folder in the Bruno desktop app or CLI. Select the bundled `Local` environment (`environments/local.bru`) to point `{{baseUrl}}` at `http://localhost:3000/api/v1`.
- Override the `baseUrl` or define additional variables if you run the API in Docker or on a remote host. Requests that require a `{{deviceId}}` parameter expect you to plug in the identifier returned by the create or list operations.

The device integration suite executes the real TypeORM migrations against an in-memory PGlite database, then exercises the device lifecycle and activity logging services end-to-end. MQTT-related specs still spin up a live `rmqtt-js` broker and interact with it using the official `mqtt` client library, so authentication and authorization hooks are verified without mocks.

Shared helpers for MQTT tests live in `src/modules/mqtt/test-utils/mqtt-test.utils.ts`. These utilities handle port allocation, client lifecycle management, and polling assertions so the service specs stay focused on behaviour.

> **Tip:** Each suite starts real infrastructure (broker or database), so keep test runs sequential and prefer targeting individual files when you only need a subset.

### MQTT topic authorization

Device sessions are restricted to a minimal topic surface:

- **Subscribe**: `command/{DEVICE_NAME}` and the system broadcast channel `$SYS/broadcast`.
- **Publish**: `event`, `telemetry`, and `command-response`.

All other topics are rejected by the authorization hooks and covered by unit/integration tests.

### MQTT → Pub/Sub forwarding reliability

Client messages that pass authentication and authorization are transformed and forwarded to Google Pub/Sub with added hardening:

- Deterministic topic mapping (`event` → `mqtt-events`, `telemetry` → `mqtt-telemetry`, `command-response` → `mqtt-command-responses`).
- Strongly typed payload transformer that validates payload size, infers JSON bodies, and enriches each publish with device metadata, deduplication IDs, and a schema version tag.
- Bounded asynchronous queue with configurable concurrency and backlog limits to protect the broker under load.
- Deduplication window (SHA-256 digest of topic, payload, and device identifiers) to keep QoS retries or client glitches from flooding Pub/Sub.
- Automatic retry with exponential backoff layered on top of the Pub/Sub client's own resilience primitives (circuit breaker + retries). After the final attempt the message is marked as failed and logged with context for observability.
- Lightweight in-memory metrics (forwarded, dropped, duplicates, retried, failed, queue depth) available via the forwarder service for future health checks.

### Pub/Sub → MQTT command distribution

Inbound commands published to the `PUBSUB_COMMAND_TOPIC` are streamed through a dedicated distributor that preserves per-device ordering, validates device state, and pushes the payload onto the MQTT broker:

- The service auto-creates the subscription (with message ordering enabled) and enforces flow-control limits via `PUBSUB_COMMAND_MAX_MESSAGES` so the broker can't be overwhelmed.
- Each command requires a `deviceUsername` attribute; the distributor resolves the target device, ensures it's active, and fans the payload out to `command/{deviceName}`.
- MQTT delivery uses QoS 1 (`AtLeastOnce`) by default and honours optional `mqttQos` / `mqttRetain` attributes when set.
- Transient failures (e.g., broker outage) trigger Pub/Sub retries; after `PUBSUB_COMMAND_MAX_DELIVERY_ATTEMPTS` the command is dropped with contextual logging.
- Invalid or orphaned commands (missing attributes, inactive devices) are acknowledged immediately to keep the subscription healthy.

## Project Structure

- `src/modules/device` – Device entities, DTOs, repository, service, and integration tests.
- `src/modules/mqtt` – MQTT broker, auth, and authorization services with real-client test coverage.
- `src/modules/pubsub` – Pub/Sub client factory, circuit breaker, and health indicator wiring.
- `implementation-plan.md` – Detailed roadmap and progress tracker for each project phase.

## Tooling

This project was created with `bun init` (Bun v1.2.22). Bun provides the runtime, package manager, and test runner, simplifying local development.

## Configuration

Google Pub/Sub connectivity is controlled through the following environment variables (defaults shown):

- `GOOGLE_CLOUD_PROJECT_ID` – Project identifier used for both production and emulator connections.
- `PUBSUB_EMULATOR_HOST` – Optional host:port for the local emulator.
- `PUBSUB_REQUEST_TIMEOUT_MS` – Per-request timeout applied to Pub/Sub RPCs (default `10000`).
- `PUBSUB_MAX_RETRIES` – Maximum retry attempts for transient Pub/Sub failures (default `3`).
- `PUBSUB_CIRCUIT_BREAKER_FAILURE_THRESHOLD` – Consecutive failures required to open the circuit breaker (default `5`).
- `PUBSUB_CIRCUIT_BREAKER_RESET_TIMEOUT_MS` – Cooldown window before the circuit breaker half-opens (default `30000`).
- `PUBSUB_HEALTHCHECK_TIMEOUT_MS` – Timeout applied to health-check probes (default `5000`).
- `MQTT_FORWARDER_MAX_CONCURRENCY` – Maximum number of concurrent MQTT→Pub/Sub publish operations (default `4`).
- `MQTT_FORWARDER_QUEUE_CAPACITY` – Total number of in-flight + queued forwards allowed before backpressure drops new messages (default `500`).
- `MQTT_FORWARDER_DEDUP_TTL_MS` – Deduplication window in milliseconds; identical messages inside the window are skipped (default `60000`).
- `MQTT_FORWARDER_MAX_ATTEMPTS` – Total publish attempts (initial try + retries) before a message is marked as failed (default `4`).
- `MQTT_FORWARDER_RETRY_BACKOFF_MS` – Base delay in milliseconds used for exponential backoff between retries (default `100`).
- `PUBSUB_COMMAND_TOPIC` – Pub/Sub topic that carries device commands to be fanned out to MQTT (default `command`).
- `PUBSUB_COMMAND_SUBSCRIPTION` – Subscription name consumed by the command distributor service (default `mqtt-command-distributor`).
- `PUBSUB_COMMAND_ACK_DEADLINE_SECONDS` – Ack deadline for the command subscription (default `30`).
- `PUBSUB_COMMAND_MAX_MESSAGES` – Maximum number of in-flight Pub/Sub messages processed concurrently (default `10`).
- `PUBSUB_COMMAND_MAX_DELIVERY_ATTEMPTS` – Delivery attempts before a command is dropped instead of retried (default `5`).
