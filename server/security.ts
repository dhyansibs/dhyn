import dns from "node:dns";
import dnsPromises from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import express from "express";
import type { NextFunction, Request, RequestHandler, Response } from "express";

export const MAX_INLINE_ATTACHMENT_BYTES = 2 * 1024 * 1024; // 2 MB raw -> <= ~2.67 MB base64 (< 3 MB JSON)
export const MAX_INLINE_ATTACHMENT_BASE64_CHARS = 2_800_000;
export const MAX_DIRECT_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB direct private blob upload
export const TEMP_AI_BLOB_PREFIX = "orbit-ai-temp/";

export interface RateLimitRule {
  name: string;
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitVerdict {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(
    clientKey: string,
    rule: RateLimitRule,
    now?: number
  ): RateLimitVerdict | Promise<RateLimitVerdict>;
  middleware(rule: RateLimitRule): RequestHandler;
}

export class RateLimiterUnavailableError extends Error {
  constructor(message = "Rate limiting backend is unavailable.") {
    super(message);
    this.name = "RateLimiterUnavailableError";
  }
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

function isPlaceholderValue(value: string | undefined, placeholder: string): boolean {
  const trimmed = value?.trim();
  return !trimmed || trimmed === placeholder;
}

export function resolveTrustProxySetting(): number | false {
  const raw = process.env.TRUST_PROXY?.trim().toLowerCase();
  if (raw === "false" || raw === "0" || raw === "off") {
    return false;
  }
  const hopsRaw = process.env.TRUST_PROXY_HOPS?.trim();
  if (hopsRaw !== undefined && hopsRaw !== "") {
    const parsed = Number.parseInt(hopsRaw, 10);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 5) {
      return parsed === 0 ? false : parsed;
    }
  }
  if (process.env.VERCEL === "1" || process.env.K_SERVICE) {
    return 1;
  }
  return 1;
}

function normalizeCandidateIp(raw: string | undefined): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate) return null;

  if (candidate.startsWith("[") && candidate.includes("]")) {
    const closing = candidate.indexOf("]");
    candidate = candidate.slice(1, closing);
  } else if (net.isIPv4(candidate.replace(/:\d+$/, ""))) {
    candidate = candidate.replace(/:\d+$/, "");
  }

  if (candidate.toLowerCase().startsWith("::ffff:")) {
    const mapped = candidate.slice(7);
    if (net.isIPv4(mapped)) {
      candidate = mapped;
    }
  }

  return net.isIP(candidate) ? candidate : null;
}

export function extractClientIp(req: Request): string {
  const trustProxy = req.app?.get?.("trust proxy");
  if (trustProxy && process.env.VERCEL === "1") {
    const vercelForwarded = req.get("x-vercel-forwarded-for");
    if (vercelForwarded) {
      const hops = vercelForwarded.split(",").map((part) => part.trim()).filter(Boolean);
      const rightmost = normalizeCandidateIp(hops[hops.length - 1]);
      if (rightmost) return rightmost;
    }
    const realIp = normalizeCandidateIp(req.get("x-real-ip"));
    if (realIp) return realIp;
  }

  if (trustProxy) {
    const expressIp = normalizeCandidateIp(req.ip);
    if (expressIp) return expressIp;
  }

  const socketIp = normalizeCandidateIp(req.socket?.remoteAddress);
  return socketIp || "unknown";
}

function sendRateLimitHeaders(res: Response, verdict: RateLimitVerdict): void {
  res.setHeader("RateLimit-Limit", String(verdict.limit));
  res.setHeader("RateLimit-Remaining", String(verdict.remaining));
  res.setHeader("RateLimit-Reset", String(Math.ceil(verdict.resetAt / 1000)));
}

export class FixedWindowRateLimiter implements RateLimiter {
  private readonly buckets: Map<string, RateLimitBucket>;
  private readonly maxKeys: number;

  constructor(maxKeys = 10_000) {
    this.buckets = new Map();
    this.maxKeys = maxKeys;
  }

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets.entries()) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key);
      }
    }
    while (this.buckets.size >= this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  check(
    clientKey: string,
    rule: RateLimitRule,
    now = Date.now()
  ): RateLimitVerdict {
    const compositeKey = `${rule.name}:${clientKey}`;
    const existing = this.buckets.get(compositeKey);

    if (!existing || existing.resetAt <= now) {
      if (this.buckets.size >= this.maxKeys) {
        this.prune(now);
      }
      const resetAt = now + rule.windowMs;
      this.buckets.set(compositeKey, { count: 1, resetAt });
      return {
        allowed: true,
        limit: rule.maxRequests,
        remaining: Math.max(0, rule.maxRequests - 1),
        resetAt,
        retryAfterSeconds: Math.ceil(rule.windowMs / 1000),
      };
    }

    existing.count += 1;
    const allowed = existing.count <= rule.maxRequests;
    const remaining = Math.max(0, rule.maxRequests - existing.count);
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.resetAt - now) / 1000)
    );

    return {
      allowed,
      limit: rule.maxRequests,
      remaining,
      resetAt: existing.resetAt,
      retryAfterSeconds,
    };
  }

  middleware(rule: RateLimitRule): RequestHandler {
    return (req: Request, res: Response, next: NextFunction): void => {
      const clientIp = extractClientIp(req);
      const verdict = this.check(clientIp, rule);
      sendRateLimitHeaders(res, verdict);

      if (!verdict.allowed) {
        res.setHeader("Retry-After", String(verdict.retryAfterSeconds));
        res.status(429).json({
          error: "Too many requests. Please wait before trying again.",
        });
        return;
      }

      next();
    };
  }
}

