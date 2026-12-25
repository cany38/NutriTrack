import { describe, expect, it } from "vitest";
import {
  BACKUP_VERSION,
  backupExportFileName,
  backupFileName,
  historyFileTime,
  isBackupSnapshot,
  parseBackupFile,
  pruneHistory,
  shouldAcceptSnapshot,
  shouldWriteHistory,
  summarizeSnapshot,
  type BackupSnapshot,
} from "./backup";

function snapshot(keys: Record<string, string>, savedAt = "2026-08-28T10:00:00.000Z"): BackupSnapshot {
  return { version: BACKUP_VERSION, savedAt, keys };
}

const populated = snapshot({
  "ht:profiles": JSON.stringify([{ id: "a" }, { id: "b" }]),
  "ht:entries:a": JSON.stringify([{ id: "1" }, { id: "2" }, { id: "3" }]),
  "ht:measurements:a": JSON.stringify([{ date: "2026-08-27" }]),
  "ht:activeProfile": "a",
});

describe("summarizeSnapshot", () => {
  it("counts profiles, entries and measurements across keys", () => {
    expect(summarizeSnapshot(populated)).toEqual({
      keyCount: 4,
      profileCount: 2,
      entryCount: 3,
      measurementCount: 1,
    });
  });

  it("sums entries from every profile", () => {
    const many = snapshot({
      "ht:entries:a": JSON.stringify([{ id: "1" }]),
      "ht:entries:b": JSON.stringify([{ id: "2" }, { id: "3" }]),
    });
    expect(summarizeSnapshot(many).entryCount).toBe(3);
  });

  it("ignores values that are not JSON arrays", () => {
    const odd = snapshot({ "ht:activeProfile": "a", "ht:profiles": "not json" });
    expect(summarizeSnapshot(odd)).toEqual({ keyCount: 2, profileCount: 0, entryCount: 0, measurementCount: 0 });
  });
});

describe("isBackupSnapshot", () => {
  it("accepts a well formed snapshot", () => {
    expect(isBackupSnapshot(populated)).toBe(true);
  });

  it("rejects a different version", () => {
    expect(isBackupSnapshot({ ...populated, version: BACKUP_VERSION + 1 })).toBe(false);
  });

  it("rejects an unparsable timestamp", () => {
    expect(isBackupSnapshot({ ...populated, savedAt: "whenever" })).toBe(false);
  });

  it("rejects keys outside the ht namespace", () => {
    expect(isBackupSnapshot(snapshot({ "other:thing": "1" }))).toBe(false);
  });

  it("rejects non string values", () => {
    expect(isBackupSnapshot({ ...populated, keys: { "ht:profiles": 5 } })).toBe(false);
  });

  it("rejects non objects", () => {
    expect(isBackupSnapshot(null)).toBe(false);
    expect(isBackupSnapshot([])).toBe(false);
  });
});

describe("shouldAcceptSnapshot", () => {
  it("accepts the first backup", () => {
    expect(shouldAcceptSnapshot(populated, null).accepted).toBe(true);
  });

  it("refuses to overwrite profiles with an empty snapshot", () => {
    const wiped = snapshot({ "ht:profiles": "[]" });
    const decision = shouldAcceptSnapshot(wiped, populated);
    expect(decision.accepted).toBe(false);
    expect(decision.reason).toContain("2 backed up profile");
  });

  it("refuses to overwrite meals with an empty snapshot", () => {
    const wiped = snapshot({ "ht:profiles": JSON.stringify([{ id: "a" }]), "ht:entries:a": "[]" });
    const decision = shouldAcceptSnapshot(wiped, populated);
    expect(decision.accepted).toBe(false);
    expect(decision.reason).toContain("3 backed up meal");
  });

  it("accepts a snapshot that keeps some data after a deletion", () => {
    const smaller = snapshot({
      "ht:profiles": JSON.stringify([{ id: "a" }]),
      "ht:entries:a": JSON.stringify([{ id: "1" }]),
    });
    expect(shouldAcceptSnapshot(smaller, populated).accepted).toBe(true);
  });

  it("accepts an empty snapshot when nothing was backed up before", () => {
    const empty = snapshot({ "ht:profiles": "[]" });
    expect(shouldAcceptSnapshot(empty, snapshot({})).accepted).toBe(true);
  });
});

