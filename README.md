# inventory-api

Inventory API for a small shop. This is the project skeleton: it has a database connection, automated tests and a health endpoint. It has no business logic yet.

## Stack

- Node.js 24 or newer, npm
- TypeScript (ESM)
- Express 5
- Drizzle ORM with SQLite in a file (`better-sqlite3`)
- Vitest and supertest

## Getting started

1. Install the dependencies: `npm install`
2. Optional: copy `.env.example` to `.env` and change the values.
3. Apply the database migrations: `npm run db:migrate`
4. Start the development server: `npm run dev`
5. Check the server: `curl http://localhost:3000/health`

## Configuration

The server reads these environment variables. If a `.env` file exists, it loads them from that file.

| Variable  | Default                | Meaning                     |
| --------- | ---------------------- | --------------------------- |
| `PORT`    | `3000`                 | HTTP port                   |
| `DB_FILE` | `./data/inventory.db`  | Path to the SQLite database |

## Scripts

| Script                | What it does                                       |
| --------------------- | -------------------------------------------------- |
| `npm run dev`         | Starts the server with reload on file changes      |
| `npm run build`       | Compiles TypeScript from `src/` to `dist/`         |
| `npm start`           | Starts the compiled server from `dist/`            |
| `npm run typecheck`   | Checks the types without emitting files            |
| `npm test`            | Runs the tests once                                |
| `npm run db:generate` | Generates SQL migrations from `src/db/schema.ts`   |
| `npm run db:migrate`  | Applies the migrations in `drizzle/` to `DB_FILE`  |

The server does not apply migrations at startup. Run `npm run db:migrate` yourself.

## API

### `GET /health`

Checks that the server runs and the database answers.

- `200 {"status":"ok"}`: the server and the database work.
- `503 {"status":"error"}`: the database does not answer.

Unknown routes return `404 {"error":"Not Found"}`. Unexpected errors return `500 {"error":"Internal Server Error"}`.

## Project structure

```
src/
  app.ts            Express app; receives the database as a parameter
  server.ts         Reads the config, starts the server, shuts it down on SIGINT/SIGTERM
  db/client.ts      Creates the database connection
  db/schema.ts      Drizzle table definitions (empty for now)
  routes/health.ts  GET /health
tests/              Tests; each test file uses an in-memory database
drizzle/            Generated migrations
docs/agents/        Configuration for the agent skills
```