export type UpstashCompatibleRedis = ConstructorParameters<typeof Ratelimit>[0]["redis"];

export class UpstashRedisRateLimiter implements RateLimiter {
  private readonly redis: UpstashCompatibleRedis;
  private readonly limiters: Map<string, Ratelimit>;
  private readonly namespace: string;

  constructor(redis: UpstashCompatibleRedis, namespace = "orbit:rl") {
    this.redis = redis;
    this.limiters = new Map();
    this.namespace = namespace;
  }

  private getLimiter(rule: RateLimitRule): Ratelimit {
    const cacheKey = `${rule.name}:${rule.maxRequests}:${rule.windowMs}`;
    let instance = this.limiters.get(cacheKey);
    if (!instance) {
      const seconds = Math.max(1, Math.ceil(rule.windowMs / 1000));
      instance = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.fixedWindow(rule.maxRequests, `${seconds} s`),
        prefix: `${this.namespace}:${rule.name}`,
        analytics: false,
      });
      this.limiters.set(cacheKey, instance);
    }
    return instance;
  }

  async check(
    clientKey: string,
    rule: RateLimitRule,
    now = Date.now()
  ): Promise<RateLimitVerdict> {
    try {
      const limiter = this.getLimiter(rule);
      const result = await limiter.limit(clientKey);
      const resetAt = Number.isFinite(result.reset)
        ? result.reset
        : now + rule.windowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((resetAt - Date.now()) / 1000)
      );
      return {
        allowed: result.success,
        limit: result.limit,
        remaining: Math.max(0, result.remaining),
        resetAt,
        retryAfterSeconds,
      };
    } catch (err) {
      throw new RateLimiterUnavailableError(sanitizeInternalLog(err));
    }
  }

  middleware(rule: RateLimitRule): RequestHandler {
    return (req: Request, res: Response, next: NextFunction): void => {
      const clientIp = extractClientIp(req);
      this.check(clientIp, rule)
        .then((verdict) => {
          sendRateLimitHeaders(res, verdict);
          if (!verdict.allowed) {
            res.setHeader("Retry-After", String(verdict.retryAfterSeconds));
            res.status(429).json({
              error: "Too many requests. Please wait before trying again.",
            });
            return;
          }
          next();
        })
        .catch((err) => {
          console.error(
            `[ORBIT rate-limit unavailable:${rule.name}]`,
            sanitizeInternalLog(err)
          );
          res.setHeader("Retry-After", "30");
          res.status(503).json({
            error:
              "Rate limiting service is temporarily unavailable. Please try again shortly.",
          });
        });
    };
  }
}

export class FailClosedRateLimiter implements RateLimiter {
  private readonly reason: string;

  constructor(
    reason = "Shared rate limiting storage is not configured on this server."
  ) {
    this.reason = reason;
  }

  check(): never {
    throw new RateLimiterUnavailableError(this.reason);
  }

  middleware(): RequestHandler {
    return (_req: Request, res: Response): void => {
      res.setHeader("Retry-After", "60");
      res.status(503).json({
        error: this.reason,
      });
    };
  }
}

function isValidUpstashHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function createDefaultRateLimiter(): RateLimiter {
  const isVercel = process.env.VERCEL === "1";
  const isProd = process.env.NODE_ENV === "production";
  const allowLocalMemoryOverride =
    !isVercel && process.env.ALLOW_IN_MEMORY_RATE_LIMITER === "true";

  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  const hasUpstash =
    !isPlaceholderValue(url, "https://your-redis-url.upstash.io") &&
    !isPlaceholderValue(token, "MY_UPSTASH_REDIS_REST_TOKEN");

  if (hasUpstash && url && token) {
    if (isValidUpstashHttpsUrl(url)) {
      try {
        const redis = new Redis({ url, token });
        return new UpstashRedisRateLimiter(redis);
      } catch (err) {
        console.error(
          "[ORBIT rate-limit] Failed to initialize Upstash Redis client:",
          sanitizeInternalLog(err)
        );
      }
    } else {
      console.error(
        "[ORBIT rate-limit] UPSTASH_REDIS_REST_URL must be a valid https:// URL."
      );
    }

    if ((isVercel || isProd) && !allowLocalMemoryOverride) {
      return new FailClosedRateLimiter(
        "Shared rate limiting configuration is invalid on this server."
      );
    }

    if (process.env.NODE_ENV !== "test") {
      console.warn(
        "[ORBIT rate-limit] Falling back to process-local FixedWindowRateLimiter for single-instance development."
      );
    }
    return new FixedWindowRateLimiter();
  }

  if ((isVercel || isProd) && !allowLocalMemoryOverride) {
    console.error(
      "[ORBIT rate-limit] UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN missing in production/Vercel; failing closed with 503."
    );
    return new FailClosedRateLimiter();
  }

  if (process.env.NODE_ENV !== "test") {
    console.warn(
      "[ORBIT rate-limit] Upstash Redis not configured; using process-local FixedWindowRateLimiter for single-instance development."
    );
  }
  return new FixedWindowRateLimiter();
}

export function applyApiSecurityHeaders(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Origin");
  next();
}

function isSafeHostHeader(host: string): boolean {
  return /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host) || /^\[[0-9a-f:]+\](:\d{1,5})?$/i.test(host);
}

function addVercelHostOrigin(allowed: Set<string>, rawHost: string | undefined): void {
  const trimmed = rawHost?.trim();
  if (!trimmed) return;
  try {
    const candidate = trimmed.startsWith("http://") || trimmed.startsWith("https://")
      ? trimmed
      : `https://${trimmed}`;
    allowed.add(new URL(candidate).origin.toLowerCase());
  } catch {
    // Ignore malformed host env var
  }
}

export function getExpectedOriginCandidates(req: Request): Set<string> {
  const allowed = new Set<string>();
  const trustProxy = Boolean(req.app?.get?.("trust proxy"));

  const directHost = req.get("host")?.trim();
  if (directHost && isSafeHostHeader(directHost)) {
    const proto = req.protocol === "https" ? "https" : "http";
    allowed.add(`${proto}://${directHost}`.toLowerCase());
    allowed.add(`https://${directHost}`.toLowerCase());
    allowed.add(`http://${directHost}`.toLowerCase());
  }

  if (trustProxy) {
    const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
    const forwardedProtoRaw = req.get("x-forwarded-proto")?.split(",")[0]?.trim()?.toLowerCase();
    const forwardedProto =
      forwardedProtoRaw === "https" || forwardedProtoRaw === "http"
        ? forwardedProtoRaw
        : "https";

    if (forwardedHost && isSafeHostHeader(forwardedHost)) {
      allowed.add(`${forwardedProto}://${forwardedHost}`.toLowerCase());
      allowed.add(`https://${forwardedHost}`.toLowerCase());
      allowed.add(`http://${forwardedHost}`.toLowerCase());
    }
  }

  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== "MY_APP_URL") {
    addVercelHostOrigin(allowed, appUrl);
  }

  addVercelHostOrigin(allowed, process.env.VERCEL_URL);
  addVercelHostOrigin(allowed, process.env.VERCEL_BRANCH_URL);
  addVercelHostOrigin(allowed, process.env.VERCEL_PROJECT_PRODUCTION_URL);

  return allowed;
}

export function validateSameOrigin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const secFetchSite = req.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite === "cross-site") {
    res.status(403).json({
      error: "Cross-site API requests are not permitted.",
    });
    return;
  }

  const originHeader = req.get("origin")?.trim();
  const allowedOrigins = getExpectedOriginCandidates(req);

  if (originHeader) {
    if (originHeader === "null") {
      res.status(403).json({
        error: "Requests from opaque origins are not permitted.",
      });
      return;
    }
    try {
      const parsedOrigin = new URL(originHeader).origin.toLowerCase();
      if (!allowedOrigins.has(parsedOrigin)) {
        res.status(403).json({
          error: "Cross-origin API requests are not permitted.",
        });
        return;
      }
    } catch {
      res.status(403).json({
        error: "Invalid request origin.",
      });
      return;
    }
  } else {
    const refererHeader = req.get("referer")?.trim();
    if (refererHeader) {
      try {
        const parsedRefererOrigin = new URL(refererHeader).origin.toLowerCase();
        if (!allowedOrigins.has(parsedRefererOrigin)) {
          res.status(403).json({
            error: "Cross-origin API requests are not permitted.",
          });
          return;
        }
      } catch {
        res.status(403).json({
          error: "Invalid request referer.",
        });
        return;
      }
    }
  }

  next();
}

export function requireJsonContentType(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.is("application/json")) {
    res.status(415).json({
      error: "Content-Type must be application/json.",
    });
    return;
  }
  next();
}

