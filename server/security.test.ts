import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import type { GoogleGenAI } from "@google/genai";
import type { HandleUploadBody } from "@vercel/blob/client";
import { createApiApp } from "../server/app.ts";
import type { BlobStorageClient } from "../server/app.ts";
import { createApp } from "../server.ts";
import {
  FailClosedRateLimiter,
  FixedWindowRateLimiter,
  UpstashRedisRateLimiter,
  assertSafePublicUrl,
  createDefaultRateLimiter,
  createSafeLookup,
  detectTrustedMimeType,
  isPrivateOrBlockedIp,
  sanitizeInternalLog,
} from "./security.ts";
import type { UpstashCompatibleRedis } from "./security.ts";

const TINY_VALID_PNG_BYTES = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);
const TINY_VALID_PNG_BASE64 = TINY_VALID_PNG_BYTES.toString("base64");
const TINY_VALID_PDF_BYTES = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "utf8");

function createMockAi(): GoogleGenAI {
  return {
    models: {
      generateContent: async (params: { contents?: unknown }) => {
        const text = JSON.stringify(params.contents ?? "");
        if (text.includes("TRIGGER_SECRET_LEAK_ERROR")) {
          throw new Error(
            "Upstream rejected AIzaSyFakeKeyThatMustNotLeak123456 at /app/node_modules/secret.ts:99"
          );
        }
        if (text.includes("Natural-language") || text.includes("query")) {
          return {
            text: JSON.stringify({
              matches: [
                {
                  entityType: "item",
                  id: "itm_1",
                  reason: "Matched test query",
                },
              ],
            }),
          };
        }
        if (text.includes("Project:")) {
          return { text: "Grounded project summary." };
        }
        return {
          text: JSON.stringify({
            summary: "Test summary.",
            suggestedDescription: "Test description.",
            suggestedCategory: "Work",
            suggestedTags: ["test", "orbit"],
          }),
        };
      },
    },
  } as unknown as GoogleGenAI;
}

function createSharedMockRedis(): {
  redis: UpstashCompatibleRedis;
  setFail: (fail: boolean) => void;
} {
  const counters = new Map<string, { value: number; expiresAt: number }>();
  const scripts = new Map<string, string>();
  let failMode = false;

  const evalImpl = async (
    _script: string,
    keys: string[],
    args: Array<string | number>
  ) => {
    if (failMode) {
      throw new Error("ECONNREFUSED redis.upstash.io");
    }
    const key = keys[0];
    const limit = Number(args[0]);
    const windowMs = Number(args[1]);
    const incrementBy = Number(args[2] ?? 1);
    const now = Date.now();
    const existing = counters.get(key);
    let nextValue = incrementBy;
    if (!existing || existing.expiresAt <= now) {
      counters.set(key, { value: incrementBy, expiresAt: now + windowMs });
    } else {
      existing.value += incrementBy;
      nextValue = existing.value;
    }
    return [nextValue, limit];
  };

  const redis = {
    eval: evalImpl,
    evalsha: async (sha: string, keys: string[], args: Array<string | number>) => {
      if (failMode) {
        throw new Error("ECONNREFUSED redis.upstash.io");
      }
      const script = scripts.get(sha);
      if (!script) {
        throw new Error("NOSCRIPT No matching script. Please use EVAL.");
      }
      return evalImpl(script, keys, args);
    },
    scriptLoad: async (script: string) => {
      const sha = `sha_${Buffer.from(script).toString("base64").slice(0, 16)}`;
      scripts.set(sha, script);
      return sha;
    },
    get: async (key: string) => counters.get(key)?.value ?? null,
    set: async (key: string, value: number) => {
      counters.set(key, { value, expiresAt: Date.now() + 60_000 });
      return "OK";
    },
  } as unknown as UpstashCompatibleRedis;

  return {
    redis,
    setFail: (fail: boolean) => {
      failMode = fail;
    },
  };
}

