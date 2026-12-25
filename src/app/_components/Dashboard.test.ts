import { describe, expect, it } from "vitest";
import { nextUploadSession } from "./Dashboard";

describe("food upload session", () => {
  it("advances after saving or cancelling an analyzed meal", () => {
    expect(nextUploadSession(0)).toBe(1);
    expect(nextUploadSession(4)).toBe(5);
  });
});
