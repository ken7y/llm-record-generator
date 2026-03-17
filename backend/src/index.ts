import { db, sqlite } from "./db.js";
import { createApp } from "./app.js";
import { queryLLM } from "./llm.js";
import { env } from "./env.js";

const app = createApp(db, queryLLM);

const server = app.listen(env.PORT, () => {
  console.log(`Server running on http://localhost:${env.PORT}`);
});

function shutdown(signal: string) {
  console.log(`\n${signal} received, shutting down…`);
  server.close(() => {
    sqlite.close();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
