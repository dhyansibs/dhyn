import type {
  OrbitActivityEvent,
  OrbitCategory,
  OrbitCollection,
  OrbitItem,
  OrbitProject,
  OrbitSettings,
  OrbitTask,
} from '../types/orbit';

const DB_NAME = 'orbit_command_centre_v1';
const DB_VERSION = 1;

export const STORE_NAMES = {
  ITEMS: 'items',
  BLOBS: 'blobs',
  PROJECTS: 'projects',
  TASKS: 'tasks',
  CATEGORIES: 'categories',
  COLLECTIONS: 'collections',
  ACTIVITY: 'activity',
  SETTINGS: 'settings',
} as const;

export type StoreName = (typeof STORE_NAMES)[keyof typeof STORE_NAMES];

export interface StoredBlobRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  fileName: string;
  updatedAt: string;
}

export const DEFAULT_CATEGORIES: OrbitCategory[] = [
  {
    id: 'cat_documents',
    name: 'Documents',
    color: '#6884F5',
    isDefault: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_research',
    name: 'Research',
    color: '#3B9B8E',
    isDefault: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_work',
    name: 'Work',
    color: '#C78A3B',
    isDefault: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_personal',
    name: 'Personal',
    color: '#8E74D6',
    isDefault: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_inspiration',
    name: 'Inspiration',
    color: '#C46C8E',
    isDefault: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat_misc',
    name: 'Miscellaneous',
    color: '#7A8291',
    isDefault: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export const DEFAULT_SETTINGS: OrbitSettings = {
  id: 'user_settings',
  displayName: '',
  workspaceTitle: 'ORBIT',
  theme: 'dark',
  defaultCategoryId: 'cat_misc',
  compactDensity: false,
  aiAssistantEnabled: true,
};

let dbPromise: Promise<IDBDatabase> | null = null;

export function openOrbitDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser environment.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAMES.ITEMS)) {
        db.createObjectStore(STORE_NAMES.ITEMS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_NAMES.BLOBS)) {
        db.createObjectStore(STORE_NAMES.BLOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_NAMES.PROJECTS)) {
        db.createObjectStore(STORE_NAMES.PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_NAMES.TASKS)) {
        db.createObjectStore(STORE_NAMES.TASKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_NAMES.CATEGORIES)) {
        db.createObjectStore(STORE_NAMES.CATEGORIES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_NAMES.COLLECTIONS)) {
        db.createObjectStore(STORE_NAMES.COLLECTIONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_NAMES.ACTIVITY)) {
        db.createObjectStore(STORE_NAMES.ACTIVITY, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_NAMES.SETTINGS)) {
        db.createObjectStore(STORE_NAMES.SETTINGS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open local ORBIT database.'));
    };
  });

  return dbPromise;
}

export async function getAllFromStore<T>(storeName: StoreName): Promise<T[]> {
  const db = await openOrbitDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error(`Failed reading ${storeName}`));
  });
}

export async function getByIdFromStore<T>(
  storeName: StoreName,
  id: string
): Promise<T | undefined> {
  const db = await openOrbitDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error ?? new Error(`Failed reading record from ${storeName}`));
  });
}

export async function putInStore<T>(storeName: StoreName, value: T): Promise<void> {
  const db = await openOrbitDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.put(value);
    req.onerror = () => {
      const err = req.error;
      if (err && err.name === 'QuotaExceededError') {
        reject(new Error('Browser storage quota exceeded. Remove large unused files or export and clear old items.'));
      } else {
        reject(err ?? new Error(`Failed saving to ${storeName}`));
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`Transaction failed on ${storeName}`));
  });
}

export async function deleteFromStore(storeName: StoreName, id: string): Promise<void> {
  const db = await openOrbitDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`Failed deleting from ${storeName}`));
  });
}

export async function clearAllStores(): Promise<void> {
  const db = await openOrbitDb();
  const names = Object.values(STORE_NAMES);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    for (const name of names) {
      tx.objectStore(name).clear();
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed clearing local data.'));
  });
}

export async function seedDefaultsIfNeeded(): Promise<{
  categories: OrbitCategory[];
  settings: OrbitSettings;
  collections: OrbitCollection[];
  projects: OrbitProject[];
  tasks: OrbitTask[];
  items: OrbitItem[];
  activity: OrbitActivityEvent[];
}> {
  const [
    existingCategories,
    existingSettings,
    collections,
    projects,
    tasks,
    items,
    activity,
  ] = await Promise.all([
    getAllFromStore<OrbitCategory>(STORE_NAMES.CATEGORIES),
    getByIdFromStore<OrbitSettings>(STORE_NAMES.SETTINGS, 'user_settings'),
    getAllFromStore<OrbitCollection>(STORE_NAMES.COLLECTIONS),
    getAllFromStore<OrbitProject>(STORE_NAMES.PROJECTS),
    getAllFromStore<OrbitTask>(STORE_NAMES.TASKS),
    getAllFromStore<OrbitItem>(STORE_NAMES.ITEMS),
    getAllFromStore<OrbitActivityEvent>(STORE_NAMES.ACTIVITY),
  ]);

  let categories = existingCategories;
  if (categories.length === 0) {
    for (const cat of DEFAULT_CATEGORIES) {
      await putInStore(STORE_NAMES.CATEGORIES, cat);
    }
    categories = [...DEFAULT_CATEGORIES];
  }

  let settings = existingSettings;
  if (!settings) {
    await putInStore(STORE_NAMES.SETTINGS, DEFAULT_SETTINGS);
    settings = { ...DEFAULT_SETTINGS };
  }

  return {
    categories,
    settings,
    collections,
    projects,
    tasks,
    items,
    activity,
  };
}
