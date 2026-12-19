const DB_NAME = 'risu-db';
const DB_VERSION = 1;
const STORE_NAME = 'vrm';
const CURRENT_KEY = 'current-avatar';

export interface StoredVrmRecord {
  name: string;
  buffer: ArrayBuffer;
  savedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB non disponible dans ce navigateur.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Erreur ouverture IndexedDB.'));
  });
}

export async function saveCustomVrm(
  name: string,
  buffer: ArrayBuffer,
): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const record: StoredVrmRecord = {
      name,
      buffer,
      savedAt: Date.now(),
    };
    const req = store.put(record, CURRENT_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Échec sauvegarde VRM.'));
    tx.oncomplete = () => db.close();
  });
}

export async function loadCustomVrm(): Promise<StoredVrmRecord | null> {
  try {
    const db = await openDb();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(CURRENT_KEY);
      req.onsuccess = () => {
        const value = req.result as StoredVrmRecord | undefined;
        resolve(value ?? null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function clearCustomVrm(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(CURRENT_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Échec suppression VRM.'));
    tx.oncomplete = () => db.close();
  });
}
