import "dotenv/config";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import express from "express";
import type { Express, Request, Response } from "express";
import type { GoogleGenAI } from "@google/genai";
import { createApiApp } from "./server/app.ts";
import type { BlobStorageClient } from "./server/app.ts";
import { sanitizeInternalLog } from "./server/security.ts";
import type { RateLimiter } from "./server/security.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

export interface CreateAppOptions {
  enableFrontend?: boolean;
  rateLimiter?: RateLimiter;
  aiClientOverride?: GoogleGenAI | null;
  blobClientOverride?: BlobStorageClient;
  trustProxyOverride?: number | false;
}

export async function createApp(options: CreateAppOptions = {}): Promise<{
  app: Express;
  httpServer: http.Server;
}> {
  const app = createApiApp({
    rateLimiter: options.rateLimiter,
    aiClientOverride: options.aiClientOverride,
    blobClientOverride: options.blobClientOverride,
    trustProxyOverride: options.trustProxyOverride,
  });

  const httpServer = http.createServer(app);

  if (options.enableFrontend !== false) {
    if (process.env.NODE_ENV !== "production") {
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: process.env.DISABLE_HMR === "true" ? false : true,
          ws: { server: httpServer },
        },
        appType: "spa",
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(__dirname, "dist");
      const indexHtmlPath = path.join(distDir, "index.html");
      if (!fs.existsSync(indexHtmlPath)) {
        throw new Error(
          "Production static build not found at dist/index.html. Run `npm run build` first."
        );
      }
      app.use(express.static(distDir));
      app.get("/{*path}", (_req: Request, res: Response) => {
        res.sendFile(indexHtmlPath);
      });
    }
  }

  return { app, httpServer };
}

const isEntryPoint =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntryPoint) {
  createApp()
    .then(({ httpServer }) => {
      httpServer.listen(PORT, "0.0.0.0", () => {
        console.log(`ORBIT server listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err) => {
      console.error("Failed to start ORBIT server:", sanitizeInternalLog(err));
      process.exit(1);
    });
}
