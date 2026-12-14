import { beforeEach, describe, expect, expectTypeOf, test, vi } from "vitest";

// Mock the load-formbricks module first (hoisted)
vi.mock("./lib/load-formbricks", () => ({
  setup: vi.fn().mockResolvedValue(undefined),
  callMethod: vi.fn().mockResolvedValue(undefined),
  setAppearance: vi.fn().mockResolvedValue(undefined),
}));

import formbricks from "./index";
import * as loadFormbricksModule from "./lib/load-formbricks";

const mockSetup = vi.mocked(loadFormbricksModule.setup);
const mockCallMethod = vi.mocked(loadFormbricksModule.callMethod);
const mockSetAppearance = vi.mocked(loadFormbricksModule.setAppearance);

describe("formbricks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSetup.mockResolvedValue(undefined);
    mockCallMethod.mockResolvedValue(undefined);
  });

  test("should export a formbricks object", () => {
    expect(formbricks).toBeDefined();
    expect(typeof formbricks).toBe("object");
  });

  test("should delegate setup to setup() (workspaceId)", async () => {
    const setupArgs = {
      workspaceId: "ws123",
      appUrl: "https://app.formbricks.com",
    };

    await formbricks.setup(setupArgs);

    expect(mockSetup).toHaveBeenCalledWith(setupArgs);
  });

  test("should delegate setup to setup() (environmentId backward compat)", async () => {
    const setupArgs = {
      environmentId: "env123",
      appUrl: "https://app.formbricks.com",
    };

    await formbricks.setup(setupArgs);

    expect(mockSetup).toHaveBeenCalledWith(setupArgs);
  });

  test("should delegate track to callMethod", async () => {
    const trackCode = "button-click";
    const properties = {
      hiddenFields: { age: 25 },
    };

    await formbricks.track(trackCode, properties);

    expect(mockCallMethod).toHaveBeenCalledWith("track", trackCode, properties);
  });

  test("should delegate setEmbeddedData to callMethod with the bag untouched", async () => {
    const data = { plan: "pro", pageType: null, score: undefined };

    await formbricks.setEmbeddedData(data);

    expect(mockCallMethod).toHaveBeenCalledWith("setEmbeddedData", data);
  });

  test("should forward the key to clearEmbeddedData", async () => {
    await formbricks.clearEmbeddedData("plan");

    expect(mockCallMethod).toHaveBeenCalledWith("clearEmbeddedData", "plan");
  });

  test("should forward a zero-argument clearEmbeddedData without adding an argument", async () => {
    await formbricks.clearEmbeddedData();

    // js-core clears everything only when it receives no argument at all; an explicit `undefined`
    // is a no-op there, so the wrapper must not turn one call shape into the other.
    expect(mockCallMethod).toHaveBeenCalledWith("clearEmbeddedData");
    expect(mockCallMethod.mock.calls[0]).toHaveLength(1);
  });

  test("should delegate setEmail to callMethod", async () => {
    const email = "test@example.com";

    await formbricks.setEmail(email);

    expect(mockCallMethod).toHaveBeenCalledWith("setEmail", email);
  });

  test("should delegate setAttribute to callMethod", async () => {
    const key = "userId";
    const value = "user123";

    await formbricks.setAttribute(key, value);

    expect(mockCallMethod).toHaveBeenCalledWith("setAttribute", key, value);
  });

  test("should delegate setAttributes to callMethod", async () => {
    const attributes = {
      userId: "user123",
      plan: "premium",
    };

    await formbricks.setAttributes(attributes);

    expect(mockCallMethod).toHaveBeenCalledWith("setAttributes", attributes);
  });

  test("should delegate setLanguage to callMethod", async () => {
    const language = "en";

    await formbricks.setLanguage(language);

    expect(mockCallMethod).toHaveBeenCalledWith("setLanguage", language);
  });

  test("should delegate setUserId to callMethod", async () => {
    const userId = "user123";

    await formbricks.setUserId(userId);

    expect(mockCallMethod).toHaveBeenCalledWith("setUserId", userId);
  });

  test("should delegate logout to callMethod", async () => {
    await formbricks.logout();

    expect(mockCallMethod).toHaveBeenCalledWith("logout");
  });

  test("should delegate registerRouteChange to callMethod", async () => {
    await formbricks.registerRouteChange();

    expect(mockCallMethod).toHaveBeenCalledWith("registerRouteChange");
  });

  test("should delegate setAppearance to the loader's setAppearance", async () => {
    await formbricks.setAppearance("dark");

    expect(mockSetAppearance).toHaveBeenCalledWith("dark");
    expect(mockCallMethod).not.toHaveBeenCalled();
  });

  test("should delegate setNonce to callMethod", async () => {
    const nonce = "abc123";

    await formbricks.setNonce(nonce);

    expect(mockCallMethod).toHaveBeenCalledWith("setNonce", nonce);
  });

  test("should handle multiple concurrent method calls", async () => {
    const calls = [
      formbricks.setEmail("test@example.com"),
      formbricks.setAttribute("userId", "user123"),
      formbricks.track("event1"),
      formbricks.setLanguage("en"),
    ];

    await Promise.all(calls);

    expect(mockCallMethod).toHaveBeenCalledTimes(4);
    expect(mockCallMethod).toHaveBeenCalledWith("setEmail", "test@example.com");
    expect(mockCallMethod).toHaveBeenCalledWith(
      "setAttribute",
      "userId",
      "user123",
    );
    expect(mockCallMethod).toHaveBeenCalledWith("track", "event1", undefined);
    expect(mockCallMethod).toHaveBeenCalledWith("setLanguage", "en");
  });

  test("should propagate errors from setup", async () => {
    const error = new Error("Test error");
    mockSetup.mockRejectedValue(error);

    await expect(
      formbricks.setup({
        environmentId: "env123",
        appUrl: "https://app.formbricks.com",
      }),
    ).rejects.toThrow("Test error");
  });

  test("should propagate errors from callMethod", async () => {
    const error = new Error("Test error");
    mockCallMethod.mockRejectedValue(error);

    await expect(formbricks.setEmail("test@example.com")).rejects.toThrow(
      "Test error",
    );
  });
});

