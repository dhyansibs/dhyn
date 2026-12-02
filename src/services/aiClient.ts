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

export async function checkAiAvailability(): Promise<boolean> {
  try {
    const res = await fetch('/api/ai/status');
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data.available);
  } catch {
    return false;
  }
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