describe("backupFileName", () => {
  it("replaces characters that filesystems dislike", () => {
    expect(backupFileName("2026-08-28T10:00:00.000Z")).toBe("2026-08-28T10-00-00-000Z.json");
  });

  it("keeps names chronologically sortable", () => {
    const names = [
      backupFileName("2026-08-28T10:00:00.000Z"),
      backupFileName("2026-08-27T10:00:00.000Z"),
      backupFileName("2026-08-28T09:00:00.000Z"),
    ];
    expect([...names].sort()).toEqual([
      "2026-08-27T10-00-00-000Z.json",
      "2026-08-28T09-00-00-000Z.json",
      "2026-08-28T10-00-00-000Z.json",
    ]);
  });
});

describe("pruneHistory", () => {
  it("returns the oldest files beyond the limit", () => {
    expect(pruneHistory(["c.json", "a.json", "b.json", "d.json"], 2)).toEqual(["a.json", "b.json"]);
  });

  it("returns nothing while under the limit", () => {
    expect(pruneHistory(["a.json", "b.json"], 5)).toEqual([]);
  });

  it("keeps the last copy of each recent day even after a burst of edits", () => {
    const olderDays = ["2026-08-01T09:00:00.000Z", "2026-08-01T21:00:00.000Z", "2026-08-02T21:00:00.000Z"].map(backupFileName);
    const burst = Array.from({ length: 25 }, (_, index) =>
      backupFileName(`2026-08-03T10:${String(index).padStart(2, "0")}:00.000Z`));
    const removed = pruneHistory([...olderDays, ...burst], 20, 30);
    expect(removed).toContain("2026-08-01T09-00-00-000Z.json");
    expect(removed).not.toContain("2026-08-01T21-00-00-000Z.json");
    expect(removed).not.toContain("2026-08-02T21-00-00-000Z.json");
    expect(removed).toHaveLength(6);
  });
});

describe("history spacing", () => {
  it("reads the time back out of a history file name", () => {
    expect(historyFileTime("2026-08-28T10-00-00-000Z.json")).toBe(Date.parse("2026-08-28T10:00:00.000Z"));
    expect(historyFileTime("latest.json")).toBeNull();
  });

  it("writes a history copy only once the interval has passed", () => {
    const names = [backupFileName("2026-08-28T10:00:00.000Z")];
    expect(shouldWriteHistory(names, "2026-08-28T10:05:00.000Z")).toBe(false);
    expect(shouldWriteHistory(names, "2026-08-28T10:15:00.000Z")).toBe(true);
    expect(shouldWriteHistory([], "2026-08-28T10:05:00.000Z")).toBe(true);
  });
});

describe("shouldAcceptSnapshot for a fresh browser", () => {
  it("refuses a snapshot that holds none of the backed up profiles", () => {
    const fresh = snapshot({
      "ht:profiles": JSON.stringify([{ id: "new" }]),
      "ht:entries:new": JSON.stringify([{ id: "9" }]),
    });
    const decision = shouldAcceptSnapshot(fresh, populated);
    expect(decision.accepted).toBe(false);
    expect(decision.reason).toContain("none of the 2 backed up profile");
  });

  it("accepts a new profile added next to a backed up one", () => {
    const grown = snapshot({
      "ht:profiles": JSON.stringify([{ id: "a" }, { id: "new" }]),
      "ht:entries:a": JSON.stringify([{ id: "1" }]),
    });
    expect(shouldAcceptSnapshot(grown, populated).accepted).toBe(true);
  });
});

describe("portable backup files with optional images", () => {
  it("accepts a snapshot with valid meal and avatar data URLs and counts them", () => {
    const withPhotos: BackupSnapshot = {
      ...populated,
      images: {
        meals: { e1: "data:image/jpeg;base64,/9j/4AAQ" },
        avatars: { a: "data:image/png;base64,iVBORw0K" },
      },
    };
    expect(isBackupSnapshot(withPhotos)).toBe(true);
    expect(summarizeSnapshot(withPhotos).imageCount).toBe(2);
    expect(parseBackupFile(JSON.stringify(withPhotos))).toEqual(withPhotos);
  });

  it("rejects non-image payloads in images", () => {
    const bad = {
      ...populated,
      images: { meals: { e1: "https://example.com/evil.png" } },
    };
    expect(isBackupSnapshot(bad)).toBe(false);
    expect(parseBackupFile(JSON.stringify(bad))).toBeNull();
  });

  it("builds a date-stamped JSON file name", () => {
    expect(backupExportFileName("2026-12-25T10:00:00.000Z")).toBe("nutritrack-backup-2026-12-25.json");
  });
});
