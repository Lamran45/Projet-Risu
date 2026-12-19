const BG_DB_NAME = 'risu-backgrounds-db';
const BG_DB_VERSION = 1;
const BG_STORE_NAME = 'backgrounds';

export interface StoredBackgroundMeta {
  id: string;
  name: string;
  mimeType: string;
  savedAt: number;
}

export interface StoredBackgroundRecord extends StoredBackgroundMeta {
  buffer: ArrayBuffer;
}

function openBgDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB non disponible dans ce navigateur.'));
      return;
    }

    const request = window.indexedDB.open(BG_DB_NAME, BG_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(BG_STORE_NAME)) {
        db.createObjectStore(BG_STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Erreur ouverture IndexedDB fonds.'));
  });
}

export async function saveCustomBackground(
  file: File,
): Promise<StoredBackgroundMeta> {
  const buffer = await file.arrayBuffer();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const record: StoredBackgroundRecord = {
    id,
    name: file.name,
    mimeType: file.type || 'image/png',
    buffer,
    savedAt: Date.now(),
  };

  const db = await openBgDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BG_STORE_NAME, 'readwrite');
    const store = tx.objectStore(BG_STORE_NAME);
    const req = store.put(record);
    req.onsuccess = () =>
      resolve({
        id: record.id,
        name: record.name,
        mimeType: record.mimeType,
        savedAt: record.savedAt,
      });
    req.onerror = () =>
      reject(req.error ?? new Error('Échec sauvegarde du fond.'));
    tx.oncomplete = () => db.close();
  });
}

export async function listCustomBackgrounds(): Promise<StoredBackgroundMeta[]> {
  try {
    const db = await openBgDb();
    return new Promise((resolve) => {
      const tx = db.transaction(BG_STORE_NAME, 'readonly');
      const store = tx.objectStore(BG_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const records = (req.result as StoredBackgroundRecord[]) ?? [];
        const metas = records
          .map(({ id, name, mimeType, savedAt }) => ({
            id,
            name,
            mimeType,
            savedAt,
          }))
          .sort((a, b) => b.savedAt - a.savedAt);
        resolve(metas);
      };
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

export async function loadCustomBackground(
  id: string,
): Promise<StoredBackgroundRecord | null> {
  try {
    const db = await openBgDb();
    return new Promise((resolve) => {
      const tx = db.transaction(BG_STORE_NAME, 'readonly');
      const store = tx.objectStore(BG_STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        resolve((req.result as StoredBackgroundRecord | undefined) ?? null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function deleteCustomBackground(id: string): Promise<void> {
  const db = await openBgDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BG_STORE_NAME, 'readwrite');
    const store = tx.objectStore(BG_STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () =>
      reject(req.error ?? new Error('Échec suppression du fond.'));
    tx.oncomplete = () => db.close();
  });
}

export async function listPublicBackgrounds(): Promise<string[]> {
  try {
    const res = await fetch('/backgrounds/index.json', { cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json()) as { files?: unknown };
    if (!Array.isArray(data.files)) return [];
    return data.files.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}
