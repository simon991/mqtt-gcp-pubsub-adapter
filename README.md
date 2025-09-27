# MQTT Pub/Sub Adapter

NestJS service that bridges an embedded MQTT broker to Google Cloud Pub/Sub. The project runs on the Bun runtime and ships with fully typed device management, authentication, and authorization flows.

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

Postgres runs locally via the provided `docker-compose.yml` file. Start the database (and optional Pub/Sub emulator) before generating or running migrations:

```bash
docker-compose up -d postgres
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

The device integration suite executes the real TypeORM migrations against an in-memory PGlite database, then exercises the device lifecycle and activity logging services end-to-end. MQTT-related specs still spin up a live `rmqtt-js` broker and interact with it using the official `mqtt` client library, so authentication and authorization hooks are verified without mocks.

Shared helpers for MQTT tests live in `src/modules/mqtt/test-utils/mqtt-test.utils.ts`. These utilities handle port allocation, client lifecycle management, and polling assertions so the service specs stay focused on behaviour.

> **Tip:** Each suite starts real infrastructure (broker or database), so keep test runs sequential and prefer targeting individual files when you only need a subset.

### MQTT topic authorization

Device sessions are restricted to a minimal topic surface:

- **Subscribe**: `command/{DEVICE_NAME}` and the system broadcast channel `$SYS/broadcast`.
- **Publish**: `event`, `telemetry`, and `command-response`.

All other topics are rejected by the authorization hooks and covered by unit/integration tests.

## Project Structure

- `src/modules/device` – Device entities, DTOs, repository, service, and integration tests.
- `src/modules/mqtt` – MQTT broker, auth, and authorization services with real-client test coverage.
- `implementation-plan.md` – Detailed roadmap and progress tracker for each project phase.

## Tooling

This project was created with `bun init` (Bun v1.2.22). Bun provides the runtime, package manager, and test runner, simplifying local development.