function parseLimitBytes(limit: string | number): number {
  if (typeof limit === "number") return limit;
  const match = limit.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(b|kb|mb)?$/);
  if (!match) return 100 * 1024;
  const val = Number.parseFloat(match[1]);
  const unit = match[2] || "b";
  if (unit === "mb") return Math.floor(val * 1024 * 1024);
  if (unit === "kb") return Math.floor(val * 1024);
  return Math.floor(val);
}

/**
 * Wraps express.json({ limit, strict: true }) while safely handling pre-parsed
 * bodies from serverless dev proxies (where req.readable may already be false).
 */
export function jsonBodyWithLimit(limit: string): RequestHandler {
  const parser = express.json({ limit, strict: true });
  const maxBytes = parseLimitBytes(limit);

  return (req: Request, res: Response, next: NextFunction): void => {
    const typedReq = req as Request & { _body?: boolean };
    if (typedReq._body || (req.readable === false && req.body !== undefined)) {
      if (req.body === null || typeof req.body !== "object") {
        res.status(400).json({ error: "Malformed JSON request body." });
        return;
      }
      try {
        const serializedBytes = Buffer.byteLength(JSON.stringify(req.body), "utf8");
        if (serializedBytes > maxBytes) {
          res.status(413).json({ error: "Request payload exceeds size limit." });
          return;
        }
      } catch {
        res.status(400).json({ error: "Malformed JSON request body." });
        return;
      }
      next();
      return;
    }

    parser(req, res, next);
  };
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const ALLOWED_ITEM_TYPES = new Set([
  "note",
  "url",
  "image",
  "pdf",
  "document",
  "file",
]);

export const ALLOWED_ATTACHMENT_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".pdf",
]);

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const SAFE_TEMP_PATHNAME_PATTERN = /^orbit-ai-temp\/[A-Za-z0-9._-]{1,160}$/;

/**
 * Inspects leading magic bytes of binary attachment content so client-supplied
 * MIME headers/extensions cannot spoof unsupported or executable file types.
 */
export function detectTrustedMimeType(buffer: Uint8Array): string | null {
  if (buffer.byteLength < 5) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.byteLength >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // GIF: GIF87a or GIF89a
  if (
    buffer.byteLength >= 6 &&
    buffer[0] === 0x47 && // G
    buffer[1] === 0x49 && // I
    buffer[2] === 0x46 && // F
    buffer[3] === 0x38 && // 8
    (buffer[4] === 0x37 || buffer[4] === 0x39) && // 7 or 9
    buffer[5] === 0x61 // a
  ) {
    return "image/gif";
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.byteLength >= 12 &&
    buffer[0] === 0x52 && // R
    buffer[1] === 0x49 && // I
    buffer[2] === 0x46 && // F
    buffer[3] === 0x46 && // F
    buffer[8] === 0x57 && // W
    buffer[9] === 0x45 && // E
    buffer[10] === 0x42 && // B
    buffer[11] === 0x50 // P
  ) {
    return "image/webp";
  }

  // PDF: %PDF-
  if (
    buffer[0] === 0x25 && // %
    buffer[1] === 0x50 && // P
    buffer[2] === 0x44 && // D
    buffer[3] === 0x46 && // F
    buffer[4] === 0x2d // -
  ) {
    return "application/pdf";
  }

  return null;
}

export function validateAttachmentPathname(pathname: string): boolean {
  if (!SAFE_TEMP_PATHNAME_PATTERN.test(pathname)) return false;
  if (pathname.includes("..") || pathname.includes("//")) return false;
  const dotIdx = pathname.lastIndexOf(".");
  if (dotIdx < 0) return false;
  const ext = pathname.slice(dotIdx).toLowerCase();
  return ALLOWED_ATTACHMENT_EXTENSIONS.has(ext);
}

export interface ValidatedAttachmentTokenRequest {
  pathname: string;
  multipart: boolean;
  claimedMimeType?: string;
  claimedFileSize?: number;
}

