import { GoogleGenAI, Type } from "@google/genai";
import { del, get } from "@vercel/blob";
import { handleUpload } from "@vercel/blob/client";
import type { HandleUploadBody } from "@vercel/blob/client";
import express from "express";
import type { Express, Request, Response } from "express";
import {
  ALLOWED_ATTACHMENT_MIMES,
  MAX_DIRECT_ATTACHMENT_BYTES,
  MAX_INLINE_ATTACHMENT_BYTES,
  apiJsonErrorHandler,
  applyApiSecurityHeaders,
  assertSafePublicUrl,
  createDefaultRateLimiter,
  detectTrustedMimeType,
  jsonBodyWithLimit,
  requireJsonContentType,
  resolveTrustProxySetting,
  safeRequestText,
  sanitizeInternalLog,
  validateAnalyzeItemBody,
  validateAttachmentUploadRequestBody,
  validateFetchUrlBody,
  validateSameOrigin,
  validateSemanticSearchBody,
  validateSummarizeProjectBody,
} from "./security.ts";
import type { RateLimiter } from "./security.ts";

export interface BlobStorageClient {
  isConfigured(): boolean;
  issueClientUploadToken(
    req: Request,
    body: HandleUploadBody
  ): Promise<{ type: string; clientToken?: string }>;
  getPrivateBlobBuffer(
    pathname: string,
    maxBytes: number
  ): Promise<{ buffer: Buffer; contentType: string } | null>;
  deleteBlob(pathname: string): Promise<void>;
}

function getConfiguredBlobToken(): string | null {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (
    !token ||
    token === "MY_BLOB_READ_WRITE_TOKEN" ||
    !token.startsWith("vercel_blob_rw_")
  ) {
    return null;
  }
  return token;
}

function hasBlobStorageCredentials(): boolean {
  if (getConfiguredBlobToken()) return true;
  return Boolean(
    process.env.BLOB_STORE_ID?.trim() && process.env.VERCEL_OIDC_TOKEN?.trim()
  );
}

export function createVercelBlobStorageClient(): BlobStorageClient {
  return {
    isConfigured(): boolean {
      return hasBlobStorageCredentials();
    },

    async issueClientUploadToken(req: Request, body: HandleUploadBody) {
      const token = getConfiguredBlobToken() ?? undefined;
      return handleUpload({
        token,
        request: req,
        body,
        onBeforeGenerateToken: async () => ({
          allowedContentTypes: Array.from(ALLOWED_ATTACHMENT_MIMES),
          maximumSizeInBytes: MAX_DIRECT_ATTACHMENT_BYTES,
          validUntil: Date.now() + 5 * 60 * 1000,
          addRandomSuffix: true,
          allowOverwrite: false,
          ttlDays: 1,
        }),
      });
    },

    async getPrivateBlobBuffer(pathname: string, maxBytes: number) {
      const token = getConfiguredBlobToken() ?? undefined;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      try {
        const result = await get(pathname, {
          access: "private",
          useCache: false,
          token,
          abortSignal: controller.signal,
        });
        if (!result || result.statusCode !== 200 || !result.stream) {
          return null;
        }
        if (result.blob.size > maxBytes) {
          throw new Error("Uploaded attachment exceeds size limit.");
        }

        const reader = result.stream.getReader();
        const chunks: Buffer[] = [];
        let total = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error("Uploaded attachment exceeds size limit.");
          }
          chunks.push(Buffer.from(value));
        }

        return {
          buffer: Buffer.concat(chunks),
          contentType: result.blob.contentType || "application/octet-stream",
        };
      } finally {
        clearTimeout(timeout);
      }
    },

    async deleteBlob(pathname: string) {
      const token = getConfiguredBlobToken() ?? undefined;
      await del(pathname, token ? { token } : undefined);
    },
  };
}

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

export interface CreateApiAppOptions {
  rateLimiter?: RateLimiter;
  aiClientOverride?: GoogleGenAI | null;
  blobClientOverride?: BlobStorageClient;
  trustProxyOverride?: number | false;
}

