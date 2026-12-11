import { describe, expect, it } from "vitest";
import { createId } from "../../src/shared/id/id";

const UUID_V7_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe("createId", () => {
  it("generates valid RFC 4122 UUIDv7 strings", () => {
    const id = createId();
    expect(id).toMatch(UUID_V7_REGEX);
  });

  it("produces 100% unique IDs across 1,000 rapid consecutive calls", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const id = createId();
      expect(id).toMatch(UUID_V7_REGEX);
      ids.add(id);
    }
    expect(ids.size).toBe(1000);
  });
});
