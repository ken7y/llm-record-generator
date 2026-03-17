import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { db } from "./db.js";

migrate(db, { migrationsFolder: "./drizzle" });
console.log("Migrations complete.");
