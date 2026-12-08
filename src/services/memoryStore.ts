import { MemoryCategory, MemoryItem, UserProfile } from '../types/jarvis';

const DB_NAME = 'jarvis_persistent_memory';
const DB_VERSION = 1;
const STORE_MEMORIES = 'memories';
const STORE_PROFILE = 'profile';

const LS_MEMORIES_KEY = 'jarvis_memories_backup_v1';
const LS_PROFILE_KEY = 'jarvis_profile_backup_v1';

const DEFAULT_PROFILE: UserProfile = {
  name: '',
  voiceName: 'Charon',
  wakeWordEnabled: false,
};

function openMemoryDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MEMORIES)) {
        db.createObjectStore(STORE_MEMORIES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PROFILE)) {
        db.createObjectStore(STORE_PROFILE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadProfile(): Promise<UserProfile> {
  try {
    const db = await openMemoryDB();
    const record = await new Promise<{ key: string; value: UserProfile } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_PROFILE, 'readonly');
        const req = tx.objectStore(STORE_PROFILE).get('user_profile');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }
    );
    if (record?.value) {
      localStorage.setItem(LS_PROFILE_KEY, JSON.stringify(record.value));
      return { ...DEFAULT_PROFILE, ...record.value };
    }
  } catch {
    // Fallback to localStorage
  }

  try {
    const raw = localStorage.getItem(LS_PROFILE_KEY);
    if (raw) {
      return { ...DEFAULT_PROFILE, ...(JSON.parse(raw) as Partial<UserProfile>) };
    }
  } catch {
    // ignore parse error
  }
  return DEFAULT_PROFILE;
}

export async function saveProfile(profile: UserProfile): Promise<void> {
  localStorage.setItem(LS_PROFILE_KEY, JSON.stringify(profile));
  try {
    const db = await openMemoryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROFILE, 'readwrite');
      tx.objectStore(STORE_PROFILE).put({ key: 'user_profile', value: profile });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // localStorage backup already saved
  }
}

export async function loadMemories(): Promise<MemoryItem[]> {
  try {
    const db = await openMemoryDB();
    const items = await new Promise<MemoryItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_MEMORIES, 'readonly');
      const req = tx.objectStore(STORE_MEMORIES).getAll();
      req.onsuccess = () => resolve((req.result as MemoryItem[]) || []);
      req.onerror = () => reject(req.error);
    });
    items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    localStorage.setItem(LS_MEMORIES_KEY, JSON.stringify(items));
    return items;
  } catch {
    try {
      const raw = localStorage.getItem(LS_MEMORIES_KEY);
      if (raw) {
        return JSON.parse(raw) as MemoryItem[];
      }
    } catch {
      // ignore
    }
    return [];
  }
}

export async function addMemory(
  category: MemoryCategory,
  content: string,
  source: 'voice' | 'chat' | 'manual' = 'manual'
): Promise<MemoryItem> {
  const item: MemoryItem = {
    id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    category,
    content: content.trim(),
    createdAt: new Date().toISOString(),
    source,
  };

  const current = await loadMemories();
  const next = [item, ...current];
  localStorage.setItem(LS_MEMORIES_KEY, JSON.stringify(next));

  try {
    const db = await openMemoryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MEMORIES, 'readwrite');
      tx.objectStore(STORE_MEMORIES).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // localStorage backup already saved
  }

  return item;
}

export async function removeMemory(id: string): Promise<void> {
  const current = await loadMemories();
  const next = current.filter((m) => m.id !== id);
  localStorage.setItem(LS_MEMORIES_KEY, JSON.stringify(next));

  try {
    const db = await openMemoryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MEMORIES, 'readwrite');
      tx.objectStore(STORE_MEMORIES).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // localStorage backup updated
  }
}

export async function clearAllMemories(): Promise<void> {
  localStorage.removeItem(LS_MEMORIES_KEY);
  try {
    const db = await openMemoryDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MEMORIES, 'readwrite');
      tx.objectStore(STORE_MEMORIES).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}
