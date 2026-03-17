import path from "path";
import { fileURLToPath } from "url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "../schema.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Resolve migrations folder relative to this file so it works regardless
// of which directory the test runner is invoked from
const MIGRATIONS_FOLDER = path.resolve(__dirname, "../../drizzle");

// Creates a fresh, fully-migrated, in-memory SQLite database.
//
// Why in-memory (:memory:)?
//   - Each call returns a completely isolated database that vanishes when the
//     variable goes out of scope — no cleanup code needed, no leftover files.
//   - better-sqlite3 is synchronous so :memory: is essentially instant,
//     making per-test DB creation cheap enough to do in beforeEach.
//
// Why run real migrations instead of creating tables manually?
//   - We want tests to run against exactly the same schema as production.
//     If a migration adds a column or changes a constraint, tests catch it
//     automatically without needing to update any test setup code.
export function createTestDb() {
  const sqlite = new Database(":memory:");
  // Match the same pragmas used in production (db.ts) so behaviour is identical
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return db;
}
