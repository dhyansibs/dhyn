import { upload } from '@vercel/blob/client';
import type { AiAnalysisSuggestion } from '../types/orbit';

export interface UrlMetadataResult {
  reachable: boolean;
  title?: string;
  description?: string;
  excerpt?: string;
  reason?: string;
}

export interface SemanticSearchMatch {
  entityType: 'item' | 'project';
  id: string;
  reason: string;
}

export interface AiCapabilities {
  available: boolean;
  blobUploadAvailable: boolean;
  maxDirectUploadBytes: number;
  maxInlineBytes: number;
}

const DEFAULT_CAPABILITIES: AiCapabilities = {
  available: false,
  blobUploadAvailable: false,
  maxDirectUploadBytes: 10 * 1024 * 1024,
  maxInlineBytes: 2 * 1024 * 1024,
};

export async function fetchAiCapabilities(): Promise<AiCapabilities> {
  try {
    const res = await fetch('/api/ai/status');
    if (!res.ok) return DEFAULT_CAPABILITIES;
    const data = await res.json();
    return {
      available: Boolean(data.available),
      blobUploadAvailable: Boolean(data.blobUploadAvailable),
      maxDirectUploadBytes:
        typeof data.maxDirectUploadBytes === 'number'
          ? data.maxDirectUploadBytes
          : DEFAULT_CAPABILITIES.maxDirectUploadBytes,
      maxInlineBytes:
        typeof data.maxInlineBytes === 'number'
          ? data.maxInlineBytes
          : DEFAULT_CAPABILITIES.maxInlineBytes,
    };
  } catch {
    return DEFAULT_CAPABILITIES;
  }
}

export async function checkAiAvailability(): Promise<boolean> {
  const caps = await fetchAiCapabilities();
  return caps.available;
}

function buildTempAttachmentPathname(
  fileName: string | undefined,
  mimeType: string
): string {
  const mimeExtMap: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'application/pdf': 'pdf',
  };
  const ext = mimeExtMap[mimeType] || 'bin';
  const rawBase = (fileName || 'attachment').replace(/\.[^.]+$/, '');
  const safeBase =
    rawBase
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'attachment';
  const nonce =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `orbit-ai-temp/${Date.now()}-${nonce}-${safeBase}.${ext}`;
}

export async function uploadPrivateAttachmentForAnalysis(
  blob: Blob,
  mimeType: string,
  fileName?: string
): Promise<{ pathname: string }> {
  const pathname = buildTempAttachmentPathname(fileName, mimeType);
  const uploaded = await upload(pathname, blob, {
    access: 'private',
    handleUploadUrl: '/api/attachments/upload',
    contentType: mimeType,
    clientPayload: JSON.stringify({
      mimeType,
      fileSize: blob.size,
    }),
  });
  return { pathname: uploaded.pathname };
}

export async function fetchUrlMetadata(url: string): Promise<UrlMetadataResult> {
  try {
    const res = await fetch('/api/fetch-url-metadata', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return {
        reachable: false,
        reason: err.error || 'Could not inspect URL.',
      };
    }
    return await res.json();
  } catch {
    return {
      reachable: false,
      reason: 'Network error while fetching URL metadata.',
    };
  }
}

export async function analyzeItemWithAi(payload: {
  title: string;
  type: string;
  description: string;
  url?: string;
  textContent?: string;
  availableCategories: string[];
  inlineAttachment?: { mimeType: string; dataBase64: string };
  attachmentRef?: { pathname: string };
}): Promise<AiAnalysisSuggestion> {
  const res = await fetch('/api/ai/analyze-item', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'AI analysis failed.');
  }
  return {
    summary: data.summary || '',
    suggestedDescription: data.suggestedDescription || '',
    suggestedCategory: data.suggestedCategory || '',
    suggestedTags: Array.isArray(data.suggestedTags) ? data.suggestedTags : [],
    generatedAt: new Date().toISOString(),
  };
}

export async function summarizeProjectWithAi(payload: {
  projectName: string;
  projectDescription: string;
  items: Array<{ title: string; type: string; description: string; tags: string[] }>;
  tasks: Array<{ title: string; status: string; priority: string; dueDate: string | null }>;
}): Promise<string> {
  const res = await fetch('/api/ai/summarize-project', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Project summary failed.');
  }
  return data.summary || '';
}

export async function runSemanticSearchWithAi(payload: {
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
}): Promise<SemanticSearchMatch[]> {
  const res = await fetch('/api/ai/semantic-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Natural-language search failed.');
  }
  return Array.isArray(data.matches) ? data.matches : [];
}