export function validateAttachmentUploadRequestBody(
  body: unknown
):
  | { ok: true; data: ValidatedAttachmentTokenRequest }
  | { ok: false; error: string } {
  if (!isPlainObject(body)) {
    return { ok: false, error: "Request body must be a JSON object." };
  }
  if (body.type !== "blob.generate-client-token") {
    return { ok: false, error: "Unsupported upload event type." };
  }
  if (!isPlainObject(body.payload)) {
    return { ok: false, error: "Invalid upload payload." };
  }

  const { pathname, multipart, clientPayload } = body.payload;
  if (typeof pathname !== "string" || !validateAttachmentPathname(pathname)) {
    return {
      ok: false,
      error: "Invalid attachment upload pathname or unsupported file extension.",
    };
  }
  if (typeof multipart !== "boolean") {
    return { ok: false, error: "Invalid multipart flag." };
  }

  let claimedMimeType: string | undefined;
  let claimedFileSize: number | undefined;
  if (clientPayload !== undefined && clientPayload !== null) {
    if (typeof clientPayload !== "string" || clientPayload.length > 512) {
      return { ok: false, error: "Invalid client upload metadata." };
    }
    try {
      const parsed = JSON.parse(clientPayload) as unknown;
      if (!isPlainObject(parsed)) {
        return { ok: false, error: "Invalid client upload metadata." };
      }
      if (parsed.mimeType !== undefined) {
        if (
          typeof parsed.mimeType !== "string" ||
          !ALLOWED_ATTACHMENT_MIMES.has(parsed.mimeType)
        ) {
          return { ok: false, error: "Unsupported attachment MIME type." };
        }
        claimedMimeType = parsed.mimeType;
      }
      if (parsed.fileSize !== undefined) {
        if (
          typeof parsed.fileSize !== "number" ||
          !Number.isFinite(parsed.fileSize) ||
          parsed.fileSize <= 0 ||
          parsed.fileSize > MAX_DIRECT_ATTACHMENT_BYTES
        ) {
          return {
            ok: false,
            error: "Attachment exceeds the 10 MB upload limit.",
          };
        }
        claimedFileSize = parsed.fileSize;
      }
    } catch {
      return { ok: false, error: "Malformed client upload metadata." };
    }
  }

  return {
    ok: true,
    data: {
      pathname,
      multipart,
      claimedMimeType,
      claimedFileSize,
    },
  };
}

export interface ValidatedFetchUrlBody {
  url: string;
}

export function validateFetchUrlBody(
  body: unknown
): { ok: true; data: ValidatedFetchUrlBody } | { ok: false; error: string } {
  if (!isPlainObject(body)) {
    return { ok: false, error: "Request body must be a JSON object." };
  }
  if (typeof body.url !== "string") {
    return { ok: false, error: "A valid URL string is required." };
  }
  const url = body.url.trim();
  if (!url || url.length > 2048) {
    return {
      ok: false,
      error: "URL must be between 1 and 2048 characters.",
    };
  }
  return { ok: true, data: { url } };
}

export interface ValidatedAnalyzeItemBody {
  title: string;
  type: string;
  description: string;
  url: string;
  textContent: string;
  availableCategories: string[];
  inlineAttachment?: { mimeType: string; dataBase64: string };
  attachmentRef?: { pathname: string };
}

