# Bun Migration Plan

## Overview

This document outlines the migration from npm/Node.js tooling to Bun for the `llm-record-generator` monorepo. The frontend toolchain (Vite, React, Vitest) is unchanged — only the backend and monorepo orchestration are affected.

---

## What Changes vs. What Stays

| | Removed | Replaced With |
|---|---|---|
| `npm` (×3) | → | `bun` (×1, workspaces) |
| `dotenv` | → | Bun auto `.env` loading (built-in) |
| `tsx` | → | `bun --hot` (built-in) |
| `better-sqlite3` | → | `bun:sqlite` (built-in) |
| `vitest` (backend) | → | `bun:test` (built-in) |
| `concurrently` | → | `bun run --workspaces --parallel` (built-in) |

| | Stays | Reason |
|---|---|---|
| **Vite** | Frontend dev server | `import.meta.hot` (browser HMR) not yet in Bun |
| **Vitest** (frontend) | Component tests | `bun:test --dom` uses `happy-dom`; jsdom more mature for React Testing Library |
| **`tsc`** | Type checking | Bun strips types but does not type-check |
| **Drizzle ORM + drizzle-kit** | ORM + migrations | No Bun equivalent; just swap the driver |
| **Zod, OpenAI SDK, jsonrepair** | App logic | Pure JS/TS, nothing to replace |

---

## Tier 1 — Trivial, Zero Risk

### 1. Install Bun

```bash
curl -fsSL https://bun.sh/install | bash
bun --version  # verify ≥ 1.2.3
```

---

### 2. Bun Workspaces + Replace `concurrently`

Bun's `--workspaces --parallel` flag runs a script across all workspace packages concurrently with prefixed output. `concurrently` was only needed because npm couldn't do this.

**`package.json` (root):**
```json
{
  "name": "llm-record-generator",
  "private": true,
  "workspaces": ["backend", "frontend"],
  "scripts": {
    "dev": "bun run --workspaces --parallel dev",
    "test": "bun run --workspaces --parallel test",
    "db:migrate": "bun run --filter backend db:migrate",
    "setup": "bun install && bun run db:migrate"
  }
}
```

Then from the root:
```bash
rm -rf node_modules package-lock.json
rm -rf backend/node_modules backend/package-lock.json
rm -rf frontend/node_modules frontend/package-lock.json
bun install  # installs all workspaces from root in one shot
```

Remove `concurrently` from root `devDependencies`.

---

### 3. Remove `dotenv`

Bun automatically loads `.env` files before executing any script — `process.env` is populated with no configuration. Load order: `.env` → `.env.{NODE_ENV}` → `.env.local`. Variable expansion (`DB_URL=postgres://$DB_USER@...`) also works automatically.

**`backend/src/env.ts`** — delete line 2:
```ts
// Delete this line:
import "dotenv/config";
```

Remove `dotenv` from `backend/dependencies`.

---

### 4. Replace `tsx` with `bun --hot`

`--hot` soft-reloads changed modules without restarting the process, preserving `globalThis`. This means your SQLite connection (module-level state in `db.ts`) survives file saves instead of being torn down and re-opened on every change.

**`backend/package.json`:**
```json
"scripts": {
  "dev": "bun --hot src/index.ts",
  "db:generate": "drizzle-kit generate",
  "db:migrate": "bun src/migrate.ts",
  "test": "bun test",
  "test:watch": "bun test --watch"
}
```

