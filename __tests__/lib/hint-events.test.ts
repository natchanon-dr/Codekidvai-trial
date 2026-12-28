import { describe, expect, it } from "vitest";
import { buildHintOpenEvent, HINT_OPEN_EVENT_TYPE } from "@/lib/hint-events";

describe("buildHintOpenEvent", () => {
  it("uses the hint_open event type counted by the dataset views as total_hints", () => {
    expect(HINT_OPEN_EVENT_TYPE).toBe("hint_open");
    expect(buildHintOpenEvent(1, 3).event_type).toBe("hint_open");
  });

  it("records the 1-based hint number and the total", () => {
    expect(buildHintOpenEvent(2, 3)).toEqual({
      event_type: "hint_open",
      event_value: "hint_2",
      metadata_json: { hint_number: 2, hint_total: 3 },
    });
  });

  it("accepts the last hint", () => {
    expect(buildHintOpenEvent(4, 4).event_value).toBe("hint_4");
  });

  it.each([
    [0, 3],
    [4, 3],
    [1.5, 3],
    [-1, 3],
  ])("rejects hint number %s of %s", (n, total) => {
    expect(() => buildHintOpenEvent(n, total)).toThrow(RangeError);
  });

  it.each([0, -2, 2.5])("rejects a hint total of %s", (total) => {
    expect(() => buildHintOpenEvent(1, total)).toThrow(RangeError);
  });
});