export function validateAnalyzeItemBody(
  body: unknown
): { ok: true; data: ValidatedAnalyzeItemBody } | { ok: false; error: string } {
  if (!isPlainObject(body)) {
    return { ok: false, error: "Request body must be a JSON object." };
  }

  if (body.title !== undefined && typeof body.title !== "string") {
    return { ok: false, error: "Invalid title field." };
  }
  if (body.type !== undefined && typeof body.type !== "string") {
    return { ok: false, error: "Invalid item type." };
  }
  if (body.description !== undefined && typeof body.description !== "string") {
    return { ok: false, error: "Invalid description field." };
  }
  if (body.url !== undefined && typeof body.url !== "string") {
    return { ok: false, error: "Invalid URL field." };
  }
  if (body.textContent !== undefined && typeof body.textContent !== "string") {
    return { ok: false, error: "Invalid textContent field." };
  }

  const title = (typeof body.title === "string" ? body.title : "").trim();
  const type = (typeof body.type === "string" ? body.type : "note").trim();
  const description = (
    typeof body.description === "string" ? body.description : ""
  ).trim();
  const url = (typeof body.url === "string" ? body.url : "").trim();
  const textContent =
    typeof body.textContent === "string" ? body.textContent : "";

  if (!ALLOWED_ITEM_TYPES.has(type)) {
    return { ok: false, error: "Unsupported item type." };
  }
  if (title.length > 300) {
    return { ok: false, error: "Title exceeds 300 character limit." };
  }
  if (description.length > 2000) {
    return { ok: false, error: "Description exceeds 2000 character limit." };
  }
  if (url.length > 2048) {
    return { ok: false, error: "URL exceeds 2048 character limit." };
  }
  if (url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return { ok: false, error: "URL must use http or https." };
      }
    } catch {
      return { ok: false, error: "URL is malformed." };
    }
  }
  if (textContent.length > 40_000) {
    return { ok: false, error: "textContent exceeds 40,000 character limit." };
  }

  let availableCategories = [
    "Documents",
    "Research",
    "Work",
    "Personal",
    "Inspiration",
    "Miscellaneous",
  ];
  if (body.availableCategories !== undefined) {
    if (!Array.isArray(body.availableCategories)) {
      return { ok: false, error: "availableCategories must be an array." };
    }
    if (body.availableCategories.length > 30) {
      return { ok: false, error: "Too many categories provided." };
    }
    const cleaned: string[] = [];
    for (const c of body.availableCategories) {
      if (typeof c !== "string" || c.trim().length === 0 || c.length > 80) {
        return { ok: false, error: "Invalid category entry." };
      }
      cleaned.push(c.trim());
    }
    if (cleaned.length > 0) availableCategories = cleaned;
  }

  if (
    body.inlineAttachment !== undefined &&
    body.attachmentRef !== undefined
  ) {
    return {
      ok: false,
      error: "Provide either attachmentRef or inlineAttachment, not both.",
    };
  }

  let inlineAttachment: { mimeType: string; dataBase64: string } | undefined;
  if (body.inlineAttachment !== undefined) {
    if (!isPlainObject(body.inlineAttachment)) {
      return { ok: false, error: "inlineAttachment must be an object." };
    }
    const { mimeType, dataBase64 } = body.inlineAttachment;
    if (
      typeof mimeType !== "string" ||
      !ALLOWED_ATTACHMENT_MIMES.has(mimeType)
    ) {
      return { ok: false, error: "Unsupported attachment MIME type." };
    }
    if (
      typeof dataBase64 !== "string" ||
      dataBase64.length === 0 ||
      dataBase64.length > MAX_INLINE_ATTACHMENT_BASE64_CHARS ||
      !BASE64_PATTERN.test(dataBase64)
    ) {
      return {
        ok: false,
        error: "Inline attachment must be valid base64 data under 2 MB.",
      };
    }
    const decoded = Buffer.from(dataBase64, "base64");
    if (decoded.byteLength === 0 || decoded.byteLength > MAX_INLINE_ATTACHMENT_BYTES) {
      return {
        ok: false,
        error: "Inline attachment must be under 2 MB.",
      };
    }
    const detectedMime = detectTrustedMimeType(decoded);
    if (!detectedMime || detectedMime !== mimeType) {
      return {
        ok: false,
        error:
          "Attachment binary signature does not match a valid supported MIME type.",
      };
    }
    inlineAttachment = { mimeType: detectedMime, dataBase64 };
  }

  let attachmentRef: { pathname: string } | undefined;
  if (body.attachmentRef !== undefined) {
    if (!isPlainObject(body.attachmentRef)) {
      return { ok: false, error: "attachmentRef must be an object." };
    }
    const { pathname } = body.attachmentRef;
    if (typeof pathname !== "string" || !validateAttachmentPathname(pathname)) {
      return {
        ok: false,
        error: "attachmentRef.pathname is invalid.",
      };
    }
    attachmentRef = { pathname };
  }

  if (
    !title &&
    !description &&
    !textContent &&
    !url &&
    !inlineAttachment &&
    !attachmentRef
  ) {
    return {
      ok: false,
      error: "Provide item title, text, URL, or attachment to analyze.",
    };
  }

  return {
    ok: true,
    data: {
      title,
      type,
      description,
      url,
      textContent,
      availableCategories,
      inlineAttachment,
      attachmentRef,
    },
  };
}

export interface ValidatedSummarizeProjectBody {
  projectName: string;
  projectDescription: string;
  items: Array<{ title: string; type: string; description: string; tags: string[] }>;
  tasks: Array<{
    title: string;
    status: string;
    priority: string;
    dueDate: string | null;
  }>;
}

export function validateSummarizeProjectBody(
  body: unknown
):
  | { ok: true; data: ValidatedSummarizeProjectBody }
  | { ok: false; error: string } {
  if (!isPlainObject(body)) {
    return { ok: false, error: "Request body must be a JSON object." };
  }

  if (typeof body.projectName !== "string" || !body.projectName.trim()) {
    return { ok: false, error: "projectName is required." };
  }
  if (body.projectName.length > 200) {
    return { ok: false, error: "projectName exceeds 200 character limit." };
  }
  if (
    body.projectDescription !== undefined &&
    typeof body.projectDescription !== "string"
  ) {
    return { ok: false, error: "Invalid projectDescription field." };
  }
  const projectDescription = (
    typeof body.projectDescription === "string" ? body.projectDescription : ""
  ).slice(0, 2000);

  if (!Array.isArray(body.items) || body.items.length > 50) {
    return { ok: false, error: "items must be an array of at most 50 entries." };
  }
  if (!Array.isArray(body.tasks) || body.tasks.length > 50) {
    return { ok: false, error: "tasks must be an array of at most 50 entries." };
  }

  const items: ValidatedSummarizeProjectBody["items"] = [];
  for (const raw of body.items) {
    if (!isPlainObject(raw) || typeof raw.title !== "string") {
      return { ok: false, error: "Each project item must include a title." };
    }
    items.push({
      title: raw.title.slice(0, 200),
      type: typeof raw.type === "string" ? raw.type.slice(0, 40) : "item",
      description:
        typeof raw.description === "string" ? raw.description.slice(0, 400) : "",
      tags: Array.isArray(raw.tags)
        ? raw.tags
            .filter((t): t is string => typeof t === "string")
            .slice(0, 10)
            .map((t) => t.slice(0, 40))
        : [],
    });
  }

  const tasks: ValidatedSummarizeProjectBody["tasks"] = [];
  for (const raw of body.tasks) {
    if (!isPlainObject(raw) || typeof raw.title !== "string") {
      return { ok: false, error: "Each project task must include a title." };
    }
    tasks.push({
      title: raw.title.slice(0, 200),
      status: typeof raw.status === "string" ? raw.status.slice(0, 30) : "todo",
      priority:
        typeof raw.priority === "string" ? raw.priority.slice(0, 30) : "normal",
      dueDate:
        typeof raw.dueDate === "string" ? raw.dueDate.slice(0, 30) : null,
    });
  }

  return {
    ok: true,
    data: {
      projectName: body.projectName.trim(),
      projectDescription,
      items,
      tasks,
    },
  };
}

