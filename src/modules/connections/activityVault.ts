import { ActivityLogEntry } from '../../types/jarvis';

const DB_NAME = 'jarvis_secure_vault_db';
const KEY_STORE = 'crypto_keys';
const DATA_STORE = 'encrypted_records';
const MASTER_KEY_ID = 'activity_aes_key_v1';
const LOG_RECORD_ID = 'connections_activity_log_v1';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEY_STORE)) {
        db.createObjectStore(KEY_STORE);
      }
      if (!db.objectStoreNames.contains(DATA_STORE)) {
        db.createObjectStore(DATA_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGet<T>(db: IDBDatabase, store: string, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db: IDBDatabase, store: string, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const req = tx.objectStore(store).put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function getOrCreateAesKey(db: IDBDatabase): Promise<CryptoKey> {
  const existing = await idbGet<CryptoKey>(db, KEY_STORE, MASTER_KEY_ID);
  if (existing) return existing;

  const key = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false, // non-extractable key stays inside WebCrypto / IndexedDB
    ['encrypt', 'decrypt']
  );
  await idbPut(db, KEY_STORE, MASTER_KEY_ID, key);
  return key;
}

export async function loadEncryptedActivityLog(): Promise<ActivityLogEntry[]> {
  if (typeof indexedDB === 'undefined' || !crypto?.subtle) return [];
  try {
    const db = await openVaultDb();
    const record = await idbGet<{ iv: number[]; cipher: number[] }>(
      db,
      DATA_STORE,
      LOG_RECORD_ID
    );
    if (!record) return [];

    const key = await getOrCreateAesKey(db);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(record.iv) },
      key,
      new Uint8Array(record.cipher)
    );
    const decoded = new TextDecoder().decode(plainBuf);
    const parsed = JSON.parse(decoded) as ActivityLogEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveEncryptedActivityLog(entries: ActivityLogEntry[]): Promise<void> {
  if (typeof indexedDB === 'undefined' || !crypto?.subtle) return;
  try {
    const db = await openVaultDb();
    const key = await getOrCreateAesKey(db);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(entries.slice(0, 150)));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    await idbPut(db, DATA_STORE, LOG_RECORD_ID, {
      iv: Array.from(iv),
      cipher: Array.from(new Uint8Array(cipherBuf)),
    });
  } catch {
    // ignore storage errors
  }
}

export function formatActivityTimestamp(date = new Date()): string {
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}
