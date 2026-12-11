import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import { readFileSync } from "fs";
import { config } from "./config";
import { listPosts } from "./cloudinary";

const app = express();

app.use(cors({ origin: config.corsOrigins === "*" ? "*" : config.corsOrigins.split(",").map((o) => o.trim()) }));

app.get("/health", (_req, res) => res.json({ ok: true }));

// Optional key: agar CLIENT_API_KEY set hai to frontend ko x-api-key bhejna hoga
app.use((req: Request, res: Response, next: NextFunction) => {
  if (config.clientApiKey && req.header("x-api-key") !== config.clientApiKey) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }
  next();
});

app.get("/api/users", (_req, res) => {
  res.json({ success: true, data: JSON.parse(readFileSync("usernames.json", "utf8")) });
});

// GET /api/users/:username/posts?limit=20&cursor=...
app.get("/api/users/:username/posts", async (req, res) => {
  try {
    const username = req.params.username.replace(/^@/, "").toLowerCase();
    const limit = Math.min(Number(req.query.limit) || 20, 50);
    const data = await listPosts(username, limit, req.query.cursor as string | undefined);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message });
  }
});

export default app;