describe("method signatures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSetup.mockResolvedValue(undefined);
    mockCallMethod.mockResolvedValue(undefined);
  });

  test("should have all expected methods", () => {
    expect(typeof formbricks.setup).toBe("function");
    expect(typeof formbricks.track).toBe("function");
    expect(typeof formbricks.setEmail).toBe("function");
    expect(typeof formbricks.setAttribute).toBe("function");
    expect(typeof formbricks.setAttributes).toBe("function");
    expect(typeof formbricks.setLanguage).toBe("function");
    expect(typeof formbricks.setUserId).toBe("function");
    expect(typeof formbricks.setNonce).toBe("function");
    expect(typeof formbricks.setAppearance).toBe("function");
    expect(typeof formbricks.logout).toBe("function");
    expect(typeof formbricks.registerRouteChange).toBe("function");
    expect(typeof formbricks.setEmbeddedData).toBe("function");
    expect(typeof formbricks.clearEmbeddedData).toBe("function");
  });

  test("should handle method calls with no arguments", async () => {
    await formbricks.logout();

    expect(mockCallMethod).toHaveBeenCalledWith("logout");
  });

  test("should handle method calls with single argument", async () => {
    await formbricks.setUserId("user123");

    expect(mockCallMethod).toHaveBeenCalledWith("setUserId", "user123");
  });

  test("should handle method calls with multiple arguments", async () => {
    await formbricks.setAttribute("key", "value");

    expect(mockCallMethod).toHaveBeenCalledWith("setAttribute", "key", "value");
  });

  test("should handle method calls with object arguments", async () => {
    const setupConfig = {
      environmentId: "env123",
      appUrl: "https://app.formbricks.com",
    };

    await formbricks.setup(setupConfig);

    expect(mockSetup).toHaveBeenCalledWith(setupConfig);
  });
});

describe("type safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSetup.mockResolvedValue(undefined);
    mockCallMethod.mockResolvedValue(undefined);
  });

  test("should maintain type safety for known methods", () => {
    const testTypeSafety = () => {
      void formbricks.setup({ workspaceId: "ws", appUrl: "url" });
      void formbricks.setup({ environmentId: "env", appUrl: "url" });
      void formbricks.setup({
        workspaceId: "ws",
        appUrl: "url",
        prefetch: false,
      });
      void formbricks.setup({
        environmentId: "env",
        appUrl: "url",
        prefetch: true,
      });
      void formbricks.setup({
        workspaceId: "ws",
        appUrl: "url",
        // @ts-expect-error -- Prefetch accepts booleans, not string values.
        prefetch: "false",
      });
      void formbricks.track("event");
      void formbricks.setEmail("email");
      void formbricks.setAttribute("key", "value");
      void formbricks.setAttributes({ key: "value" });
      void formbricks.setLanguage("en");
      void formbricks.setUserId("user");
      void formbricks.logout();
      void formbricks.registerRouteChange();
      void formbricks.setEmbeddedData({ plan: "pro", pageType: null });
      void formbricks.clearEmbeddedData("plan");
      void formbricks.clearEmbeddedData();
    };

    expect(testTypeSafety).not.toThrow();
  });

  test("types the formbricks_setup_failed reason", () => {
    // Checked by the compiler only: never called, since the loader is mocked here.
    const subscribe = () => {
      formbricks.on("formbricks_setup_failed", (payload) => {
        expectTypeOf(payload.reason).toEqualTypeOf<
          | "error_state"
          | "missing_field"
          | "invalid_input"
          | "forbidden"
          | "network_error"
          | "unknown"
        >();
      });
    };

    expectTypeOf(subscribe).toBeFunction();
  });
});
