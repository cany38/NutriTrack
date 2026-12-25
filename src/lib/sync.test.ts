import { describe, expect, it } from "vitest";
import {
  buildSyncRecords,
  canonicalJson,
  contentHash,
  groupLiveRecords,
  mergeSyncRecords,
  recordKey,
  seenFromRecords,
  splitRecordKey,
  type SyncItem,
  type SyncRecord,
} from "./sync";

const items = (list: Array<[string, unknown]>): SyncItem[] => list.map(([key, v]) => ({ key, v }));

describe("canonicalJson", () => {
  it("is stable across key order", () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
  });

  it("hashes the same value the same way", () => {
    expect(contentHash({ id: "x", n: 3 })).toBe(contentHash({ n: 3, id: "x" }));
    expect(contentHash({ id: "x" })).not.toBe(contentHash({ id: "y" }));
  });
});

describe("record keys", () => {
  it("round trips through the storage key and item id", () => {
    const key = recordKey("ht:entries:abc", "1");
    expect(splitRecordKey(key)).toEqual({ storageKey: "ht:entries:abc", itemId: "1" });
    expect(splitRecordKey("ht:activeProfile")).toEqual({ storageKey: "ht:activeProfile", itemId: null });
  });
});

describe("buildSyncRecords", () => {
  it("keeps the stamp of a record that did not change", () => {
    const first = buildSyncRecords(items([["a", { id: "1", v: 1 }]]), {}, 1000);
    expect(first.records[0].t).toBe(1000);
    const second = buildSyncRecords(items([["a", { id: "1", v: 1 }]]), first.seen, 5000);
    expect(second.records[0].t).toBe(1000);
  });

  it("stamps a changed record with a fresh time", () => {
    const first = buildSyncRecords(items([["a", { id: "1", v: 1 }]]), {}, 1000);
    const second = buildSyncRecords(items([["a", { id: "1", v: 2 }]]), first.seen, 5000);
    expect(second.records[0].t).toBe(5000);
  });

  it("orders two changes made in the same millisecond", () => {
    const first = buildSyncRecords(items([["a", { id: "1", v: 1 }], ["b", { id: "2", v: 1 }]]), {}, 1000);
    const stamps = first.records.map((record) => record.t);
    expect(new Set(stamps).size).toBe(2);
  });

  it("tombstones an item that disappeared", () => {
    const first = buildSyncRecords(items([["a", { id: "1", v: 1 }]]), {}, 1000);
    const second = buildSyncRecords([], first.seen, 2000);
    expect(second.records).toEqual([{ key: "a", t: 2000, d: 1 }]);
  });

  it("keeps an existing tombstone at its original stamp", () => {
    const first = buildSyncRecords(items([["a", { id: "1", v: 1 }]]), {}, 1000);
    const second = buildSyncRecords([], first.seen, 2000);
    const third = buildSyncRecords([], second.seen, 9000);
    expect(third.records[0]).toEqual({ key: "a", t: 2000, d: 1 });
    expect(third.seen.a.d).toBe(1);
  });

  it("does not tombstone anything on a device that never saw the items", () => {
    const result = buildSyncRecords([], {}, 2000);
    expect(result.records).toEqual([]);
  });
});

describe("mergeSyncRecords", () => {
  const record = (key: string, t: number, v: unknown): SyncRecord => ({ key, t, v });

  it("takes the newer stamp", () => {
    const merged = mergeSyncRecords([record("a", 1, "old")], [record("a", 2, "new")]);
    expect(merged).toEqual([record("a", 2, "new")]);
  });

  it("is commutative and idempotent", () => {
    const left = [record("a", 1, "x"), record("b", 3, "y")];
    const right = [record("a", 2, "z"), record("c", 1, "w")];
    const forward = mergeSyncRecords(left, right);
    const backward = mergeSyncRecords(right, left);
    expect(forward).toEqual(backward);
    expect(mergeSyncRecords(forward, right)).toEqual(forward);
    expect(mergeSyncRecords(forward, [])).toEqual(forward);
  });

  it("breaks equal stamps the same way on both sides", () => {
    const left = [record("a", 1, "x")];
    const right = [record("a", 1, "y")];
    expect(mergeSyncRecords(left, right)).toEqual(mergeSyncRecords(right, left));
  });

  it("lets a newer edit revive what an older tombstone removed", () => {
    const tombstone: SyncRecord = { key: "a", t: 5, d: 1 };
    const merged = mergeSyncRecords([tombstone], [record("a", 7, "back")]);
    expect(merged).toEqual([record("a", 7, "back")]);
  });

  it("lets a newer tombstone remove an older item", () => {
    const tombstone: SyncRecord = { key: "a", t: 9, d: 1 };
    const merged = mergeSyncRecords([record("a", 7, "here")], [tombstone]);
    expect(merged).toEqual([tombstone]);
  });

  it("drops malformed records", () => {
    const junk = [{ key: "", t: 1, v: 2 }, { key: "a", t: Number.NaN, v: 2 }, null] as unknown as SyncRecord[];
    expect(mergeSyncRecords(junk, [])).toEqual([]);
  });
});

describe("groupLiveRecords", () => {
  it("groups by storage key and leaves tombstones out", () => {
    const merged: SyncRecord[] = [
      { key: "ht:entries:p#1", t: 1, v: { id: "1" } },
      { key: "ht:entries:p#2", t: 1, d: 1 },
      { key: "ht:entries:p#3", t: 1, v: { id: "3" } },
      { key: "ht:activeProfile", t: 1, v: "p" },
    ];
    const groups = groupLiveRecords(merged);
    expect(groups.get("ht:entries:p")).toEqual([{ id: "1" }, { id: "3" }]);
    expect(groups.get("ht:activeProfile")).toEqual(["p"]);
  });
});

describe("seenFromRecords", () => {
  it("records hashes for live values and marks tombstones", () => {
    const seen = seenFromRecords([
      { key: "a", t: 4, v: { id: "1" } },
      { key: "b", t: 5, d: 1 },
    ]);
    expect(seen.a).toEqual({ t: 4, h: contentHash({ id: "1" }) });
    expect(seen.b).toEqual({ t: 5, h: "", d: 1 });
  });
});