> **Note:** If you observe stale state during development (e.g. a module's side effects not re-running cleanly), switch `--hot` to `--watch` for a full process restart instead.

Remove `tsx` from `backend/devDependencies`.

---

## Implementation Notes

Two things discovered during implementation that weren't in the original plan:

**`bun:test` module mocking requires `--preload` for module-level side effects**

`llm.ts` creates `const client = new OpenAI(...)` at module level (not inside the function). This means by the time `mock.module("openai", ...)` is called in a test file, `llm.ts` has already captured a real `OpenAI` instance. The fix is a preload file registered in `bunfig.toml` — this runs before any test module is evaluated, so the mock is in place when `llm.ts` first imports `openai`.

Added files:
- `backend/src/__tests__/llm-mock-preload.ts` — registers `mock.module("openai", ...)` and exports `mockCreate`
- `backend/bunfig.toml` — `[test] preload = ["./src/__tests__/llm-mock-preload.ts"]`

**`@types/bun` is required for `bun:sqlite`, `bun:test`, and `Bun.serve` types**

Add to backend `devDependencies` (or workspace root): `bun add -d @types/bun`

**`bun run test` vs `bun test` from the monorepo root**

`bun test` (the built-in) discovers all test files recursively across the entire repo and runs them with bun's runner — this breaks frontend tests that use vitest's `vi` API. Always use `bun run test` from the root to execute each workspace's `"test"` script (`bun test` in backend, `vitest run` in frontend).

---

## Tier 2 — Medium Effort, High Value

### 5. Replace `better-sqlite3` with `bun:sqlite`

`bun:sqlite` is built into the runtime (no install needed), 3–6x faster than `better-sqlite3`, and has a near-identical synchronous API. The key difference: no `.pragma()` method — use `db.run("PRAGMA ...")` instead.

Drizzle ORM has a first-class `bun-sqlite` adapter that preserves the same synchronous transaction API (`.get()`, `.all()`, `.run()` inside `db.transaction()`).

**`backend/src/db.ts`:**
```ts
import { Database } from "bun:sqlite";            // was: import Database from "better-sqlite3"
import { drizzle } from "drizzle-orm/bun-sqlite"; // was: drizzle-orm/better-sqlite3
import * as schema from "./schema.js";
import { dbEnv } from "./env.js";

export const sqlite = new Database(dbEnv.DATABASE_URL);
sqlite.run("PRAGMA journal_mode = WAL");           // was: sqlite.pragma("journal_mode = WAL")
sqlite.run("PRAGMA foreign_keys = ON");            // was: sqlite.pragma("foreign_keys = ON")

export const db = drizzle(sqlite, { schema });

export type AppDb = typeof db;
```

**`backend/src/migrate.ts`:**
```ts
import { migrate } from "drizzle-orm/bun-sqlite/migrator"; // was: better-sqlite3/migrator
import { db } from "./db.js";

migrate(db, { migrationsFolder: "./drizzle" });
console.log("Migrations complete.");
```

**`backend/src/__tests__/helpers.ts`** — same `bun:sqlite` import swap for in-memory test database.

Remove from `backend`:
- `dependencies`: `better-sqlite3`
- `devDependencies`: `@types/better-sqlite3`

Also delete `backend/vitest.config.ts`'s `pool: "forks"` workaround — it only existed because of `better-sqlite3`'s native module. The file can be deleted entirely; `bun test` needs no config for a basic Node environment.

---

### 6. Replace backend `vitest` with `bun:test`

`bun:test` is Jest-compatible and built into Bun. The full API mapping:

| Vitest | bun:test |
|---|---|
| `import { describe, it, expect, vi, beforeEach } from "vitest"` | `import { describe, it, expect, mock, spyOn, beforeEach } from "bun:test"` |
| `vi.fn()` | `mock()` |
| `vi.spyOn(obj, method)` | `spyOn(obj, method)` |
| `vi.mock("module", factory)` + `vi.hoisted(...)` | `mock.module("module", factory)` — no hoisting boilerplate needed |
| `.mockReset()`, `.mockResolvedValue()`, `.mockRejectedValueOnce()` | Identical — same Jest-compatible API |

**`backend/src/__tests__/llm.test.ts`** — the `vi.hoisted` pattern simplifies significantly. `mock.module()` is auto-hoisted like `vi.mock()`, so top-level variables are accessible inside the factory without any wrapper:

```ts
// Before (vitest) — vi.hoisted needed because vi.mock is hoisted above imports
import { describe, it, expect, vi, beforeEach } from "vitest";
const { mockCreate } = vi.hoisted(() => ({ mockCreate: vi.fn() }));
vi.mock("openai", () => ({
  default: class MockOpenAI {
    chat = { completions: { create: mockCreate } };
  },
}));

// After (bun:test) — mock.module is also hoisted; top-level variables work directly
import { describe, it, expect, mock, spyOn, beforeEach } from "bun:test";
const mockCreate = mock();
mock.module("openai", () => ({
  default: class MockOpenAI {
    chat = { completions: { create: mockCreate } };
  },
}));
```

**`backend/src/__tests__/app.test.ts`** — only the import line changes; all mock methods (`.mockReset()`, `.mockResolvedValue()`, etc.) are identical:

```ts
// Before
import { describe, it, expect, beforeEach, vi } from "vitest";
const mockLLM = vi.fn();
vi.spyOn(console, "error").mockImplementation(() => {});

// After
import { describe, it, expect, beforeEach, mock, spyOn } from "bun:test";
const mockLLM = mock();
spyOn(console, "error").mockImplementation(() => {});
```

Delete `backend/vitest.config.ts` — no config file needed for `bun test`.

Remove `vitest` from `backend/devDependencies`.

---

## Tier 3 — Optional, Architectural

### 7. Replace `express` + `cors` with Hono (optional)

Your app has 7 routes. Express works on Bun without any changes. This tier is only worth pursuing if you want a leaner dependency tree and better TypeScript (typed route params).

**Why Hono over raw `Bun.serve`:** `Bun.serve` now has a built-in router (v1.2.3+) but no CORS middleware — you'd set headers manually on every response. Hono has a CORS plugin, an Express-like routing API, and your `createApp(db, llm)` factory pattern maps directly.

**Packages removed:** `express`, `cors`, `@types/express`, `@types/cors`, `supertest`, `@types/supertest`
**Package added:** `hono` (~15KB, zero dependencies)

**Route migration shape:**
```ts
// Express (current)
app.get("/api/prompts", async (_req, res) => {
  const rows = await db.select()...;
  res.json(rows);
});

// Hono
app.get("/api/prompts", async (c) => {
  const rows = await db.select()...;
  return c.json(rows);
});
```

Key differences per route:
- `req.body` → `await c.req.json()` (async, explicit)
- `res.status(x).json(data)` → `return c.json(data, x)`
- `req.params.id` → `c.req.param("id")` (typed by route pattern)
- Global error handler: `app.onError((err, c) => c.json(...))` — no 4-param arity trick

**Testing with Hono** — `supertest` is replaced by Hono's native `app.fetch()`:
```ts
// Before (supertest)
const res = await request(app).get("/api/prompts");
expect(res.status).toBe(200);
expect(res.body).toEqual([]);

// After (Hono + native fetch)
const res = await app.fetch(new Request("http://localhost/api/prompts"));
expect(res.status).toBe(200);
expect(await res.json()).toEqual([]);
```

> **Verdict:** If you're already rewriting the backend tests for `bun:test` (Tier 2), the additional cost of migrating 7 routes to Hono is low. If not, keep Express — it works perfectly on Bun.

---

## Final Dependency Diff

### Removed

**`backend/dependencies`**
- `better-sqlite3`
- `dotenv`
- `express` *(Tier 3 only)*
- `cors` *(Tier 3 only)*

**`backend/devDependencies`**
- `tsx`
- `vitest`
- `@types/better-sqlite3`
- `supertest` *(Tier 3 only)*
- `@types/supertest` *(Tier 3 only)*
- `@types/express` *(Tier 3 only)*
- `@types/cors` *(Tier 3 only)*

**`root/devDependencies`**
- `concurrently`

### Added

**`backend/dependencies`**
- `hono` *(Tier 3 only)*

> Everything else (`bun:sqlite`, `bun:test`, `.env` loading, `--hot`, workspaces) is built into Bun — zero new packages.

---

## Files Changed

| File | Change |
|---|---|
| `root/package.json` | Add `workspaces`, replace scripts, remove `concurrently` |
| `backend/package.json` | Update scripts, remove deps |
| `backend/src/env.ts` | Delete `import "dotenv/config"` |
| `backend/src/db.ts` | Swap `bun:sqlite` + `drizzle-orm/bun-sqlite`, `.pragma()` → `.run("PRAGMA ...")` |
| `backend/src/migrate.ts` | Swap `drizzle-orm/bun-sqlite/migrator` |
| `backend/src/__tests__/helpers.ts` | Swap `bun:sqlite` import |
| `backend/src/__tests__/app.test.ts` | Swap `bun:test` imports, `vi.fn()` → `mock()`, `vi.spyOn()` → `spyOn()` |
| `backend/src/__tests__/llm.test.ts` | Swap `bun:test` imports, remove `vi.hoisted`, `vi.mock` → `mock.module` |
| `backend/vitest.config.ts` | **Delete** |
| `backend/src/app.ts` | *(Tier 3 only)* Rewrite for Hono |
| `backend/src/index.ts` | *(Tier 3 only)* Rewrite for Bun.serve |

---

## Verification Order

Run these in sequence after migration to catch issues early:

```bash
bun install                        # from root — verify workspaces resolve
bun run db:migrate                 # tests bun:sqlite + Drizzle migrator
bun run dev                        # tests bun --hot + SQLite connection survival
cd backend && bun test             # tests bun:test + mock API
cd frontend && bun test            # unchanged — verify nothing regressed
```
