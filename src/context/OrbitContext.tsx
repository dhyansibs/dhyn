import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { DEFAULT_SETTINGS } from '../db/indexedDb';
import { orbitStorage } from '../db/storageAdapter';
import { fetchAiCapabilities, fetchUrlMetadata } from '../services/aiClient';
import type { AiCapabilities } from '../services/aiClient';
import type {
  ActivityEventType,
  NavigationSection,
  OrbitActivityEvent,
  OrbitCategory,
  OrbitCollection,
  OrbitItem,
  OrbitProject,
  OrbitSettings,
  OrbitTask,
  OrbitWorkspaceBundle,
  TaskPriority,
  TaskStatus,
  ThemeMode,
} from '../types/orbit';
import {
  createId,
  getDomainLabel,
  inferItemTypeFromFile,
  readTextPreviewFromFile,
  sanitizeExternalUrl,
} from '../utils/format';

export interface OrbitToast {
  id: string;
  message: string;
  tone: 'neutral' | 'success' | 'error';
}

interface CreateNoteInput {
  title: string;
  contentText: string;
  description?: string;
  captureReason?: string;
  categoryId?: string | null;
  tags?: string[];
  projectIds?: string[];
  collectionIds?: string[];
  inInbox?: boolean;
}

interface SaveUrlInput {
  url: string;
  title?: string;
  description?: string;
  captureReason?: string;
  categoryId?: string | null;
  tags?: string[];
  projectIds?: string[];
  collectionIds?: string[];
  fetchMetadata?: boolean;
  inInbox?: boolean;
}

interface CreateProjectInput {
  name: string;
  description: string;
  icon: string;
  color: string;
  tags?: string[];
}

interface CreateTaskInput {
  title: string;
  notes?: string;
  priority?: TaskPriority;
  dueDate?: string | null;
  projectId?: string | null;
}

interface OrbitContextValue {
  loading: boolean;
  error: string | null;
  aiAvailable: boolean;
  aiCapabilities: AiCapabilities;
  activeSection: NavigationSection;
  setActiveSection: (section: NavigationSection) => void;
  selectedProjectId: string | null;
  setSelectedProjectId: (id: string | null) => void;
  selectedItemId: string | null;
  openItemDetail: (id: string) => void;
  closeItemDetail: () => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  quickCaptureMode: 'note' | 'url' | 'upload' | null;
  setQuickCaptureMode: (mode: 'note' | 'url' | 'upload' | null) => void;

  items: OrbitItem[];
  projects: OrbitProject[];
  tasks: OrbitTask[];
  categories: OrbitCategory[];
  collections: OrbitCollection[];
  activity: OrbitActivityEvent[];
  settings: OrbitSettings;

  toasts: OrbitToast[];
  notify: (message: string, tone?: OrbitToast['tone']) => void;
  dismissToast: (id: string) => void;

  // Item operations
  createNoteItem: (input: CreateNoteInput) => Promise<OrbitItem>;
  saveUrlItem: (input: SaveUrlInput) => Promise<OrbitItem>;
  importFiles: (
    files: File[],
    options?: {
      categoryId?: string | null;
      tags?: string[];
      projectIds?: string[];
      captureReason?: string;
      inInbox?: boolean;
    }
  ) => Promise<OrbitItem[]>;
  updateItem: (id: string, patch: Partial<OrbitItem>) => Promise<void>;
  toggleFavoriteItem: (id: string) => Promise<void>;
  toggleArchiveItem: (id: string) => Promise<void>;
  triageInboxItem: (id: string) => Promise<void>;
  deleteItem: (id: string) => Promise<void>;
  getItemBlob: (id: string) => Promise<Blob | null>;

