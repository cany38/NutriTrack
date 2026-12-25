import { describe, expect, it } from "vitest";
import type { FoodEntry } from "./storage";
import type { ImageRepository } from "./db";
import { dataUrlToBlob, imageRepository, migrateLegacyEntryImage } from "./db";

class MemoryImages implements ImageRepository {
  values = new Map<string, Blob>();
  async put(id: string, blob: Blob) { this.values.set(id, blob); }
  async get(id: string) { return this.values.get(id) ?? null; }
  async delete(id: string) { this.values.delete(id); }
}

const legacyEntry = {
  id: "entry-1",
  profileId: "profile-1",
  createdAt: "2026-08-20T12:00:00.000Z",
  day: "2026-08-20",
  mealName: "Toast",
  imageUrl: "data:image/png;base64,SGk=",
  items: [],
  totalCalories: 0,
  totalProteinG: 0,
  totalCarbsG: 0,
  totalFatG: 0,
} satisfies FoodEntry;

describe("image repository helpers", () => {
  it("returns the stored blob from IndexedDB records", async () => {
    const records = new Map<string, { id: string; blob: Blob }>();
    const database = {
      createObjectStore: () => undefined,
      transaction: () => {
        const transaction = {
          oncomplete: undefined as (() => void) | undefined,
          onerror: undefined as (() => void) | undefined,
          objectStore: () => ({
            put: (record: { id: string; blob: Blob }) => {
              records.set(record.id, record);
              queueMicrotask(() => transaction.oncomplete?.());
              return { result: undefined };
            },
            get: (id: string) => {
              queueMicrotask(() => transaction.oncomplete?.());
              return { result: records.get(id) ?? null };
            },
          }),
        };
        return transaction;
      },
    };
    const oldIndexedDB = globalThis.indexedDB;
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: {
      open: () => {
        const request = { result: database, onsuccess: undefined as (() => void) | undefined, onerror: undefined as (() => void) | undefined, onupgradeneeded: undefined as (() => void) | undefined };
        queueMicrotask(() => request.onsuccess?.());
        return request;
      },
    } });

    const blob = new Blob(["meal"], { type: "image/png" });
    await imageRepository.put("e1", blob);
    expect(await imageRepository.get("e1")).toBeInstanceOf(Blob);

    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: oldIndexedDB });
  });

  it("supports put, get, and delete through the repository contract", async () => {
    const repository = new MemoryImages();
    const blob = new Blob(["meal"], { type: "image/png" });
    await repository.put("e1", blob);
    expect(await (await repository.get("e1"))?.text()).toBe("meal");
    await repository.delete("e1");
    expect(await repository.get("e1")).toBeNull();
  });

  it("converts supported data URLs and rejects malformed or unsupported values", async () => {
    const blob = dataUrlToBlob("data:image/png;base64,SGk=");
    expect(blob?.type).toBe("image/png");
    expect(await blob?.text()).toBe("Hi");
    expect(dataUrlToBlob("data:image/gif;base64,SGk=")).toBeNull();
    expect(dataUrlToBlob("data:image/png;base64,not base64")).toBeNull();
  });

  it("removes the legacy URL only after its blob is persisted", async () => {
    const repository = new MemoryImages();
    const migrated = await migrateLegacyEntryImage(legacyEntry, repository);
    expect(migrated).toMatchObject({ imageId: "entry-1" });
    expect(migrated.imageUrl).toBeUndefined();
    expect(await repository.get("entry-1")).toBeInstanceOf(Blob);
  });

  it("preserves the legacy entry when persistence fails", async () => {
    const repository: ImageRepository = {
      put: async () => { throw new Error("blocked"); },
      get: async () => null,
      delete: async () => undefined,
    };
    expect(await migrateLegacyEntryImage(legacyEntry, repository)).toBe(legacyEntry);
  });
});