export interface ValidatedSemanticSearchBody {
  query: string;
  items: Array<{
    id: string;
    title: string;
    type: string;
    description: string;
    categoryName: string;
    tags: string[];
    snippet: string;
  }>;
  projects: Array<{
    id: string;
    name: string;
    description: string;
    tags: string[];
  }>;
}

export function validateSemanticSearchBody(
  body: unknown
):
  | { ok: true; data: ValidatedSemanticSearchBody }
  | { ok: false; error: string } {
  if (!isPlainObject(body)) {
    return { ok: false, error: "Request body must be a JSON object." };
  }
  if (typeof body.query !== "string" || !body.query.trim()) {
    return { ok: false, error: "Search query is required." };
  }
  const query = body.query.trim();
  if (query.length > 400) {
    return { ok: false, error: "Search query exceeds 400 character limit." };
  }

  if (!Array.isArray(body.items) || body.items.length > 150) {
    return { ok: false, error: "items must be an array of at most 150 entries." };
  }
  if (!Array.isArray(body.projects) || body.projects.length > 50) {
    return {
      ok: false,
      error: "projects must be an array of at most 50 entries.",
    };
  }

  const items: ValidatedSemanticSearchBody["items"] = [];
  for (const raw of body.items) {
    if (
      !isPlainObject(raw) ||
      typeof raw.id !== "string" ||
      typeof raw.title !== "string"
    ) {
      return {
        ok: false,
        error: "Each searchable item must include string id and title.",
      };
    }
    items.push({
      id: raw.id.slice(0, 100),
      title: raw.title.slice(0, 250),
      type: typeof raw.type === "string" ? raw.type.slice(0, 40) : "item",
      description:
        typeof raw.description === "string" ? raw.description.slice(0, 300) : "",
      categoryName:
        typeof raw.categoryName === "string"
          ? raw.categoryName.slice(0, 80)
          : "",
      tags: Array.isArray(raw.tags)
        ? raw.tags
            .filter((t): t is string => typeof t === "string")
            .slice(0, 10)
            .map((t) => t.slice(0, 40))
        : [],
      snippet:
        typeof raw.snippet === "string" ? raw.snippet.slice(0, 250) : "",
    });
  }

  const projects: ValidatedSemanticSearchBody["projects"] = [];
  for (const raw of body.projects) {
    if (
      !isPlainObject(raw) ||
      typeof raw.id !== "string" ||
      typeof raw.name !== "string"
    ) {
      return {
        ok: false,
        error: "Each searchable project must include string id and name.",
      };
    }
    projects.push({
      id: raw.id.slice(0, 100),
      name: raw.name.slice(0, 200),
      description:
        typeof raw.description === "string" ? raw.description.slice(0, 300) : "",
      tags: Array.isArray(raw.tags)
        ? raw.tags
            .filter((t): t is string => typeof t === "string")
            .slice(0, 10)
            .map((t) => t.slice(0, 40))
        : [],
    });
  }

  return { ok: true, data: { query, items, projects } };
}

export function sanitizeInternalLog(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_KEY]")
    .replace(/\bAQ\.[0-9A-Za-z_-]{16,}/g, "[REDACTED_TOKEN]")
    .replace(/vercel_blob_(?:rw|client)_[0-9A-Za-z._-]+/g, "[REDACTED_BLOB_TOKEN]")
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, "Bearer [REDACTED]")
    .slice(0, 300);
}

