import { describe, expect, it } from "vitest";
import { explicitUnknowns } from "../src/index.js";

describe("Relay uncertainty detection", () => {
  it("recognizes conventional headings and stops at the next section", () => {
    expect(explicitUnknowns("Unknowns:\n- whether to support v2?\n* retry behavior\nTests:\n- smoke tests"))
      .toEqual(["to support v2", "retry behavior"]);
  });

  it("preserves long internal punctuation runs and strips only the suffix", () => {
    const gap = `version${".".repeat(100_000)}range`;
    expect(explicitUnknowns(`Unknowns:\n- whether ${gap}?.?.`)).toEqual([gap]);
  });

  it("ignores ordinary lists and unrelated later bullets", () => {
    expect(explicitUnknowns("Create files\n- config.json")).toEqual([]);
    expect(explicitUnknowns("Open questions:\nNone.\nTasks:\n- implement auth")).toEqual([]);
  });
});
