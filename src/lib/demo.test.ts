import { beforeEach, describe, expect, it } from "vitest";

class FakeStorage implements Storage {
  values = new Map<string, string>();
  length = 0;
  clear() { this.values.clear(); this.length = 0; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); this.length = this.values.size; }
  setItem(key: string, value: string) { this.values.set(key, value); this.length = this.values.size; }
}

describe("sample profiles", () => {
  beforeEach(async () => {
    Object.defineProperty(globalThis, "window", { value: globalThis, configurable: true });
    Object.defineProperty(globalThis, "localStorage", { value: new FakeStorage(), configurable: true });
    const { notifyExternalChange } = await import("./storage");
    notifyExternalChange();
  });

  it("loads three marked sample profiles with different goals and history", async () => {
    const { loadSampleProfiles } = await import("./demo");
    const { listProfiles, listMeasurements, listEntries } = await import("./storage");
    const results = loadSampleProfiles(new Date(2026, 11, 25));
    const profiles = listProfiles();

    expect(results).toHaveLength(3);
    expect(profiles).toHaveLength(3);
    expect(profiles.map((p) => p.goal)).toEqual(["lose", "maintain", "gain"]);
    expect(profiles.map((p) => p.name)).toEqual(["Alex", "Mia", "Sam"]);
    expect(profiles.every((p) => p.isSample === true)).toBe(true);
    expect(new Set(profiles.map((p) => p.id)).size).toBe(3);
    for (const result of results) {
      expect(result.measurementCount).toBe(50);
      expect(result.entryCount).toBeGreaterThan(100);
      expect(listMeasurements(result.profileId)).toHaveLength(50);
      expect(listEntries(result.profileId).length).toBe(result.entryCount);
    }
  });

  it("never replaces an existing profile and creates new sample ids each time", async () => {
    const { loadDemoProfile } = await import("./demo");
    const { listProfiles, upsertProfile } = await import("./storage");
    upsertProfile({
      id: "real-1",
      name: "Real",
      createdAt: "2026-11-01T00:00:00.000Z",
      metrics: { weightKg: 70, heightCm: 175, ageYears: 30, sex: "male", activityLevel: "moderate" },
      goal: "lose",
    });
    const first = loadDemoProfile("lose");
    const second = loadDemoProfile("lose");
    const profiles = listProfiles();
    expect(profiles).toHaveLength(3);
    expect(profiles[0]).toMatchObject({ id: "real-1", name: "Real" });
    expect(profiles[0].isSample).toBeUndefined();
    expect(first.profileId).not.toBe("real-1");
    expect(first.profileId).not.toBe(second.profileId);
  });
});