export function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b, c] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // Loopback 127.0.0.0/8
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol assignments
    if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
    if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (normalized === "::1" || normalized === "::") return true;
    if (normalized.startsWith("::ffff:")) {
      return isPrivateOrBlockedIp(normalized.slice(7));
    }
    if (normalized.startsWith("64:ff9b:")) return true; // NAT64
    if (normalized.startsWith("100::")) return true; // Discard prefix
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // Unique local
    if (normalized.startsWith("fe80")) return true; // Link-local
    if (normalized.startsWith("ff")) return true; // Multicast
    return false;
  }

  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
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

  const records = await dnsPromises.lookup(hostname, { all: true });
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

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | dns.LookupAddress[],
  family?: number
) => void;

export function createSafeLookup(
  resolver: typeof dnsPromises.lookup = dnsPromises.lookup
) {
  return (
    hostname: string,
    options: dns.LookupOptions | LookupCallback,
    callback?: LookupCallback
  ): void => {
    const cb: LookupCallback =
      typeof options === "function" ? options : (callback as LookupCallback);
    const opts: dns.LookupOptions =
      typeof options === "function" ? {} : options || {};

    if (net.isIP(hostname)) {
      if (isPrivateOrBlockedIp(hostname)) {
        const err = Object.assign(
          new Error("Blocked private or loopback IP address."),
          { code: "ERR_SSRF_BLOCKED" }
        );
        cb(err, "");
        return;
      }
      const fam = net.isIPv6(hostname) ? 6 : 4;
      if (opts.all) {
        cb(null, [{ address: hostname, family: fam }]);
      } else {
        cb(null, hostname, fam);
      }
      return;
    }

    resolver(hostname, { ...opts, all: true })
      .then((records) => {
        if (!Array.isArray(records) || records.length === 0) {
          cb(new Error("Could not resolve host."), "");
          return;
        }
        for (const rec of records) {
          if (isPrivateOrBlockedIp(rec.address)) {
            const err = Object.assign(
              new Error("Resolved address is in a restricted network range."),
              { code: "ERR_SSRF_BLOCKED" }
            );
            cb(err, "");
            return;
          }
        }
        if (opts.all) {
          cb(null, records);
        } else {
          cb(null, records[0].address, records[0].family);
        }
      })
      .catch((err) => {
        cb(err as NodeJS.ErrnoException, "");
      });
  };
}

export async function safeRequestText(
  targetUrl: URL,
  maxBytes = 256 * 1024,
  timeoutMs = 5000
): Promise<{
  statusCode: number;
  location?: string;
  contentType: string;
  body: string;
}> {
  const client = targetUrl.protocol === "https:" ? https : http;
  const safeLookup = createSafeLookup();

  return new Promise((resolve, reject) => {
    const req = client.request(
      targetUrl,
      {
        method: "GET",
        lookup: safeLookup as unknown as typeof dns.lookup,
        timeout: timeoutMs,
        headers: {
          "User-Agent": "ORBIT-Workspace-Fetcher/1.0",
          Accept: "text/html, text/plain;q=0.9",
        },
      },
      (res) => {
        const statusCode = res.statusCode ?? 0;
        const locationHeader = res.headers.location;
        const contentType = String(res.headers["content-type"] || "");

        if (statusCode >= 300 && statusCode < 400 && locationHeader) {
          res.resume();
          resolve({
            statusCode,
            location: Array.isArray(locationHeader)
              ? locationHeader[0]
              : locationHeader,
            contentType,
            body: "",
          });
          return;
        }

        if (
          statusCode < 200 ||
          statusCode >= 300 ||
          (!contentType.includes("text/html") &&
            !contentType.includes("text/plain"))
        ) {
          res.resume();
          resolve({ statusCode, contentType, body: "" });
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;

        res.on("data", (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total <= maxBytes) {
            chunks.push(chunk);
          } else {
            const overflow = total - maxBytes;
            const keep = chunk.byteLength - overflow;
            if (keep > 0) chunks.push(chunk.subarray(0, keep));
            res.destroy();
          }
        });

        res.on("end", () => {
          resolve({
            statusCode,
            contentType,
            body: Buffer.concat(chunks).toString("utf-8"),
          });
        });

        res.on("close", () => {
          resolve({
            statusCode,
            contentType,
            body: Buffer.concat(chunks).toString("utf-8"),
          });
        });

        res.on("error", (err) => reject(err));
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("Request timed out."));
    });

    req.on("error", (err) => reject(err));
    req.end();
  });
}

export function apiJsonErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const typedErr = err as { type?: string; status?: number; message?: string };
  if (typedErr?.type === "entity.too.large" || typedErr?.status === 413) {
    res.status(413).json({ error: "Request payload exceeds size limit." });
    return;
  }
  if (err instanceof SyntaxError && typedErr?.status === 400) {
    res.status(400).json({ error: "Malformed JSON request body." });
    return;
  }

  console.error("[ORBIT API Error]", sanitizeInternalLog(err));
  res.status(500).json({ error: "An unexpected server error occurred." });
}