  // Project operations
  createProject: (input: CreateProjectInput) => Promise<OrbitProject>;
  updateProject: (id: string, patch: Partial<OrbitProject>) => Promise<void>;
  openProject: (id: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  linkItemToProject: (itemId: string, projectId: string) => Promise<void>;
  unlinkItemFromProject: (itemId: string, projectId: string) => Promise<void>;

  // Task operations
  createTask: (input: CreateTaskInput) => Promise<OrbitTask>;
  updateTask: (id: string, patch: Partial<OrbitTask>) => Promise<void>;
  setTaskStatus: (id: string, status: TaskStatus) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;

  // Category & Collection operations
  createCategory: (name: string, color: string) => Promise<OrbitCategory>;
  updateCategory: (id: string, patch: Partial<OrbitCategory>) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  createCollection: (name: string, description: string) => Promise<OrbitCollection>;
  deleteCollection: (id: string) => Promise<void>;

  // Settings & Data management
  updateSettings: (patch: Partial<OrbitSettings>) => Promise<void>;
  setTheme: (theme: ThemeMode) => Promise<void>;
  exportWorkspaceJson: () => Promise<void>;
  exportWorkspaceMarkdown: () => Promise<void>;
  clearAllLocalData: () => Promise<void>;
}

const OrbitContext = createContext<OrbitContextValue | null>(null);

function applyThemeToDom(theme: ThemeMode) {
  const root = document.documentElement;
  if (theme === 'light') {
    root.classList.remove('dark');
  } else if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.classList.toggle('dark', prefersDark);
  }
  try {
    localStorage.setItem('orbit_theme', theme);
  } catch {
    // Ignore storage restriction
  }
}

