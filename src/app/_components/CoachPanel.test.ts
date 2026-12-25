import { describe, expect, it } from "vitest";
import { COACH_MODES, DEFAULT_COACH_MODE } from "./CoachPanel";

describe("coach tool order", () => {
  it("places recipes before workout", () => {
    expect(COACH_MODES.map((mode) => mode.id)).toEqual(["recipe", "workout"]);
    expect(DEFAULT_COACH_MODE).toBe("recipe");
  });
});