async function startTestServer(options: {
  aiClientOverride?: GoogleGenAI | null;
  blobClientOverride?: BlobStorageClient;
  rateLimiter?: import("./security.ts").RateLimiter;
  trustProxyOverride?: number | false;
} = {}): Promise<{
  baseUrl: string;
  server: http.Server;
}> {
  const { httpServer } = await createApp({
    enableFrontend: false,
    rateLimiter: options.rateLimiter ?? new FixedWindowRateLimiter(),
    aiClientOverride:
      options.aiClientOverride !== undefined
        ? options.aiClientOverride
        : null,
    blobClientOverride: options.blobClientOverride,
    trustProxyOverride: options.trustProxyOverride,
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = httpServer.address();
  assert(addr && typeof addr === "object");
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    server: httpServer,
  };
}

describe("SSRF & DNS Rebinding Controls", () => {
  it("blocks private, loopback, metadata, CGNAT, and IPv4-mapped IPv6 addresses", () => {
    const blocked = [
      "127.0.0.1",
      "127.255.255.1",
      "10.0.0.1",
      "172.16.5.4",
      "172.31.255.255",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "::",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "fe80::1",
      "fc00::1",
      "fd12:3456::1",
      "64:ff9b::1",
    ];
    for (const ip of blocked) {
      assert.equal(
        isPrivateOrBlockedIp(ip),
        true,
        `Expected ${ip} to be blocked`
      );
    }

    assert.equal(isPrivateOrBlockedIp("93.184.216.34"), false);
    assert.equal(isPrivateOrBlockedIp("1.1.1.1"), false);
    assert.equal(isPrivateOrBlockedIp("2606:4700:4700::1111"), false);
  });

  it("rejects non-http schemes, credentials, localhost, and internal hostnames", async () => {
    const badUrls = [
      "file:///etc/passwd",
      "ftp://example.com/file.txt",
      "javascript:alert(1)",
      "http://user:pass@example.com",
      "http://localhost:3000/api/health",
      "http://api.localhost/test",
      "http://printer.local",
      "http://metadata.internal/latest",
      "http://127.0.0.1:8080",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]:3000",
    ];
    for (const raw of badUrls) {
      await assert.rejects(() => assertSafePublicUrl(raw));
    }
  });

  it("blocks DNS rebinding at socket lookup time via createSafeLookup", async () => {
    const rebindingLookup = createSafeLookup((async () => [
      { address: "127.0.0.1", family: 4 },
    ]) as unknown as typeof import("node:dns/promises").lookup);

    await new Promise<void>((resolve) => {
      rebindingLookup("rebind.example", { all: false }, (err) => {
        assert(err instanceof Error);
        assert.equal(
          (err as NodeJS.ErrnoException).code,
          "ERR_SSRF_BLOCKED"
        );
        resolve();
      });
    });

    const publicLookup = createSafeLookup((async () => [
      { address: "93.184.216.34", family: 4 },
    ]) as unknown as typeof import("node:dns/promises").lookup);

    await new Promise<void>((resolve) => {
      publicLookup("example.com", { all: false }, (err, address, family) => {
        assert.equal(err, null);
        assert.equal(address, "93.184.216.34");
        assert.equal(family, 4);
        resolve();
      });
    });
  });
});

describe("Log Sanitization & Magic-Byte Detection", () => {
  it("redacts API keys, Blob tokens, and Bearer tokens from server logs", () => {
    const msg = sanitizeInternalLog(
      new Error(
        "Request failed with AIzaSyAbcDefGhiJklMnoPqrStuVwxyz12345 and vercel_blob_rw_secret_token_123 and Bearer secret.jwt.token"
      )
    );
    assert.equal(msg.includes("AIzaSy"), false);
    assert.equal(msg.includes("vercel_blob_rw_"), false);
    assert.equal(msg.includes("secret.jwt.token"), false);
    assert.equal(msg.includes("[REDACTED_KEY]"), true);
    assert.equal(msg.includes("[REDACTED_BLOB_TOKEN]"), true);
    assert.equal(msg.includes("Bearer [REDACTED]"), true);
  });

  it("identifies trusted binary magic bytes and rejects spoofed content", () => {
    assert.equal(detectTrustedMimeType(TINY_VALID_PNG_BYTES), "image/png");
    assert.equal(detectTrustedMimeType(TINY_VALID_PDF_BYTES), "application/pdf");
    assert.equal(
      detectTrustedMimeType(Buffer.from("<script>alert(1)</script>", "utf8")),
      null
    );
    assert.equal(detectTrustedMimeType(Buffer.from("MZ\x90\x00\x03")), null);
  });
});

