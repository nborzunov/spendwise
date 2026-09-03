import "@finance-tracker/domain";
import { Hono } from "hono";

export function createApp(): Hono {
  const app = new Hono();
  app.get("/health", (context) => context.json({ ok: true }));
  return app;
}