export function createApiApp(options: CreateApiAppOptions = {}): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set(
    "trust proxy",
    options.trustProxyOverride !== undefined
      ? options.trustProxyOverride
      : resolveTrustProxySetting()
  );

  const limiter = options.rateLimiter ?? createDefaultRateLimiter();
  const blobClient = options.blobClientOverride ?? createVercelBlobStorageClient();
  const resolveAiClient = (): GoogleGenAI | null =>
    options.aiClientOverride !== undefined
      ? options.aiClientOverride
      : getAiClient();

  app.use("/api", applyApiSecurityHeaders);
  app.use(
    "/api",
    limiter.middleware({
      name: "api_baseline",
      windowMs: 60_000,
      maxRequests: 120,
    })
  );

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get(
    "/api/ai/status",
    validateSameOrigin,
    (_req: Request, res: Response) => {
      res.json({
        available: Boolean(resolveAiClient()),
        blobUploadAvailable: blobClient.isConfigured(),
        maxDirectUploadBytes: MAX_DIRECT_ATTACHMENT_BYTES,
        maxInlineBytes: MAX_INLINE_ATTACHMENT_BYTES,
      });
    }
  );

  app.post(
    "/api/attachments/upload",
    validateSameOrigin,
    requireJsonContentType,
    limiter.middleware({
      name: "attachments_upload",
      windowMs: 60_000,
      maxRequests: 15,
    }),
    jsonBodyWithLimit("16kb"),
    async (req: Request, res: Response) => {
      const validation = validateAttachmentUploadRequestBody(req.body);
      if (!validation.ok) {
        res.status(400).json({ error: validation.error });
        return;
      }

      if (!blobClient.isConfigured()) {
        res.status(503).json({
          error:
            "Private blob upload storage is not configured on the server.",
        });
        return;
      }

      try {
        const result = await blobClient.issueClientUploadToken(
          req,
          req.body as HandleUploadBody
        );
        res.json(result);
      } catch (err) {
        console.error(
          "[ORBIT attachments upload token error]",
          sanitizeInternalLog(err)
        );
        res.status(400).json({
          error: "Could not authorize attachment upload.",
        });
      }
    }
  );

  app.post(
    "/api/fetch-url-metadata",
    validateSameOrigin,
    requireJsonContentType,
    limiter.middleware({
      name: "fetch_url_metadata",
      windowMs: 60_000,
      maxRequests: 20,
    }),
    jsonBodyWithLimit("16kb"),
    async (req: Request, res: Response) => {
      const validation = validateFetchUrlBody(req.body);
      if (!validation.ok) {
        res.status(400).json({ error: validation.error });
        return;
      }

      try {
        let currentUrl = await assertSafePublicUrl(validation.data.url);
        let result: Awaited<ReturnType<typeof safeRequestText>> | null = null;

        for (let hop = 0; hop < 3; hop += 1) {
          const attempt = await safeRequestText(currentUrl, 256 * 1024, 5000);
          if (
            attempt.statusCode >= 300 &&
            attempt.statusCode < 400 &&
            attempt.location
          ) {
            const nextParsed = new URL(attempt.location, currentUrl);
            currentUrl = await assertSafePublicUrl(nextParsed.toString());
            continue;
          }
          result = attempt;
          break;
        }

        if (!result || result.statusCode < 200 || result.statusCode >= 300) {
          res.json({
            reachable: false,
            reason: result
              ? `Page responded with status ${result.statusCode}.`
              : "Too many redirects.",
          });
          return;
        }

        if (
          !result.contentType.includes("text/html") &&
          !result.contentType.includes("text/plain")
        ) {
          res.json({
            reachable: true,
            title: currentUrl.hostname,
            description: "",
            excerpt: "",
            contentType: result.contentType,
          });
          return;
        }

        if (result.contentType.includes("text/plain")) {
          res.json({
            reachable: true,
            title: currentUrl.pathname.split("/").pop() || currentUrl.hostname,
            description: "",
            excerpt: result.body.slice(0, 5000),
          });
          return;
        }

        const meta = extractHtmlMetadata(result.body);
        res.json({
          reachable: true,
          ...meta,
        });
      } catch (err) {
        const msg = sanitizeInternalLog(err);
        const safeReason =
          msg.includes("URL") ||
          msg.includes("http") ||
          msg.includes("Private") ||
          msg.includes("Local") ||
          msg.includes("restricted") ||
          msg.includes("timed out")
            ? msg
            : "Could not fetch URL metadata.";
        res.json({
          reachable: false,
          reason: safeReason,
        });
      }
    }
  );

  app.post(
    "/api/ai/analyze-item",
    validateSameOrigin,
    requireJsonContentType,
    limiter.middleware({
      name: "ai_analyze_item",
      windowMs: 60_000,
      maxRequests: 12,
    }),
    jsonBodyWithLimit("3mb"),
    async (req: Request, res: Response) => {
      const validation = validateAnalyzeItemBody(req.body);
      if (!validation.ok) {
        res.status(400).json({ error: validation.error });
        return;
      }

      const {
        title,
        type,
        description,
        url,
        textContent,
        availableCategories,
        inlineAttachment,
        attachmentRef,
      } = validation.data;

      const ai = resolveAiClient();
      if (!ai) {
        if (attachmentRef && blobClient.isConfigured()) {
          await blobClient.deleteBlob(attachmentRef.pathname).catch(() => {});
        }
        res.status(503).json({
          error:
            "AI features are unavailable because GEMINI_API_KEY is not configured on the server.",
        });
        return;
      }

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      try {
        if (attachmentRef) {
          if (!blobClient.isConfigured()) {
            res.status(503).json({
              error:
                "Private blob storage is not configured on the server for attachment analysis.",
            });
            return;
          }

          const fetched = await blobClient.getPrivateBlobBuffer(
            attachmentRef.pathname,
            MAX_DIRECT_ATTACHMENT_BYTES
          );

          if (!fetched || fetched.buffer.byteLength === 0) {
            res.status(400).json({
              error: "Uploaded attachment could not be found.",
            });
            return;
          }

          const detectedMime = detectTrustedMimeType(fetched.buffer);
          if (!detectedMime) {
            res.status(400).json({
              error:
                "Uploaded attachment binary signature does not match a supported image or PDF format.",
            });
            return;
          }

          parts.push({
            inlineData: {
              mimeType: detectedMime,
              data: fetched.buffer.toString("base64"),
            },
          });
        } else if (inlineAttachment) {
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
                  description:
                    "A single clear sentence describing what this item is.",
                },
                suggestedCategory: {
                  type: Type.STRING,
                  description:
                    "Exact name of the best matching category from the provided list.",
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
        console.error("[AI analyze-item error]", sanitizeInternalLog(err));
        const errMsg = sanitizeInternalLog(err);
        if (errMsg.includes("exceeds size limit")) {
          res.status(413).json({
            error: "Uploaded attachment exceeds the 10 MB size limit.",
          });
          return;
        }
        res.status(502).json({
          error:
            "AI service could not complete item analysis. Please try again.",
        });
      } finally {
        if (attachmentRef && blobClient.isConfigured()) {
          await blobClient.deleteBlob(attachmentRef.pathname).catch(() => {});
        }
      }
    }
  );

  app.post(
    "/api/ai/summarize-project",
    validateSameOrigin,
    requireJsonContentType,
    limiter.middleware({
      name: "ai_summarize_project",
      windowMs: 60_000,
      maxRequests: 10,
    }),
    jsonBodyWithLimit("128kb"),
    async (req: Request, res: Response) => {
      const validation = validateSummarizeProjectBody(req.body);
      if (!validation.ok) {
        res.status(400).json({ error: validation.error });
        return;
      }

      const ai = resolveAiClient();
      if (!ai) {
        res.status(503).json({
          error:
            "AI features are unavailable because GEMINI_API_KEY is not configured on the server.",
        });
        return;
      }

      const { projectName, projectDescription, items, tasks } = validation.data;

      const prompt = [
        `Project: ${projectName}`,
        projectDescription ? `Description: ${projectDescription}` : "",
        `Linked items (${items.length}):`,
        ...items.map(
          (it, idx) =>
            `${idx + 1}. [${it.type}] ${it.title} — ${it.description.slice(0, 250)}`
        ),
        `Tasks (${tasks.length}):`,
        ...tasks.map(
          (t, idx) =>
            `${idx + 1}. [${t.status}, priority: ${t.priority}] ${t.title}${t.dueDate ? ` (due ${t.dueDate})` : ""}`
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
        console.error("[AI summarize-project error]", sanitizeInternalLog(err));
        res.status(502).json({
          error:
            "AI service could not generate the project summary. Please try again.",
        });
      }
    }
  );

  app.post(
    "/api/ai/semantic-search",
    validateSameOrigin,
    requireJsonContentType,
    limiter.middleware({
      name: "ai_semantic_search",
      windowMs: 60_000,
      maxRequests: 20,
    }),
    jsonBodyWithLimit("256kb"),
    async (req: Request, res: Response) => {
      const validation = validateSemanticSearchBody(req.body);
      if (!validation.ok) {
        res.status(400).json({ error: validation.error });
        return;
      }

      const ai = resolveAiClient();
      if (!ai) {
        res.status(503).json({
          error:
            "AI natural-language search is unavailable because GEMINI_API_KEY is not configured on the server.",
        });
        return;
      }

      const { query, items, projects } = validation.data;

      const corpus = [
        "ITEMS:",
        ...items.map((it) =>
          JSON.stringify({
            id: it.id,
            title: it.title,
            type: it.type,
            category: it.categoryName,
            tags: it.tags,
            description: it.description,
            snippet: it.snippet.slice(0, 200),
          })
        ),
        "PROJECTS:",
        ...projects.map((p) =>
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
        const matches = Array.isArray(parsed.matches)
          ? parsed.matches.slice(0, 15)
          : [];
        res.json({ matches });
      } catch (err) {
        console.error("[AI semantic-search error]", sanitizeInternalLog(err));
        res.status(502).json({
          error:
            "AI search could not complete the request. Please try again.",
        });
      }
    }
  );

  app.use("/api", apiJsonErrorHandler);
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "API route not found." });
  });

  return app;
}
