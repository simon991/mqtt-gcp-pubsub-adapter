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

The test suite is powered by Bun’s built-in `bun test` runner. MQTT-related specs spin up a real `rmqtt-js` broker and interact with it using the official `mqtt` client library—no mocks—so hook behaviour is verified end-to-end.

- Unit and integration tests: `bun test src`
- Individual MQTT spec: `bun test src/modules/mqtt/services/mqtt-broker.service.spec.ts`

Shared helpers for MQTT tests live in `src/modules/mqtt/test-utils/mqtt-test.utils.ts`. These utilities handle port allocation, client lifecycle management, and polling assertions so the service specs stay focused on behaviour.

> **Tip:** Because the tests start an actual broker instance, avoid running multiple MQTT specs in parallel outside the default sequential Bun runner.

## Project Structure

- `src/modules/device` – Device entities, DTOs, repository, service, and integration tests.
- `src/modules/mqtt` – MQTT broker, auth, and authorization services with real-client test coverage.
- `implementation-plan.md` – Detailed roadmap and progress tracker for each project phase.

## Tooling

This project was created with `bun init` (Bun v1.2.22). Bun provides the runtime, package manager, and test runner, simplifying local development.
