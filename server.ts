import "dotenv/config";
import dns from "node:dns/promises";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { Request, Response } from "express";
import { GoogleGenAI, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getConfiguredApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === "MY_GEMINI_API_KEY") {
    return null;
  }
  return key;
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = getConfiguredApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // Loopback 127.0.0.0/8
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (normalized === "::1" || normalized === "::") return true;
    if (normalized.startsWith("::ffff:")) {
      return isPrivateOrBlockedIp(normalized.slice(7));
    }
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // Unique local
    if (normalized.startsWith("fe80")) return true; // Link-local
    if (normalized.startsWith("ff")) return true; // Multicast
    return false;
  }

  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL format.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are supported.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("URLs containing credentials are not allowed.");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error("Local or internal hostnames cannot be fetched.");
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error("Private or loopback IP addresses cannot be fetched.");
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true });
  if (!records.length) {
    throw new Error("Could not resolve host.");
  }
  for (const record of records) {
    if (isPrivateOrBlockedIp(record.address)) {
      throw new Error("Resolved address is in a restricted network range.");
    }
  }

  return parsed;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractHtmlMetadata(html: string): {
  title: string;
  description: string;
  excerpt: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogTitleMatch = html.match(
    /<meta[^>]+(?:property|name)=["']og:title["'][^>]+content=["']([^"']*)["'][^>]*>/i
  );
  const descMatch =
    html.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["'][^>]*>/i
    ) ||
    html.match(
      /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["'][^>]*>/i
    ) ||
    html.match(
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["'][^>]*>/i
    );

  const rawTitle = ogTitleMatch?.[1] || titleMatch?.[1] || "";
  const rawDesc = descMatch?.[1] || "";

  const bodyOnly = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ");

  const cleanText = decodeHtmlEntities(bodyOnly).slice(0, 5000);

  return {
    title: decodeHtmlEntities(rawTitle).slice(0, 200),
    description: decodeHtmlEntities(rawDesc).slice(0, 500),
    excerpt: cleanText,
  };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: "6mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get("/api/ai/status", (_req: Request, res: Response) => {
    res.json({ available: Boolean(getAiClient()) });
  });

  app.post("/api/fetch-url-metadata", async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === "string" ? req.body.url.trim() : "";
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: "Please provide a valid URL." });
      return;
    }

    try {
      let currentUrl = await assertSafePublicUrl(rawUrl);
      let response: globalThis.Response | null = null;

      for (let hop = 0; hop < 3; hop += 1) {
        const resAttempt = await fetch(currentUrl.toString(), {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(5000),
          headers: {
            "User-Agent": "ORBIT-Workspace-Fetcher/1.0",
            Accept: "text/html, text/plain;q=0.9",
          },
        });

        if (
          resAttempt.status >= 300 &&
          resAttempt.status < 400 &&
          resAttempt.headers.get("location")
        ) {
          const nextLocation = resAttempt.headers.get("location")!;
          const nextParsed = new URL(nextLocation, currentUrl);
          currentUrl = await assertSafePublicUrl(nextParsed.toString());
          continue;
        }

        response = resAttempt;
        break;
      }

      if (!response || !response.ok) {
        res.json({
          reachable: false,
          reason: response
            ? `Page responded with status ${response.status}.`
            : "Too many redirects.",
        });
        return;
      }

      const contentType = response.headers.get("content-type") || "";
      if (
        !contentType.includes("text/html") &&
        !contentType.includes("text/plain")
      ) {
        res.json({
          reachable: true,
          title: currentUrl.hostname,
          description: "",
          excerpt: "",
          contentType,
        });
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        res.json({ reachable: false, reason: "Empty response stream." });
        return;
      }

      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      const maxBytes = 256 * 1024;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          chunks.push(value);
          if (totalBytes >= maxBytes) {
            await reader.cancel();
            break;
          }
        }
      }

      const html = Buffer.concat(chunks).toString("utf-8");
      if (contentType.includes("text/plain")) {
        res.json({
          reachable: true,
          title: currentUrl.pathname.split("/").pop() || currentUrl.hostname,
          description: "",
          excerpt: html.slice(0, 5000),
        });
        return;
      }

      const meta = extractHtmlMetadata(html);
      res.json({
        reachable: true,
        ...meta,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not inspect URL.";
      res.json({
        reachable: false,
        reason: message,
      });
    }
  });

  app.post("/api/ai/analyze-item", async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          "AI features are unavailable because GEMINI_API_KEY is not configured on the server.",
      });
      return;
    }

    const title = typeof req.body?.title === "string" ? req.body.title.slice(0, 300) : "";
    const type = typeof req.body?.type === "string" ? req.body.type.slice(0, 50) : "note";
    const description =
      typeof req.body?.description === "string"
        ? req.body.description.slice(0, 1000)
        : "";
    const url = typeof req.body?.url === "string" ? req.body.url.slice(0, 2000) : "";
    const textContent =
      typeof req.body?.textContent === "string"
        ? req.body.textContent.slice(0, 35000)
        : "";
    const availableCategories: string[] = Array.isArray(req.body?.availableCategories)
      ? req.body.availableCategories
          .filter((c: unknown): c is string => typeof c === "string")
          .slice(0, 30)
      : ["Documents", "Research", "Work", "Personal", "Inspiration", "Miscellaneous"];

    const inlineAttachment = req.body?.inlineAttachment;
    const allowedMimeTypes = new Set([
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/gif",
      "application/pdf",
    ]);

    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (
      inlineAttachment &&
      typeof inlineAttachment.mimeType === "string" &&
      typeof inlineAttachment.dataBase64 === "string" &&
      allowedMimeTypes.has(inlineAttachment.mimeType) &&
      inlineAttachment.dataBase64.length <= 5_600_000
    ) {
      parts.push({
        inlineData: {
          mimeType: inlineAttachment.mimeType,
          data: inlineAttachment.dataBase64,
        },
      });
    }

    const promptText = [
      `Analyze this saved item from a personal digital library.`,
      `Item title: ${title || "(untitled)"}`,
      `Item type: ${type}`,
      url ? `Saved URL: ${url}` : "",
      description ? `Existing description: ${description}` : "",
      textContent ? `Available content:\n${textContent}` : "",
      `Available categories: ${availableCategories.join(", ")}`,
      `Provide a concise factual summary, a crisp one-sentence description, the best matching category from the available categories list, and 2 to 5 lowercase tags.`,
    ]
      .filter(Boolean)
      .join("\n\n");

    parts.push({ text: promptText });

    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: { parts },
        config: {
          systemInstruction:
            "You are a calm, accurate personal knowledge archivist. Base summaries and suggestions strictly on the provided title, metadata, text, or attached file. Never invent facts not present in the source.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description:
                  "Concise 2-3 sentence factual summary of the item based strictly on provided content.",
              },
              suggestedDescription: {
                type: Type.STRING,
                description: "A single clear sentence describing what this item is.",
              },
              suggestedCategory: {
                type: Type.STRING,
                description: "Exact name of the best matching category from the provided list.",
              },
              suggestedTags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "2 to 5 concise lowercase keyword tags.",
              },
            },
            required: [
              "summary",
              "suggestedDescription",
              "suggestedCategory",
              "suggestedTags",
            ],
          },
        },
      });

      const rawJson = (response.text ?? "{}").trim();
      const parsed = JSON.parse(rawJson);
      res.json({
        summary: typeof parsed.summary === "string" ? parsed.summary : "",
        suggestedDescription:
          typeof parsed.suggestedDescription === "string"
            ? parsed.suggestedDescription
            : "",
        suggestedCategory:
          typeof parsed.suggestedCategory === "string"
            ? parsed.suggestedCategory
            : "",
        suggestedTags: Array.isArray(parsed.suggestedTags)
          ? parsed.suggestedTags
              .filter((t: unknown): t is string => typeof t === "string")
              .map((t: string) => t.trim().toLowerCase())
              .filter(Boolean)
              .slice(0, 6)
          : [],
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to analyze item with AI.";
      res.status(502).json({ error: message });
    }
  });

  app.post("/api/ai/summarize-project", async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          "AI features are unavailable because GEMINI_API_KEY is not configured on the server.",
      });
      return;
    }

    const projectName =
      typeof req.body?.projectName === "string"
        ? req.body.projectName.slice(0, 200)
        : "Untitled Project";
    const projectDescription =
      typeof req.body?.projectDescription === "string"
        ? req.body.projectDescription.slice(0, 1000)
        : "";
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 50) : [];
    const tasks = Array.isArray(req.body?.tasks) ? req.body.tasks.slice(0, 50) : [];

    const prompt = [
      `Project: ${projectName}`,
      projectDescription ? `Description: ${projectDescription}` : "",
      `Linked items (${items.length}):`,
      ...items.map(
        (it: Record<string, unknown>, idx: number) =>
          `${idx + 1}. [${String(it.type || "item")}] ${String(it.title || "Untitled")} — ${String(it.description || "").slice(0, 250)}`
      ),
      `Tasks (${tasks.length}):`,
      ...tasks.map(
        (t: Record<string, unknown>, idx: number) =>
          `${idx + 1}. [${String(t.status || "todo")}, priority: ${String(t.priority || "normal")}] ${String(t.title || "")}${t.dueDate ? ` (due ${String(t.dueDate)})` : ""}`
      ),
      `Write a concise, grounded project brief summarizing what materials are collected, task progress, and immediate next focus areas based only on the items and tasks above.`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          systemInstruction:
            "You are a concise, factual project assistant. Summarize strictly what is present in the project items and tasks. Do not invent external facts or tasks.",
        },
      });
      res.json({ summary: response.text ?? "" });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to summarize project.";
      res.status(502).json({ error: message });
    }
  });

  app.post("/api/ai/semantic-search", async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          "AI natural-language search is unavailable because GEMINI_API_KEY is not configured on the server.",
      });
      return;
    }

    const query =
      typeof req.body?.query === "string" ? req.body.query.trim().slice(0, 400) : "";
    if (!query) {
      res.status(400).json({ error: "Search query is required." });
      return;
    }

    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 150) : [];
    const projects = Array.isArray(req.body?.projects)
      ? req.body.projects.slice(0, 50)
      : [];

    const corpus = [
      "ITEMS:",
      ...items.map((it: Record<string, unknown>) =>
        JSON.stringify({
          id: it.id,
          title: it.title,
          type: it.type,
          category: it.categoryName,
          tags: it.tags,
          description: it.description,
          snippet: typeof it.snippet === "string" ? it.snippet.slice(0, 200) : "",
        })
      ),
      "PROJECTS:",
      ...projects.map((p: Record<string, unknown>) =>
        JSON.stringify({
          id: p.id,
          name: p.name,
          description: p.description,
          tags: p.tags,
        })
      ),
    ].join("\n");

    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `User natural-language search query: "${query}"\n\nFind the most relevant items or projects from this personal library:\n${corpus}`,
        config: {
          systemInstruction:
            "Return only genuine conceptual or topical matches from the provided IDs. If nothing matches well, return an empty array.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              matches: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    entityType: { type: Type.STRING },
                    id: { type: Type.STRING },
                    reason: { type: Type.STRING },
                  },
                  required: ["entityType", "id", "reason"],
                },
              },
            },
            required: ["matches"],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{"matches":[]}').trim());
      const matches = Array.isArray(parsed.matches) ? parsed.matches.slice(0, 15) : [];
      res.json({ matches });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to run natural-language search.";
      res.status(502).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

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
    app.use(express.static(distDir));
    app.get("/{*path}", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`ORBIT server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error("Failed to start ORBIT server:", err);
  process.exit(1);
});
