import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getStorageEstimate,
  requestPersistentStorage,
} from "../../src/shared/storage/persistence";

const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  "navigator",
);

function mockNavigatorStorage(storage: unknown): void {
  Object.defineProperty(globalThis, "navigator", {
    value: storage === undefined ? {} : { storage },
    configurable: true,
    writable: true,
  });
}

describe("storage persistence helpers", () => {
  afterEach(() => {
    if (originalNavigatorDescriptor) {
      Object.defineProperty(globalThis, "navigator", originalNavigatorDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "navigator");
    }
    vi.restoreAllMocks();
  });

  it("requestPersistentStorage returns unsupported when navigator.storage or persist is missing", async () => {
    mockNavigatorStorage(undefined);
    expect(await requestPersistentStorage()).toBe("unsupported");

    mockNavigatorStorage({});
    expect(await requestPersistentStorage()).toBe("unsupported");
  });

  it("requestPersistentStorage returns granted, denied, or denied on rejection", async () => {
    mockNavigatorStorage({ persist: vi.fn().mockResolvedValue(true) });
    expect(await requestPersistentStorage()).toBe("granted");

    mockNavigatorStorage({ persist: vi.fn().mockResolvedValue(false) });
    expect(await requestPersistentStorage()).toBe("denied");

    mockNavigatorStorage({
      persist: vi.fn().mockRejectedValue(new Error("Permission error")),
    });
    expect(await requestPersistentStorage()).toBe("denied");
  });

  it("getStorageEstimate returns null fallback when storage or estimate is missing or throws", async () => {
    mockNavigatorStorage(undefined);
    expect(await getStorageEstimate()).toEqual({
      usageBytes: null,
      quotaBytes: null,
      isEstimate: true,
    });

    mockNavigatorStorage({});
    expect(await getStorageEstimate()).toEqual({
      usageBytes: null,
      quotaBytes: null,
      isEstimate: true,
    });

    mockNavigatorStorage({
      estimate: vi.fn().mockRejectedValue(new Error("Storage unavailable")),
    });
    expect(await getStorageEstimate()).toEqual({
      usageBytes: null,
      quotaBytes: null,
      isEstimate: true,
    });
  });

  it("getStorageEstimate returns exact numeric values with isEstimate: true", async () => {
    mockNavigatorStorage({
      estimate: vi.fn().mockResolvedValue({
        usage: 1024,
        quota: 1048576,
      }),
    });

    expect(await getStorageEstimate()).toEqual({
      usageBytes: 1024,
      quotaBytes: 1048576,
      isEstimate: true,
    });
  });
});
