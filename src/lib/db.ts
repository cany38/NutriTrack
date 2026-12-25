import type { FoodEntry } from "./storage";

export interface ImageRepository {
  put(id: string, blob: Blob): Promise<void>;
  get(id: string): Promise<Blob | null>;
  delete(id: string): Promise<void>;
}

const DB_NAME = "nutritrack";
const STORE_NAME = "meal-images";
const AVATAR_STORE = "profile-avatars";
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB unavailable"));
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "id" });
      if (!db.objectStoreNames.contains(AVATAR_STORE)) db.createObjectStore(AVATAR_STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB failed"));
  });
}
export const imageRepository: ImageRepository = {
  async put(id, blob) { const db = await openDb(); await transaction(db, STORE_NAME, "readwrite", store => store.put({ id, blob })); },
  async get(id) {
    const db = await openDb();
    const record = await transaction<{ id: string; blob: Blob } | null>(db, STORE_NAME, "readonly", store => store.get(id));
    return record?.blob ?? null;
  },
  async delete(id) { const db = await openDb(); await transaction(db, STORE_NAME, "readwrite", store => store.delete(id)); },
};
export const avatarRepository: ImageRepository = {
  async put(id, blob) { const db = await openDb(); await transaction(db, AVATAR_STORE, "readwrite", store => store.put({ id, blob })); },
  async get(id) {
    const db = await openDb();
    const record = await transaction<{ id: string; blob: Blob } | null>(db, AVATAR_STORE, "readonly", store => store.get(id));
    return record?.blob ?? null;
  },
  async delete(id) { const db = await openDb(); await transaction(db, AVATAR_STORE, "readwrite", store => store.delete(id)); },
};
function transaction<T>(db: IDBDatabase, storeName: string, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return new Promise((resolve, reject) => { const tx = db.transaction(storeName, mode); const request = action(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(request?.result as T); tx.onerror = () => reject(tx.error ?? new Error("IndexedDB failed")); });
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUrl);
  if (!match || match[2].length === 0 || match[2].length % 4 === 1) return null;
  try { const bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0)); return new Blob([bytes], { type: match[1] }); } catch { return null; }
}

export async function migrateLegacyEntryImage(entry: FoodEntry, repository = imageRepository): Promise<FoodEntry> {
  if (entry.imageId || !entry.imageUrl) return entry;
  const blob = dataUrlToBlob(entry.imageUrl);
  if (!blob) return entry;
  try { await repository.put(entry.id, blob); return { ...entry, imageUrl: undefined, imageId: entry.id }; }
  catch { return entry; }
}
