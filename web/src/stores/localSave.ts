// Minimal IndexedDB key/value store with a localStorage fallback.
const DB_NAME = 'nc_local';
const STORE = 'kv';
export const LOCAL_SAVE_KEY = 'nc_local_save_v1';

function openDB(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDB();
  if (db) {
    const value = await new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
    db.close();
    if (value !== null) return value;
  }
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch { return null; }
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch { resolve(); }
  });
  db.close();
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDB();
  if (db) {
    const wrote = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch { resolve(false); }
    });
    db.close();
    if (wrote) {
      // Mirror for fallback readers; IndexedDB remains the primary copy.
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore quota */ }
      return;
    }
    // A failed put must not leave an older IndexedDB record shadowing the
    // localStorage copy that idbGet will fall back to.
    await idbDelete(key);
  }
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore quota */ }
}