describe("API HTTP Security Controls", () => {
  let baseUrl = "";
  let server: http.Server;

  const mockAi = createMockAi();
  const uploadedBlobs = new Map<string, { buffer: Buffer; contentType: string }>();
  const deletedPathnames: string[] = [];

  const mockBlobClient: BlobStorageClient = {
    isConfigured: () => true,
    issueClientUploadToken: async (_req, body: HandleUploadBody) => {
      if (body.type !== "blob.generate-client-token") {
        throw new Error("Unsupported event");
      }
      return {
        type: "blob.generate-client-token",
        clientToken: "vercel_blob_client_mock_token",
      };
    },
    getPrivateBlobBuffer: async (pathname, maxBytes) => {
      const entry = uploadedBlobs.get(pathname);
      if (!entry) return null;
      if (entry.buffer.byteLength > maxBytes) {
        throw new Error("Uploaded attachment exceeds size limit.");
      }
      return entry;
    },
    deleteBlob: async (pathname) => {
      deletedPathnames.push(pathname);
      uploadedBlobs.delete(pathname);
    },
  };

  before(async () => {
    const started = await startTestServer({
      aiClientOverride: mockAi,
      blobClientOverride: mockBlobClient,
    });
    baseUrl = started.baseUrl;
    server = started.server;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("sets security headers and rejects cross-origin / cross-site requests with 403", async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(healthRes.headers.get("cache-control"), "no-store");
    assert.equal(healthRes.headers.get("access-control-allow-origin"), null);

    const evilOriginRes = await fetch(`${baseUrl}/api/fetch-url-metadata`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.attacker.example",
      },
      body: JSON.stringify({ url: "https://example.com" }),
    });
    assert.equal(evilOriginRes.status, 403);

    const nullOriginRes = await fetch(`${baseUrl}/api/ai/semantic-search`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "null",
      },
      body: JSON.stringify({ query: "notes", items: [], projects: [] }),
    });
    assert.equal(nullOriginRes.status, 403);

    const crossSiteRes = await fetch(`${baseUrl}/api/ai/summarize-project`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "cross-site",
      },
      body: JSON.stringify({ projectName: "Test", items: [], tasks: [] }),
    });
    assert.equal(crossSiteRes.status, 403);

    const sameOriginRes = await fetch(`${baseUrl}/api/ai/status`, {
      headers: { Origin: baseUrl },
    });
    assert.equal(sameOriginRes.status, 200);
    const statusBody = await sameOriginRes.json();
    assert.equal(statusBody.available, true);
    assert.equal(statusBody.blobUploadAvailable, true);
    assert.equal(statusBody.maxDirectUploadBytes, 10 * 1024 * 1024);
    assert.equal(statusBody.maxInlineBytes, 2 * 1024 * 1024);
  });

  it("enforces Content-Type: application/json and rejects malformed JSON, invalid schemas, & spoofed MIME bytes", async () => {
    const wrongType = await fetch(`${baseUrl}/api/fetch-url-metadata`, {
      method: "POST",
      headers: { "Content-Type": "text/plain", Origin: baseUrl },
      body: '{"url":"https://example.com"}',
    });
    assert.equal(wrongType.status, 415);

    const badJson = await fetch(`${baseUrl}/api/fetch-url-metadata`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: "{not valid json",
    });
    assert.equal(badJson.status, 400);
    const badJsonBody = await badJson.json();
    assert.equal(typeof badJsonBody.error, "string");

    const arrayBody = await fetch(`${baseUrl}/api/ai/analyze-item`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify(["invalid"]),
    });
    assert.equal(arrayBody.status, 400);

    const badAttachmentMime = await fetch(`${baseUrl}/api/ai/analyze-item`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        title: "SVG test",
        type: "image",
        inlineAttachment: {
          mimeType: "image/svg+xml",
          dataBase64: "PHN2Zz48L3N2Zz4=",
        },
      }),
    });
    assert.equal(badAttachmentMime.status, 400);

    // Spoofed HTML bytes pretending to be image/png must be rejected
    const spoofedPngBytes = await fetch(`${baseUrl}/api/ai/analyze-item`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        title: "Spoofed image",
        type: "image",
        inlineAttachment: {
          mimeType: "image/png",
          dataBase64: Buffer.from("<html><script>alert(1)</script></html>").toString("base64"),
        },
      }),
    });
    assert.equal(spoofedPngBytes.status, 400);

    // Path traversal on attachmentRef must be rejected
    const traversalRef = await fetch(`${baseUrl}/api/ai/analyze-item`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        title: "Traversal",
        type: "pdf",
        attachmentRef: { pathname: "orbit-ai-temp/../../etc/passwd.pdf" },
      }),
    });
    assert.equal(traversalRef.status, 400);

    const missingProjectName = await fetch(`${baseUrl}/api/ai/summarize-project`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ items: [], tasks: [] }),
    });
    assert.equal(missingProjectName.status, 400);
  });

  it("enforces strict per-route payload size limits (413) well under Vercel 4.5 MB ceiling", async () => {
    const oversizedUrlPayload = JSON.stringify({
      url: "https://example.com/" + "a".repeat(20_000),
    });
    const res16k = await fetch(`${baseUrl}/api/fetch-url-metadata`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: oversizedUrlPayload,
    });
    assert.equal(res16k.status, 413);

    const oversizedProject = JSON.stringify({
      projectName: "Big",
      projectDescription: "x".repeat(150_000),
      items: [],
      tasks: [],
    });
    const res128k = await fetch(`${baseUrl}/api/ai/summarize-project`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: oversizedProject,
    });
    assert.equal(res128k.status, 413);

    const oversizedSearch = JSON.stringify({
      query: "test",
      items: [{ id: "1", title: "x".repeat(280_000) }],
      projects: [],
    });
    const res256k = await fetch(`${baseUrl}/api/ai/semantic-search`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: oversizedSearch,
    });
    assert.equal(res256k.status, 413);

    const oversizedAnalyze = JSON.stringify({
      title: "Huge",
      type: "note",
      textContent: "a".repeat(3_500_000),
    });
    const res3m = await fetch(`${baseUrl}/api/ai/analyze-item`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: oversizedAnalyze,
    });
    assert.equal(res3m.status, 413);
  });

  it("supports private signed attachment upload tokens, magic-byte validation on fetched blobs, and cleanup", async () => {
    // 1. Upload token generation rejects disallowed extensions & >10MB sizes
    const badUploadExt = await fetch(`${baseUrl}/api/attachments/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        type: "blob.generate-client-token",
        payload: {
          pathname: "orbit-ai-temp/payload.html",
          multipart: false,
          clientPayload: null,
        },
      }),
    });
    assert.equal(badUploadExt.status, 400);

    const oversizedUpload = await fetch(`${baseUrl}/api/attachments/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        type: "blob.generate-client-token",
        payload: {
          pathname: "orbit-ai-temp/large.pdf",
          multipart: true,
          clientPayload: JSON.stringify({
            mimeType: "application/pdf",
            fileSize: 15 * 1024 * 1024,
          }),
        },
      }),
    });
    assert.equal(oversizedUpload.status, 400);

    // 2. Valid token generation succeeds
    const validTokenRes = await fetch(`${baseUrl}/api/attachments/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        type: "blob.generate-client-token",
        payload: {
          pathname: "orbit-ai-temp/sample.pdf",
          multipart: false,
          clientPayload: JSON.stringify({
            mimeType: "application/pdf",
            fileSize: TINY_VALID_PDF_BYTES.byteLength,
          }),
        },
      }),
    });
    assert.equal(validTokenRes.status, 200);
    const tokenJson = await validTokenRes.json();
    assert.equal(tokenJson.type, "blob.generate-client-token");

    // 3. Valid private blob analysis succeeds and deletes temporary blob afterward
    const validPath = "orbit-ai-temp/sample-abc.pdf";
    uploadedBlobs.set(validPath, {
      buffer: TINY_VALID_PDF_BYTES,
      contentType: "application/pdf",
    });

    const analyzeRefRes = await fetch(`${baseUrl}/api/ai/analyze-item`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        title: "Sample PDF",
        type: "pdf",
        attachmentRef: { pathname: validPath },
      }),
    });
    assert.equal(analyzeRefRes.status, 200);
    const analyzeRefJson = await analyzeRefRes.json();
    assert.equal(analyzeRefJson.summary, "Test summary.");
    assert.equal(deletedPathnames.includes(validPath), true);

    // 4. Spoofed bytes stored inside private blob are rejected with 400 AND cleaned up
    const spoofedPath = "orbit-ai-temp/spoofed-abc.png";
    uploadedBlobs.set(spoofedPath, {
      buffer: Buffer.from("#!/bin/sh\necho pwned", "utf8"),
      contentType: "image/png",
    });
    const spoofedBlobRes = await fetch(`${baseUrl}/api/ai/analyze-item`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        title: "Spoofed",
        type: "image",
        attachmentRef: { pathname: spoofedPath },
      }),
    });
    assert.equal(spoofedBlobRes.status, 400);
    assert.equal(deletedPathnames.includes(spoofedPath), true);
  });

  it("never exposes upstream API keys, paths, or stack traces on AI errors", async () => {
    const res = await fetch(`${baseUrl}/api/ai/analyze-item`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        title: "TRIGGER_SECRET_LEAK_ERROR",
        type: "note",
        textContent: "hello",
      }),
    });
    assert.equal(res.status, 502);
    const bodyText = await res.text();
    assert.equal(bodyText.includes("AIza"), false);
    assert.equal(bodyText.includes("node_modules"), false);
    assert.equal(bodyText.includes("secret.ts"), false);
  });

  it("preserves legitimate functionality across all AI endpoints and enforces rate limits (429)", async () => {
    const okAnalyze = await fetch(`${baseUrl}/api/ai/analyze-item`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        title: "Design Notes",
        type: "image",
        inlineAttachment: {
          mimeType: "image/png",
          dataBase64: TINY_VALID_PNG_BASE64,
        },
      }),
    });
    assert.equal(okAnalyze.status, 200);
    const analyzeJson = await okAnalyze.json();
    assert.equal(analyzeJson.summary, "Test summary.");

    const okProject = await fetch(`${baseUrl}/api/ai/summarize-project`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        projectName: "ORBIT",
        projectDescription: "Command centre",
        items: [{ title: "Spec", type: "note", description: "Main spec" }],
        tasks: [{ title: "Harden API", status: "in_progress", priority: "high" }],
      }),
    });
    assert.equal(okProject.status, 200);
    const projectJson = await okProject.json();
    assert.equal(projectJson.summary, "Grounded project summary.");

    const okSearch = await fetch(`${baseUrl}/api/ai/semantic-search`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        query: "architecture",
        items: [{ id: "itm_1", title: "Design Notes" }],
        projects: [],
      }),
    });
    assert.equal(okSearch.status, 200);
    const searchJson = await okSearch.json();
    assert.equal(searchJson.matches.length, 1);

    let got429 = false;
    let retryAfter: string | null = null;
    for (let i = 0; i < 12; i += 1) {
      const r = await fetch(`${baseUrl}/api/ai/summarize-project`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl },
        body: JSON.stringify({
          projectName: "ORBIT",
          items: [],
          tasks: [],
        }),
      });
      if (r.status === 429) {
        got429 = true;
        retryAfter = r.headers.get("retry-after");
        break;
      }
    }
    assert.equal(got429, true, "Expected 429 Too Many Requests when limit exceeded");
    assert(retryAfter !== null && Number(retryAfter) >= 1);
  });
});

describe("Serverless Shared Rate Limiting & Fail-Closed Guarantees", () => {
  it("enforces shared rate limits across independent serverless app instances via Redis", async () => {
    const { redis, setFail } = createSharedMockRedis();
    const ai = createMockAi();

    const instanceA = createApiApp({
      rateLimiter: new UpstashRedisRateLimiter(redis),
      aiClientOverride: ai,
    });
    const instanceB = createApiApp({
      rateLimiter: new UpstashRedisRateLimiter(redis),
      aiClientOverride: ai,
    });

    const serverA = http.createServer(instanceA);
    const serverB = http.createServer(instanceB);

    await Promise.all([
      new Promise<void>((r) => serverA.listen(0, "127.0.0.1", r)),
      new Promise<void>((r) => serverB.listen(0, "127.0.0.1", r)),
    ]);

    try {
      const addrA = serverA.address();
      const addrB = serverB.address();
      assert(addrA && typeof addrA === "object");
      assert(addrB && typeof addrB === "object");
      const urlA = `http://127.0.0.1:${addrA.port}`;
      const urlB = `http://127.0.0.1:${addrB.port}`;

      // Split 10 allowed requests across Instance A (5) and Instance B (5)
      for (let i = 0; i < 5; i += 1) {
        const resA = await fetch(`${urlA}/api/ai/summarize-project`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: urlA },
          body: JSON.stringify({ projectName: "Shared", items: [], tasks: [] }),
        });
        assert.equal(resA.status, 200);

        const resB = await fetch(`${urlB}/api/ai/summarize-project`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: urlB },
          body: JSON.stringify({ projectName: "Shared", items: [], tasks: [] }),
        });
        assert.equal(resB.status, 200);
      }

      // 11th request hitting Instance B must be rejected with 429 because shared Redis counter reached 10
      const overflowRes = await fetch(`${urlB}/api/ai/summarize-project`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: urlB },
        body: JSON.stringify({ projectName: "Shared", items: [], tasks: [] }),
      });
      assert.equal(overflowRes.status, 429);

      // Simulate Redis outage -> must fail closed with 503 (never silently allow unlimited requests)
      setFail(true);
      const degradedRes = await fetch(`${urlA}/api/ai/status`, {
        headers: { Origin: urlA },
      });
      assert.equal(degradedRes.status, 503);
    } finally {
      await Promise.all([
        new Promise<void>((r) => serverA.close(() => r())),
        new Promise<void>((r) => serverB.close(() => r())),
      ]);
    }
  });

  it("fails closed with 503 when running on Vercel without Upstash credentials", async () => {
    const prevVercel = process.env.VERCEL;
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;

    try {
      process.env.VERCEL = "1";
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;

      const limiter = createDefaultRateLimiter();
      assert(limiter instanceof FailClosedRateLimiter);

      const app = createApiApp({ rateLimiter: limiter });
      const srv = http.createServer(app);
      await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
      try {
        const addr = srv.address();
        assert(addr && typeof addr === "object");
        const res = await fetch(`http://127.0.0.1:${addr.port}/api/health`);
        assert.equal(res.status, 503);
      } finally {
        await new Promise<void>((r) => srv.close(() => r()));
      }
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
      else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
      else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    }
  });

  it("fails closed in Vercel/prod and falls back to bounded local limiter in dev when UPSTASH_REDIS_REST_URL is malformed", async () => {
    const prevVercel = process.env.VERCEL;
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    try {
      process.env.UPSTASH_REDIS_REST_URL = "AQ.FakeInvalidTokenInsteadOfUrl123456";
      process.env.UPSTASH_REDIS_REST_TOKEN = "secret_token";

      process.env.VERCEL = "1";
      const prodLimiter = createDefaultRateLimiter();
      assert(prodLimiter instanceof FailClosedRateLimiter);

      const app = createApiApp({ rateLimiter: prodLimiter });
      const srv = http.createServer(app);
      await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
      try {
        const addr = srv.address();
        assert(addr && typeof addr === "object");
        const res = await fetch(`http://127.0.0.1:${addr.port}/api/health`);
        assert.equal(res.status, 503);
      } finally {
        await new Promise<void>((r) => srv.close(() => r()));
      }

      delete process.env.VERCEL;
      const devLimiter = createDefaultRateLimiter();
      assert(devLimiter instanceof FixedWindowRateLimiter);
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
      else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
      else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    }
  });

  it("ignores spoofed X-Forwarded-Host headers when trust proxy is disabled", async () => {
    const { baseUrl, server } = await startTestServer({
      trustProxyOverride: false,
    });
    try {
      const spoofedRes = await fetch(`${baseUrl}/api/ai/status`, {
        headers: {
          "X-Forwarded-Host": "evil.spoofed.example",
          "X-Forwarded-Proto": "https",
          Origin: "https://evil.spoofed.example",
        },
      });
      assert.equal(spoofedRes.status, 403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("verifies Vercel /api/index.ts exports a stateless Express handler without listening", async () => {
    const mod = await import("../api/index.ts");
    const app = mod.default;
    assert.equal(typeof app, "function");

    const srv = http.createServer(app);
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    try {
      const addr = srv.address();
      assert(addr && typeof addr === "object");
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/health`);
      assert.ok(res.status === 200 || res.status === 503);
      const body = await res.json();
      assert.equal(typeof body, "object");
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });
});
