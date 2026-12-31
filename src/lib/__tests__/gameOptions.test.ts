import { describe, expect, it } from "vitest";
import { ARKNIGHTS_STAGES } from "../gameOptions";

describe("Arknights resource stages", () => {
  it.each(["CE-6", "LS-6", "CA-5", "AP-5", "SK-5"])(
    "offers automatic selection alongside %s",
    (fixed) => {
      const prefix = fixed.split("-")[0];
      const values = ARKNIGHTS_STAGES.map((stage) => stage.value);
      expect(values.filter((value) => value === prefix)).toEqual([prefix]);
      expect(values).toContain(fixed);
    },
  );
});
