import type {
  OrbitActivityEvent,
  OrbitCategory,
  OrbitCollection,
  OrbitItem,
  OrbitProject,
  OrbitSettings,
  OrbitTask,
} from '../types/orbit';
import {
  STORE_NAMES,
  clearAllStores,
  deleteFromStore,
  getByIdFromStore,
  putInStore,
  seedDefaultsIfNeeded,
  type StoredBlobRecord,
} from './indexedDb';

export interface WorkspaceSnapshot {
  items: OrbitItem[];
  projects: OrbitProject[];
  tasks: OrbitTask[];
  categories: OrbitCategory[];
  collections: OrbitCollection[];
  activity: OrbitActivityEvent[];
  settings: OrbitSettings;
}

/**
 * Storage adapter contract designed for local-first IndexedDB persistence
 * and future Supabase cloud synchronization.
 */
export interface OrbitStorageAdapter {
  readonly mode: 'local-indexeddb' | 'supabase-remote';
  loadWorkspace(): Promise<WorkspaceSnapshot>;
  saveItem(item: OrbitItem, blob?: Blob): Promise<void>;
  deleteItem(id: string): Promise<void>;
  getItemBlob(id: string): Promise<Blob | null>;
  saveProject(project: OrbitProject): Promise<void>;
  deleteProject(id: string): Promise<void>;
  saveTask(task: OrbitTask): Promise<void>;
  deleteTask(id: string): Promise<void>;
  saveCategory(category: OrbitCategory): Promise<void>;
  deleteCategory(id: string): Promise<void>;
  saveCollection(collection: OrbitCollection): Promise<void>;
  deleteCollection(id: string): Promise<void>;
  appendActivity(event: OrbitActivityEvent): Promise<void>;
  saveSettings(settings: OrbitSettings): Promise<void>;
  resetWorkspace(): Promise<WorkspaceSnapshot>;
}

export class IndexedDbStorageAdapter implements OrbitStorageAdapter {
  readonly mode = 'local-indexeddb' as const;

  async loadWorkspace(): Promise<WorkspaceSnapshot> {
    const data = await seedDefaultsIfNeeded();
    return {
      items: data.items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      projects: data.projects.sort((a, b) =>
        b.lastAccessedAt.localeCompare(a.lastAccessedAt)
      ),
      tasks: data.tasks.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      categories: data.categories.sort((a, b) => a.name.localeCompare(b.name)),
      collections: data.collections.sort((a, b) => a.name.localeCompare(b.name)),
      activity: data.activity
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .slice(0, 200),
      settings: data.settings,
    };
  }

  async saveItem(item: OrbitItem, blob?: Blob): Promise<void> {
    if (blob) {
      const record: StoredBlobRecord = {
        id: item.id,
        blob,
        mimeType: item.mimeType || blob.type || 'application/octet-stream',
        fileName: item.fileName || item.title,
        updatedAt: item.updatedAt,
      };
      await putInStore(STORE_NAMES.BLOBS, record);
    }
    await putInStore(STORE_NAMES.ITEMS, item);
  }

  async deleteItem(id: string): Promise<void> {
    await Promise.all([
      deleteFromStore(STORE_NAMES.ITEMS, id),
      deleteFromStore(STORE_NAMES.BLOBS, id),
    ]);
  }

  async getItemBlob(id: string): Promise<Blob | null> {
    const record = await getByIdFromStore<StoredBlobRecord>(STORE_NAMES.BLOBS, id);
    return record?.blob ?? null;
  }

  async saveProject(project: OrbitProject): Promise<void> {
    await putInStore(STORE_NAMES.PROJECTS, project);
  }

  async deleteProject(id: string): Promise<void> {
    await deleteFromStore(STORE_NAMES.PROJECTS, id);
  }

  async saveTask(task: OrbitTask): Promise<void> {
    await putInStore(STORE_NAMES.TASKS, task);
  }

  async deleteTask(id: string): Promise<void> {
    await deleteFromStore(STORE_NAMES.TASKS, id);
  }

  async saveCategory(category: OrbitCategory): Promise<void> {
    await putInStore(STORE_NAMES.CATEGORIES, category);
  }

  async deleteCategory(id: string): Promise<void> {
    await deleteFromStore(STORE_NAMES.CATEGORIES, id);
  }

  async saveCollection(collection: OrbitCollection): Promise<void> {
    await putInStore(STORE_NAMES.COLLECTIONS, collection);
  }

  async deleteCollection(id: string): Promise<void> {
    await deleteFromStore(STORE_NAMES.COLLECTIONS, id);
  }

  async appendActivity(event: OrbitActivityEvent): Promise<void> {
    await putInStore(STORE_NAMES.ACTIVITY, event);
  }

  async saveSettings(settings: OrbitSettings): Promise<void> {
    await putInStore(STORE_NAMES.SETTINGS, settings);
  }

  async resetWorkspace(): Promise<WorkspaceSnapshot> {
    await clearAllStores();
    return this.loadWorkspace();
  }
}

export const orbitStorage: OrbitStorageAdapter = new IndexedDbStorageAdapter();
