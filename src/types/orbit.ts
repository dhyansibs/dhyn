export type NavigationSection =
  | 'overview'
  | 'inbox'
  | 'library'
  | 'projects'
  | 'tasks'
  | 'memory'
  | 'settings';

export type OrbitItemType =
  | 'note'
  | 'url'
  | 'image'
  | 'pdf'
  | 'document'
  | 'file';

export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'normal' | 'high';
export type ThemeMode = 'dark' | 'light' | 'system';

export interface AiAnalysisSuggestion {
  summary: string;
  suggestedDescription: string;
  suggestedCategory: string;
  suggestedTags: string[];
  generatedAt: string;
}

export interface OrbitItem {
  id: string;
  userId?: string | null; // Reserved for future Supabase cloud sync
  type: OrbitItemType;
  title: string;
  description: string;
  captureReason?: string; // Helps users remember why they saved something
  contentText?: string; // Note body, fetched article text, or text file preview
  url?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  hasBlob?: boolean;
  categoryId: string | null;
  tags: string[];
  projectIds: string[];
  collectionIds: string[];
  isFavorite: boolean;
  isArchived: boolean;
  inInbox: boolean; // True until triaged/organized or dismissed from Inbox
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string | null;
  aiSuggestion?: AiAnalysisSuggestion | null;
}

export interface OrbitProject {
  id: string;
  userId?: string | null;
  name: string;
  description: string;
  icon: string; // Lucide icon identifier
  color: string; // Hex accent for project identity
  tags: string[];
  aiBrief?: string | null;
  aiBriefGeneratedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
}

export interface OrbitTask {
  id: string;
  userId?: string | null;
  title: string;
  notes: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null; // YYYY-MM-DD
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface OrbitCategory {
  id: string;
  name: string;
  color: string;
  isDefault: boolean;
  createdAt: string;
}

export interface OrbitCollection {
  id: string;
  name: string;
  description: string;
  createdAt: string;
}

export type ActivityEventType =
  | 'item_created'
  | 'item_updated'
  | 'item_opened'
  | 'item_archived'
  | 'item_deleted'
  | 'project_created'
  | 'project_updated'
  | 'task_created'
  | 'task_completed'
  | 'category_created'
  | 'collection_created'
  | 'workspace_exported';

export interface OrbitActivityEvent {
  id: string;
  type: ActivityEventType;
  entityType: 'item' | 'project' | 'task' | 'category' | 'collection' | 'workspace';
  entityId: string;
  entityTitle: string;
  detail?: string;
  timestamp: string;
}

export interface OrbitSettings {
  id: 'user_settings';
  displayName: string;
  workspaceTitle: string;
  theme: ThemeMode;
  defaultCategoryId: string | null;
  compactDensity: boolean;
  aiAssistantEnabled: boolean;
}

export interface OrbitWorkspaceBundle {
  schemaVersion: 1;
  exportedAt: string;
  storageMode: 'local-indexeddb';
  settings: OrbitSettings;
  categories: OrbitCategory[];
  collections: OrbitCollection[];
  projects: OrbitProject[];
  tasks: OrbitTask[];
  items: OrbitItem[];
  activity: OrbitActivityEvent[];
}
