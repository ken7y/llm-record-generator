import { db, sqlite } from "./db.js";
import { createApp } from "./app.js";
import { queryLLM } from "./llm.js";
import { env } from "./env.js";

const app = createApp(db, queryLLM);

const server = Bun.serve({ fetch: app.fetch, port: env.PORT });

console.log(`Server running on http://localhost:${env.PORT}`);

async function shutdown(signal: string) {
  console.log(`\n${signal} received, shutting down…`);
  try {
    await server.stop();
  } finally {
    sqlite.close();
    process.exit(0);
  }
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