export function OrbitProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiCapabilities, setAiCapabilities] = useState<AiCapabilities>({
    available: false,
    blobUploadAvailable: false,
    maxDirectUploadBytes: 10 * 1024 * 1024,
    maxInlineBytes: 2 * 1024 * 1024,
  });
  const aiAvailable = aiCapabilities.available;

  const [activeSection, setActiveSection] = useState<NavigationSection>('overview');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [quickCaptureMode, setQuickCaptureMode] = useState<
    'note' | 'url' | 'upload' | null
  >(null);

  const [items, setItems] = useState<OrbitItem[]>([]);
  const [projects, setProjects] = useState<OrbitProject[]>([]);
  const [tasks, setTasks] = useState<OrbitTask[]>([]);
  const [categories, setCategories] = useState<OrbitCategory[]>([]);
  const [collections, setCollections] = useState<OrbitCollection[]>([]);
  const [activity, setActivity] = useState<OrbitActivityEvent[]>([]);
  const [settings, setSettings] = useState<OrbitSettings>(DEFAULT_SETTINGS);
  const [toasts, setToasts] = useState<OrbitToast[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: OrbitToast['tone'] = 'neutral') => {
      const id = createId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 4200);
    },
    [dismissToast]
  );

  const recordActivity = useCallback(
    async (
      type: ActivityEventType,
      entityType: OrbitActivityEvent['entityType'],
      entityId: string,
      entityTitle: string,
      detail?: string
    ) => {
      const event: OrbitActivityEvent = {
        id: createId('act'),
        type,
        entityType,
        entityId,
        entityTitle,
        detail,
        timestamp: new Date().toISOString(),
      };
      setActivity((prev) => [event, ...prev].slice(0, 200));
      try {
        await orbitStorage.appendActivity(event);
      } catch {
        // Non-fatal
      }
    },
    []
  );

  useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        const [snapshot, aiCaps] = await Promise.all([
          orbitStorage.loadWorkspace(),
          fetchAiCapabilities(),
        ]);
        if (!mounted) return;
        setItems(snapshot.items);
        setProjects(snapshot.projects);
        setTasks(snapshot.tasks);
        setCategories(snapshot.categories);
        setCollections(snapshot.collections);
        setActivity(snapshot.activity);
        setSettings(snapshot.settings);
        setAiCapabilities(aiCaps);
        applyThemeToDom(snapshot.settings.theme);
      } catch (err) {
        if (!mounted) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to initialize local ORBIT workspace.'
        );
      } finally {
        if (mounted) setLoading(false);
      }
    }
    init();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (settings.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyThemeToDom('system');
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [settings.theme]);

  // Global Cmd/Ctrl + K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openItemDetail = useCallback(async (id: string) => {
    setSelectedItemId(id);
    const now = new Date().toISOString();
    setItems((prev) => {
      const target = prev.find((it) => it.id === id);
      if (!target) return prev;
      const updated = { ...target, lastOpenedAt: now };
      orbitStorage.saveItem(updated).catch(() => {});
      return prev.map((it) => (it.id === id ? updated : it));
    });
  }, []);

  const closeItemDetail = useCallback(() => {
    setSelectedItemId(null);
  }, []);

  const createNoteItem = useCallback(
    async (input: CreateNoteInput): Promise<OrbitItem> => {
      const now = new Date().toISOString();
      const item: OrbitItem = {
        id: createId('itm'),
        type: 'note',
        title: input.title.trim() || 'Untitled Note',
        description: (input.description ?? '').trim(),
        captureReason: input.captureReason?.trim() || undefined,
        contentText: input.contentText,
        categoryId: input.categoryId ?? settings.defaultCategoryId ?? null,
        tags: input.tags ?? [],
        projectIds: input.projectIds ?? [],
        collectionIds: input.collectionIds ?? [],
        isFavorite: false,
        isArchived: false,
        inInbox: input.inInbox ?? true,
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
      };
      await orbitStorage.saveItem(item);
      setItems((prev) => [item, ...prev]);
      await recordActivity('item_created', 'item', item.id, item.title, 'Saved note');
      notify('Note saved to ORBIT', 'success');
      return item;
    },
    [notify, recordActivity, settings.defaultCategoryId]
  );

  const saveUrlItem = useCallback(
    async (input: SaveUrlInput): Promise<OrbitItem> => {
      const cleanUrl = sanitizeExternalUrl(input.url);
      if (!cleanUrl) {
        throw new Error('Please enter a valid http:// or https:// URL.');
      }

      let resolvedTitle = input.title?.trim() || '';
      let resolvedDescription = input.description?.trim() || '';
      let excerpt = '';

      if (input.fetchMetadata !== false) {
        const meta = await fetchUrlMetadata(cleanUrl);
        if (meta.reachable) {
          if (!resolvedTitle && meta.title) resolvedTitle = meta.title;
          if (!resolvedDescription && meta.description) {
            resolvedDescription = meta.description;
          }
          if (meta.excerpt) excerpt = meta.excerpt;
        }
      }

      const now = new Date().toISOString();
      const item: OrbitItem = {
        id: createId('itm'),
        type: 'url',
        title: resolvedTitle || getDomainLabel(cleanUrl),
        description: resolvedDescription,
        captureReason: input.captureReason?.trim() || undefined,
        contentText: excerpt || undefined,
        url: cleanUrl,
        categoryId: input.categoryId ?? settings.defaultCategoryId ?? null,
        tags: input.tags ?? [],
        projectIds: input.projectIds ?? [],
        collectionIds: input.collectionIds ?? [],
        isFavorite: false,
        isArchived: false,
        inInbox: input.inInbox ?? true,
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: null,
      };

      await orbitStorage.saveItem(item);
      setItems((prev) => [item, ...prev]);
      await recordActivity('item_created', 'item', item.id, item.title, 'Saved link');
      notify('Link saved to ORBIT', 'success');
      return item;
    },
    [notify, recordActivity, settings.defaultCategoryId]
  );

  const importFiles = useCallback(
    async (
      files: File[],
      options?: {
        categoryId?: string | null;
        tags?: string[];
        projectIds?: string[];
        captureReason?: string;
        inInbox?: boolean;
      }
    ): Promise<OrbitItem[]> => {
      const imported: OrbitItem[] = [];
      const maxSingleFileBytes = 100 * 1024 * 1024; // 100 MB safety cap

      for (const file of files) {
        if (file.size > maxSingleFileBytes) {
          notify(`"${file.name}" exceeds the 100 MB per-file browser limit.`, 'error');
          continue;
        }

        const now = new Date().toISOString();
        const itemType = inferItemTypeFromFile(file);
        const textPreview = await readTextPreviewFromFile(file);

        const item: OrbitItem = {
          id: createId('itm'),
          type: itemType,
          title: file.name,
          description: '',
          captureReason: options?.captureReason?.trim() || undefined,
          contentText: textPreview,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileSize: file.size,
          hasBlob: true,
          categoryId:
            options?.categoryId !== undefined
              ? options.categoryId
              : settings.defaultCategoryId ?? null,
          tags: options?.tags ?? [],
          projectIds: options?.projectIds ?? [],
          collectionIds: [],
          isFavorite: false,
          isArchived: false,
          inInbox: options?.inInbox ?? true,
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: null,
        };

        await orbitStorage.saveItem(item, file);
        imported.push(item);
        await recordActivity(
          'item_created',
          'item',
          item.id,
          item.title,
          `Imported ${itemType}`
        );
      }

      if (imported.length > 0) {
        setItems((prev) => [...imported.reverse(), ...prev]);
        notify(
          imported.length === 1
            ? `Imported "${imported[0].title}"`
            : `Imported ${imported.length} files`,
          'success'
        );
      }

      return imported;
    },
    [notify, recordActivity, settings.defaultCategoryId]
  );

  const updateItem = useCallback(async (id: string, patch: Partial<OrbitItem>) => {
    const now = new Date().toISOString();
    let updatedItem: OrbitItem | null = null;
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        updatedItem = { ...it, ...patch, updatedAt: now };
        return updatedItem;
      })
    );
    if (updatedItem) {
      await orbitStorage.saveItem(updatedItem);
    }
  }, []);

  const toggleFavoriteItem = useCallback(
    async (id: string) => {
      const target = items.find((it) => it.id === id);
      if (!target) return;
      await updateItem(id, { isFavorite: !target.isFavorite });
    },
    [items, updateItem]
  );

  const toggleArchiveItem = useCallback(
    async (id: string) => {
      const target = items.find((it) => it.id === id);
      if (!target) return;
      const nextArchived = !target.isArchived;
      await updateItem(id, {
        isArchived: nextArchived,
        inInbox: nextArchived ? false : target.inInbox,
      });
      await recordActivity(
        'item_archived',
        'item',
        target.id,
        target.title,
        nextArchived ? 'Archived' : 'Restored from archive'
      );
      notify(nextArchived ? 'Item archived' : 'Item restored', 'neutral');
    },
    [items, notify, recordActivity, updateItem]
  );

  const triageInboxItem = useCallback(
    async (id: string) => {
      await updateItem(id, { inInbox: false });
      notify('Moved out of Inbox into Library', 'success');
    },
    [notify, updateItem]
  );

  const deleteItem = useCallback(
    async (id: string) => {
      const target = items.find((it) => it.id === id);
      await orbitStorage.deleteItem(id);
      setItems((prev) => prev.filter((it) => it.id !== id));
      if (selectedItemId === id) setSelectedItemId(null);
      if (target) {
        await recordActivity('item_deleted', 'item', id, target.title, 'Deleted permanently');
      }
      notify('Item deleted', 'neutral');
    },
    [items, notify, recordActivity, selectedItemId]
  );

  const getItemBlob = useCallback((id: string) => {
    return orbitStorage.getItemBlob(id);
  }, []);

  const createProject = useCallback(
    async (input: CreateProjectInput): Promise<OrbitProject> => {
      const now = new Date().toISOString();
      const project: OrbitProject = {
        id: createId('prj'),
        name: input.name.trim() || 'Untitled Project',
        description: input.description.trim(),
        icon: input.icon || 'FolderKanban',
        color: input.color || '#1A8A7E',
        tags: input.tags ?? [],
        createdAt: now,
        updatedAt: now,
        lastAccessedAt: now,
      };
      await orbitStorage.saveProject(project);
      setProjects((prev) => [project, ...prev]);
      await recordActivity('project_created', 'project', project.id, project.name);
      notify(`Created project "${project.name}"`, 'success');
      return project;
    },
    [notify, recordActivity]
  );

  const updateProject = useCallback(
    async (id: string, patch: Partial<OrbitProject>) => {
      const now = new Date().toISOString();
      let updated: OrbitProject | null = null;
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          updated = { ...p, ...patch, updatedAt: now };
          return updated;
        })
      );
      if (updated) {
        await orbitStorage.saveProject(updated);
      }
    },
    []
  );

  const openProject = useCallback(async (id: string) => {
    setSelectedProjectId(id);
    setActiveSection('projects');
    const now = new Date().toISOString();
    setProjects((prev) => {
      const target = prev.find((p) => p.id === id);
      if (!target) return prev;
      const updated = { ...target, lastAccessedAt: now };
      orbitStorage.saveProject(updated).catch(() => {});
      return prev
        .map((p) => (p.id === id ? updated : p))
        .sort((a, b) => b.lastAccessedAt.localeCompare(a.lastAccessedAt));
    });
  }, []);

  const deleteProject = useCallback(
    async (id: string) => {
      await orbitStorage.deleteProject(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
      if (selectedProjectId === id) setSelectedProjectId(null);

      // Unlink items & tasks cleanly without deleting their content
      const affectedItems = items.filter((it) => it.projectIds.includes(id));
      for (const it of affectedItems) {
        const updated = {
          ...it,
          projectIds: it.projectIds.filter((pid) => pid !== id),
          updatedAt: new Date().toISOString(),
        };
        await orbitStorage.saveItem(updated);
      }
      setItems((prev) =>
        prev.map((it) =>
          it.projectIds.includes(id)
            ? { ...it, projectIds: it.projectIds.filter((pid) => pid !== id) }
            : it
        )
      );

      const affectedTasks = tasks.filter((t) => t.projectId === id);
      for (const t of affectedTasks) {
        const updated = { ...t, projectId: null, updatedAt: new Date().toISOString() };
        await orbitStorage.saveTask(updated);
      }
      setTasks((prev) =>
        prev.map((t) => (t.projectId === id ? { ...t, projectId: null } : t))
      );

      notify('Project deleted (linked Library items kept intact)', 'neutral');
    },
    [items, notify, selectedProjectId, tasks]
  );

  const linkItemToProject = useCallback(
    async (itemId: string, projectId: string) => {
      const item = items.find((it) => it.id === itemId);
      if (!item || item.projectIds.includes(projectId)) return;
      await updateItem(itemId, { projectIds: [...item.projectIds, projectId] });
      notify('Linked item to project', 'success');
    },
    [items, notify, updateItem]
  );

  const unlinkItemFromProject = useCallback(
    async (itemId: string, projectId: string) => {
      const item = items.find((it) => it.id === itemId);
      if (!item) return;
      await updateItem(itemId, {
        projectIds: item.projectIds.filter((pid) => pid !== projectId),
      });
    },
    [items, updateItem]
  );

  const createTask = useCallback(
    async (input: CreateTaskInput): Promise<OrbitTask> => {
      const now = new Date().toISOString();
      const task: OrbitTask = {
        id: createId('tsk'),
        title: input.title.trim(),
        notes: (input.notes ?? '').trim(),
        status: 'todo',
        priority: input.priority ?? 'normal',
        dueDate: input.dueDate ?? null,
        projectId: input.projectId ?? null,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      };
      await orbitStorage.saveTask(task);
      setTasks((prev) => [task, ...prev]);
      await recordActivity('task_created', 'task', task.id, task.title);
      notify('Task added', 'success');
      return task;
    },
    [notify, recordActivity]
  );

  const updateTask = useCallback(async (id: string, patch: Partial<OrbitTask>) => {
    const now = new Date().toISOString();
    let updated: OrbitTask | null = null;
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        updated = { ...t, ...patch, updatedAt: now };
        return updated;
      })
    );
    if (updated) {
      await orbitStorage.saveTask(updated);
    }
  }, []);

  const setTaskStatus = useCallback(
    async (id: string, status: TaskStatus) => {
      const target = tasks.find((t) => t.id === id);
      if (!target) return;
      const completedAt = status === 'done' ? new Date().toISOString() : null;
      await updateTask(id, { status, completedAt });
      if (status === 'done' && target.status !== 'done') {
        await recordActivity('task_completed', 'task', target.id, target.title);
      }
    },
    [recordActivity, tasks, updateTask]
  );

  const deleteTask = useCallback(
    async (id: string) => {
      await orbitStorage.deleteTask(id);
      setTasks((prev) => prev.filter((t) => t.id !== id));
      notify('Task deleted', 'neutral');
    },
    [notify]
  );

  const createCategory = useCallback(
    async (name: string, color: string): Promise<OrbitCategory> => {
      const category: OrbitCategory = {
        id: createId('cat'),
        name: name.trim(),
        color: color || '#1A8A7E',
        isDefault: false,
        createdAt: new Date().toISOString(),
      };
      await orbitStorage.saveCategory(category);
      setCategories((prev) =>
        [...prev, category].sort((a, b) => a.name.localeCompare(b.name))
      );
      await recordActivity('category_created', 'category', category.id, category.name);
      notify(`Category "${category.name}" created`, 'success');
      return category;
    },
    [notify, recordActivity]
  );

  const updateCategory = useCallback(
    async (id: string, patch: Partial<OrbitCategory>) => {
      let updated: OrbitCategory | null = null;
      setCategories((prev) =>
        prev
          .map((c) => {
            if (c.id !== id) return c;
            updated = { ...c, ...patch };
            return updated;
          })
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      if (updated) {
        await orbitStorage.saveCategory(updated);
      }
    },
    []
  );

  const deleteCategory = useCallback(
    async (id: string) => {
      await orbitStorage.deleteCategory(id);
      setCategories((prev) => prev.filter((c) => c.id !== id));
      const fallback = settings.defaultCategoryId === id ? null : settings.defaultCategoryId;
      if (settings.defaultCategoryId === id) {
        const nextSettings = { ...settings, defaultCategoryId: null };
        setSettings(nextSettings);
        await orbitStorage.saveSettings(nextSettings);
      }
      const affected = items.filter((it) => it.categoryId === id);
      for (const it of affected) {
        await orbitStorage.saveItem({ ...it, categoryId: fallback });
      }
      setItems((prev) =>
        prev.map((it) => (it.categoryId === id ? { ...it, categoryId: fallback } : it))
      );
      notify('Category deleted', 'neutral');
    },
    [items, notify, settings]
  );

  const createCollection = useCallback(
    async (name: string, description: string): Promise<OrbitCollection> => {
      const collection: OrbitCollection = {
        id: createId('col'),
        name: name.trim(),
        description: description.trim(),
        createdAt: new Date().toISOString(),
      };
      await orbitStorage.saveCollection(collection);
      setCollections((prev) =>
        [...prev, collection].sort((a, b) => a.name.localeCompare(b.name))
      );
      await recordActivity(
        'collection_created',
        'collection',
        collection.id,
        collection.name
      );
      notify(`Collection "${collection.name}" created`, 'success');
      return collection;
    },
    [notify, recordActivity]
  );

  const deleteCollection = useCallback(
    async (id: string) => {
      await orbitStorage.deleteCollection(id);
      setCollections((prev) => prev.filter((c) => c.id !== id));
      const affected = items.filter((it) => it.collectionIds.includes(id));
      for (const it of affected) {
        await orbitStorage.saveItem({
          ...it,
          collectionIds: it.collectionIds.filter((cid) => cid !== id),
        });
      }
      setItems((prev) =>
        prev.map((it) =>
          it.collectionIds.includes(id)
            ? { ...it, collectionIds: it.collectionIds.filter((cid) => cid !== id) }
            : it
        )
      );
      notify('Collection deleted', 'neutral');
    },
    [items, notify]
  );

  const updateSettings = useCallback(
    async (patch: Partial<OrbitSettings>) => {
      const next: OrbitSettings = { ...settings, ...patch, id: 'user_settings' };
      setSettings(next);
      if (patch.theme) {
        applyThemeToDom(patch.theme);
      }
      await orbitStorage.saveSettings(next);
    },
    [settings]
  );

  const setTheme = useCallback(
    async (theme: ThemeMode) => {
      await updateSettings({ theme });
    },
    [updateSettings]
  );

  const exportWorkspaceJson = useCallback(async () => {
    const bundle: OrbitWorkspaceBundle = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      storageMode: 'local-indexeddb',
      settings,
      categories,
      collections,
      projects,
      tasks,
      items,
      activity,
    };
    const json = JSON.stringify(bundle, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orbit-workspace-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    await recordActivity('workspace_exported', 'workspace', 'export', 'JSON Backup');
    notify('Workspace JSON exported', 'success');
  }, [activity, categories, collections, items, notify, projects, recordActivity, settings, tasks]);

  const exportWorkspaceMarkdown = useCallback(async () => {
    const catMap = new Map(categories.map((c) => [c.id, c.name]));
    const lines: string[] = [
      `# ${settings.workspaceTitle || 'ORBIT'} Workspace Export`,
      `Exported: ${new Date().toISOString()}`,
      '',
      `## Projects (${projects.length})`,
      ...projects.flatMap((p) => [
        `### ${p.name}`,
        p.description ? p.description : '_No description_',
        p.tags.length ? `Tags: ${p.tags.join(', ')}` : '',
        '',
      ]),
      `## Tasks (${tasks.length})`,
      ...tasks.map(
        (t) =>
          `- [${t.status === 'done' ? 'x' : ' '}] **${t.title}** (${t.priority}${t.dueDate ? `, due ${t.dueDate}` : ''})`
      ),
      '',
      `## Library Items (${items.length})`,
      ...items.flatMap((it) => [
        `### ${it.title}`,
        `Type: ${it.type} | Category: ${it.categoryId ? catMap.get(it.categoryId) || 'Uncategorized' : 'Uncategorized'} | Created: ${it.createdAt}`,
        it.url ? `URL: ${it.url}` : '',
        it.tags.length ? `Tags: ${it.tags.join(', ')}` : '',
        it.description ? `\n${it.description}` : '',
        it.contentText ? `\n\`\`\`\n${it.contentText.slice(0, 4000)}\n\`\`\`` : '',
        '',
      ]),
    ];

    const blob = new Blob([lines.filter((l) => l !== undefined).join('\n')], {
      type: 'text/markdown',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orbit-notes-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Markdown archive exported', 'success');
  }, [categories, items, notify, projects, settings.workspaceTitle, tasks]);

  const clearAllLocalData = useCallback(async () => {
    const fresh = await orbitStorage.resetWorkspace();
    setItems(fresh.items);
    setProjects(fresh.projects);
    setTasks(fresh.tasks);
    setCategories(fresh.categories);
    setCollections(fresh.collections);
    setActivity(fresh.activity);
    setSettings(fresh.settings);
    setSelectedItemId(null);
    setSelectedProjectId(null);
    applyThemeToDom(fresh.settings.theme);
    notify('Local ORBIT data cleared', 'neutral');
  }, [notify]);

  const value = useMemo<OrbitContextValue>(
    () => ({
      loading,
      error,
      aiAvailable,
      aiCapabilities,
      activeSection,
      setActiveSection,
      selectedProjectId,
      setSelectedProjectId,
      selectedItemId,
      openItemDetail,
      closeItemDetail,
      commandPaletteOpen,
      setCommandPaletteOpen,
      quickCaptureMode,
      setQuickCaptureMode,
      items,
      projects,
      tasks,
      categories,
      collections,
      activity,
      settings,
      toasts,
      notify,
      dismissToast,
      createNoteItem,
      saveUrlItem,
      importFiles,
      updateItem,
      toggleFavoriteItem,
      toggleArchiveItem,
      triageInboxItem,
      deleteItem,
      getItemBlob,
      createProject,
      updateProject,
      openProject,
      deleteProject,
      linkItemToProject,
      unlinkItemFromProject,
      createTask,
      updateTask,
      setTaskStatus,
      deleteTask,
      createCategory,
      updateCategory,
      deleteCategory,
      createCollection,
      deleteCollection,
      updateSettings,
      setTheme,
      exportWorkspaceJson,
      exportWorkspaceMarkdown,
      clearAllLocalData,
    }),
    [
      loading,
      error,
      aiAvailable,
      aiCapabilities,
      activeSection,
      selectedProjectId,
      selectedItemId,
      openItemDetail,
      closeItemDetail,
      commandPaletteOpen,
      quickCaptureMode,
      items,
      projects,
      tasks,
      categories,
      collections,
      activity,
      settings,
      toasts,
      notify,
      dismissToast,
      createNoteItem,
      saveUrlItem,
      importFiles,
      updateItem,
      toggleFavoriteItem,
      toggleArchiveItem,
      triageInboxItem,
      deleteItem,
      getItemBlob,
      createProject,
      updateProject,
      openProject,
      deleteProject,
      linkItemToProject,
      unlinkItemFromProject,
      createTask,
      updateTask,
      setTaskStatus,
      deleteTask,
      createCategory,
      updateCategory,
      deleteCategory,
      createCollection,
      deleteCollection,
      updateSettings,
      setTheme,
      exportWorkspaceJson,
      exportWorkspaceMarkdown,
      clearAllLocalData,
    ]
  );

  return <OrbitContext.Provider value={value}>{children}</OrbitContext.Provider>;
}

export function useOrbit(): OrbitContextValue {
  const ctx = useContext(OrbitContext);
  if (!ctx) {
    throw new Error('useOrbit must be used inside OrbitProvider.');
  }
  return ctx;
}
