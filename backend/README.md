# Backend

Express + TypeScript API server with Drizzle ORM and SQLite.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start dev server with hot reload (tsx watch) |
| `npm run db:generate` | Generate a new Drizzle migration from schema changes |
| `npm run db:migrate` | Run pending migrations |
| `npm test` | Run tests (Vitest) |

## Project Structure

```
src/
├── index.ts        # Server entrypoint + graceful shutdown
├── app.ts          # Express app factory (DI for testability)
├── schema.ts       # Drizzle table definitions (prompts, records)
├── db.ts           # SQLite connection + Drizzle instance
├── env.ts          # Zod-validated environment variables
├── llm.ts          # LLM client (OpenAI-compatible, defaults to DeepSeek)
├── validators.ts   # Shared Zod schemas for request validation
├── migrate.ts      # Migration runner
└── __tests__/
    ├── app.test.ts   # API route integration tests (supertest + in-memory DB)
    ├── llm.test.ts   # LLM response parsing unit tests
    └── helpers.ts    # Test DB factory
```

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/prompts` | List all prompts (newest first) |
| `POST` | `/api/prompts` | Create prompt, query LLM, save records |
| `PUT` | `/api/prompts/:id/rerun` | Edit prompt text, regenerate records |
| `DELETE` | `/api/prompts/:id` | Delete prompt + cascade records |
| `GET` | `/api/prompts/:id/records` | Get records for a prompt |
| `PUT` | `/api/records/:id` | Update a record |
| `DELETE` | `/api/records/:id` | Delete a record |
