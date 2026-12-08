import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  test,
  vi,
} from "vitest";
import type { TFormbricksDebugEvent, TSetupConfig } from "../types/formbricks";

// We need to import the module after each reset
let setup: (config: TSetupConfig) => Promise<void>;
let callMethod: (method: string, ...args: unknown[]) => Promise<void>;
let on: typeof import("./load-formbricks").on;
let off: typeof import("./load-formbricks").off;
let setAppearance: typeof import("./load-formbricks").setAppearance;

// Mock the globalThis formbricks object
const mockFormbricks = {
  setup: vi.fn(),
  init: vi.fn(),
  track: vi.fn(),
  setEmail: vi.fn(),
  setAttribute: vi.fn(),
  setAttributes: vi.fn(),
  setLanguage: vi.fn(),
  setUserId: vi.fn(),
  setNonce: vi.fn(),
  logout: vi.fn(),
  registerRouteChange: vi.fn(),
};

const typedGlobalThis = globalThis as unknown as Record<string, unknown>;

// Helper functions to reduce nesting
const simulateScriptSuccess = (script: HTMLScriptElement) => {
  typedGlobalThis.formbricks = mockFormbricks;
  if (script.onload) {
    script.onload({} as Event);
  }
};

const simulateScriptError = (script: HTMLScriptElement) => {
  if (script.onerror) {
    (script.onerror as (event: Event) => void)({} as Event);
  }
};

const simulateSetupFailure = (script: HTMLScriptElement) => {
  (globalThis as unknown as Record<string, unknown>).formbricks = {
    setup: vi.fn().mockRejectedValue(new Error("Setup failed")),
  };
  if (script.onload) {
    script.onload({} as Event);
  }
};

const createSuccessfulScriptMock = () => {
  return (element: Node) => {
    const script = element as HTMLScriptElement;
    setTimeout(() => simulateScriptSuccess(script), 0);
    return element;
  };
};

const createErrorScriptMock = () => {
  return (element: Node) => {
    const script = element as HTMLScriptElement;
    setTimeout(() => simulateScriptError(script), 0);
    return element;
  };
};

const createTimeoutScriptMock = () => {
  return (element: Node) => {
    // Don't trigger onload to simulate timeout
    return element;
  };
};

const createSetupFailureMock = () => {
  return (element: Node) => {
    const script = element as HTMLScriptElement;
    setTimeout(() => simulateSetupFailure(script), 0);
    return element;
  };
};

const mockSetTimeoutImmediate = () => {
  const originalSetTimeout = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(
    // @ts-expect-error -- We want to mock the setTimeout function
    (callback: () => void) => {
      if (typeof callback === "function") {
        callback();
      }

      return 1;
    },
  );
  return originalSetTimeout;
};

const createConsoleErrorSpy = () => {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  return vi.spyOn(console, "error").mockImplementation(() => {});
};

const createConsoleWarnSpy = () => {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  return vi.spyOn(console, "warn").mockImplementation(() => {});
};

describe("load-formbricks", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    delete typedGlobalThis.formbricks;

    // Clean up any existing script tags
    const scripts = document.querySelectorAll('script[src*="formbricks"]');
    for (const script of scripts) {
      script.remove();
    }

    // Reset module-level variables by re-importing
    vi.resetModules();

    // Re-import the module to get fresh state
    const module = await import("./load-formbricks");
    setup = module.setup;
    callMethod = module.callMethod;
    on = module.on;
    off = module.off;
    setAppearance = module.setAppearance;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("setup", () => {
    describe("setup functionality", () => {
      test.each([
        { workspaceId: "ws123" },
        { environmentId: "env123" },
        { workspaceId: "ws123", environmentId: "env123" },
      ])("should preserve prefetch for setup with %j", async (identifier) => {
        typedGlobalThis.formbricks = mockFormbricks;

        // Each call must reach the loaded core with the exact caller preference,
        // including false; an omitted preference leaves the core's default intact.
        for (const prefetch of [false, true, undefined]) {
          const config = {
            ...identifier,
            appUrl: "https://app.formbricks.com/",
            prefetch,
          };

          await setup(config);

          const forwarded = mockFormbricks.setup.mock.lastCall?.[0];
          expect(forwarded).toStrictEqual({
            ...identifier,
            appUrl: "https://app.formbricks.com",
            ...(prefetch === undefined ? {} : { prefetch }),
          });
        }
      });

      test("should handle setup call with valid arguments", async () => {
        const setupArgs = {
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        };

        const mockAppendChild = vi
          .spyOn(document.head, "appendChild")
          .mockImplementation(createSuccessfulScriptMock());

        await setup(setupArgs);

        expect(mockAppendChild).toHaveBeenCalledWith(
          expect.objectContaining({
            src: `${setupArgs.appUrl}/js/sdk/web.umd.cjs`,
            type: "text/javascript",
            async: true,
          }),
        );
        expect(mockFormbricks.setup).toHaveBeenCalledWith(setupArgs);
      });

      test("should preserve prefetch false when loading the core script", async () => {
        const setupArgs = {
          appUrl: "https://app.formbricks.com",
          workspaceId: "ws123",
          prefetch: false,
        };

        const mockAppendChild = vi
          .spyOn(document.head, "appendChild")
          .mockImplementation(createSuccessfulScriptMock());

        await setup(setupArgs);

        expect(mockAppendChild).toHaveBeenCalledWith(
          expect.objectContaining({
            src: `${setupArgs.appUrl}/js/sdk/web.umd.cjs`,
            type: "text/javascript",
            async: true,
          }),
        );
        expect(mockFormbricks.setup).toHaveBeenCalledExactlyOnceWith(setupArgs);
      });

      test("should handle setup call with a trailing slash in the appUrl", async () => {
        const validAppUrl = "https://app.formbricks.com";
        const invalidAppUrl = "https://app.formbricks.com/";
        const environmentId = "env123";

        const invalidSetupArgs = {
          appUrl: invalidAppUrl,
          environmentId,
        };

        const validateSetupArgs = {
          appUrl: validAppUrl,
          environmentId,
        };

        const mockAppendChild = vi
          .spyOn(document.head, "appendChild")
          .mockImplementation(createSuccessfulScriptMock());

        await setup(invalidSetupArgs);

        expect(mockAppendChild).toHaveBeenCalledWith(
          expect.objectContaining({
            src: `${validAppUrl}/js/sdk/web.umd.cjs`,
            type: "text/javascript",
            async: true,
          }),
        );
        expect(mockFormbricks.setup).toHaveBeenCalledWith(validateSetupArgs);
      });

      test("should log error when appUrl is missing", async () => {
        const consoleSpy = createConsoleErrorSpy();

        await setup({
          appUrl: "",
          environmentId: "env123",
        });

        expect(consoleSpy).toHaveBeenCalledWith(
          "🧱 Formbricks - Error: appUrl is required",
        );
      });

      test("should log error when both workspaceId and environmentId are missing", async () => {
        const consoleSpy = createConsoleErrorSpy();

        await setup({
          appUrl: "https://app.formbricks.com",
          environmentId: "",
        });

        expect(consoleSpy).toHaveBeenCalledWith(
          "🧱 Formbricks - Error: workspaceId or environmentId is required",
        );
      });

      test("should handle setup call with workspaceId", async () => {
        const setupArgs = {
          appUrl: "https://app.formbricks.com",
          workspaceId: "ws123",
        };

        const mockAppendChild = vi
          .spyOn(document.head, "appendChild")
          .mockImplementation(createSuccessfulScriptMock());

        await setup(setupArgs);

        expect(mockAppendChild).toHaveBeenCalledWith(
          expect.objectContaining({
            src: `${setupArgs.appUrl}/js/sdk/web.umd.cjs`,
            type: "text/javascript",
            async: true,
          }),
        );
        expect(mockFormbricks.setup).toHaveBeenCalledWith(setupArgs);
      });

      test("should warn about deprecation when only environmentId is provided", async () => {
        const consoleWarnSpy = createConsoleWarnSpy();

        vi.spyOn(document.head, "appendChild").mockImplementation(
          createSuccessfulScriptMock(),
        );

        await setup({
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        });

        expect(consoleWarnSpy).toHaveBeenCalledWith(
          "🧱 Formbricks - Warning: environmentId is deprecated and will be removed in a future version. Please use workspaceId instead.",
        );
      });

      test("should not warn about deprecation when workspaceId is provided", async () => {
        const consoleWarnSpy = createConsoleWarnSpy();

        vi.spyOn(document.head, "appendChild").mockImplementation(
          createSuccessfulScriptMock(),
        );

        await setup({
          appUrl: "https://app.formbricks.com",
          workspaceId: "ws123",
          environmentId: "env123",
        });

        expect(consoleWarnSpy).not.toHaveBeenCalledWith(
          expect.stringContaining("environmentId is deprecated"),
        );
      });

      test("should pass both workspaceId and environmentId through when both provided", async () => {
        const setupArgs = {
          appUrl: "https://app.formbricks.com",
          workspaceId: "ws123",
          environmentId: "env123",
        };

        vi.spyOn(document.head, "appendChild").mockImplementation(
          createSuccessfulScriptMock(),
        );

        await setup(setupArgs);

        expect(mockFormbricks.setup).toHaveBeenCalledWith(setupArgs);
      });

      test("should not load script again if formbricks is already available", async () => {
        const setupArgs = {
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        };

        // Set formbricks as already available
        typedGlobalThis.formbricks = mockFormbricks;

        const appendChildSpy = vi.spyOn(document.head, "appendChild");

        await setup(setupArgs);

        expect(appendChildSpy).not.toHaveBeenCalled();
        expect(mockFormbricks.setup).toHaveBeenCalledWith(setupArgs);
      });
    });

    describe("error handling", () => {
      test("should handle script loading timeout", async () => {
        const consoleSpy = createConsoleErrorSpy();
        const setupArgs = {
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        };

        vi.spyOn(document.head, "appendChild").mockImplementation(
          createTimeoutScriptMock(),
        );

        const originalSetTimeout = mockSetTimeoutImmediate();

        await setup(setupArgs);

        expect(consoleSpy).toHaveBeenCalledWith(
          "🧱 Formbricks - Error: Failed to load Formbricks SDK",
        );

        // Restore setTimeout
        globalThis.setTimeout = originalSetTimeout;
      });

      test("should handle script loading error", async () => {
        const consoleSpy = createConsoleErrorSpy();
        const setupArgs = {
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        };

        vi.spyOn(document.head, "appendChild").mockImplementation(
          createErrorScriptMock(),
        );

        await setup(setupArgs);

        expect(consoleSpy).toHaveBeenCalledWith(
          "🧱 Formbricks - Error: Failed to load Formbricks SDK",
        );
      });

      test("should handle setup failure gracefully", async () => {
        const consoleSpy = createConsoleErrorSpy();
        const setupArgs = {
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        };

        vi.spyOn(document.head, "appendChild").mockImplementation(
          createSetupFailureMock(),
        );

        await setup(setupArgs);

        expect(consoleSpy).toHaveBeenCalledWith(
          "🧱 Formbricks - Error: setup failed",
          expect.any(Error),
        );
      });
    });

    describe("UMD detection fallback (polling)", () => {
      // These tests simulate the scenario where another script on the page
      // leaks `exports` or `module` into the global scope, causing the UMD
      // wrapper to route the factory result to `module.exports` instead of
      // `globalThis.formbricks`. The polling fallback should recover when
      // js-core's explicit `globalThis.formbricks = ...` assignment runs
      // shortly after.

      afterEach(() => {
        vi.useRealTimers();
      });

      test("should recover via polling when globalThis.formbricks is set after onload", async () => {
        vi.useFakeTimers();

        vi.spyOn(document.head, "appendChild").mockImplementation(
          (element: Node) => {
            const script = element as HTMLScriptElement;
            // onload fires but global is NOT set (UMD detection was fooled)
            setTimeout(() => {
              if (script.onload) {
                script.onload({} as Event);
              }
            }, 0);
            // js-core's explicit globalThis assignment runs shortly after
            setTimeout(() => {
              typedGlobalThis.formbricks = mockFormbricks;
            }, 25);
            return element;
          },
        );

        const setupPromise = setup({
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        });

        // Advance past onload (0ms) + delayed assignment (25ms) + poll cycle (30ms)
        await vi.advanceTimersByTimeAsync(100);

        await setupPromise;

        expect(mockFormbricks.setup).toHaveBeenCalledWith({
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        });
      });

      test("should fail when globalThis.formbricks is never set after onload", async () => {
        vi.useFakeTimers();
        const consoleSpy = createConsoleErrorSpy();

        vi.spyOn(document.head, "appendChild").mockImplementation(
          (element: Node) => {
            const script = element as HTMLScriptElement;
            // onload fires but global is never set
            setTimeout(() => {
              if (script.onload) {
                script.onload({} as Event);
              }
            }, 0);
            return element;
          },
        );

        const setupPromise = setup({
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        });

        // Per script (web shell, then the old URL): onload (0ms) + 50 poll attempts (50 * 10ms)
        await vi.advanceTimersByTimeAsync(1_200);

        await setupPromise;

        expect(consoleSpy).toHaveBeenCalledWith(
          "🧱 Formbricks - Error: Failed to load Formbricks SDK",
        );
        expect(mockFormbricks.setup).not.toHaveBeenCalled();
      });
    });

    describe("concurrent setup calls", () => {
      test("should warn if setup is called while already initializing", async () => {
        const warnSpy = createConsoleWarnSpy();

        const pending: HTMLScriptElement[] = [];
        vi.spyOn(document.head, "appendChild").mockImplementation(
          (element: Node) => {
            // Don't resolve — keep initializing
            pending.push(element as HTMLScriptElement);
            return element;
          },
        );

        // Start setup (will hang because onload never fires)
        const firstSetup = setup({
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        });

        // Call setup again while first is still running
        await setup({
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        });

        expect(warnSpy).toHaveBeenCalledWith(
          "🧱 Formbricks - Warning: Formbricks is already initializing.",
        );

        // Settle the first setup so its loader stops listening before the next test: fail the
        // pending web shell script, and the fallback script it appends next.
        createConsoleErrorSpy();
        vi.spyOn(document.head, "appendChild").mockImplementation(
          createErrorScriptMock(),
        );
        for (const script of pending) {
          (script.onerror as (event: Event) => void)({} as Event);
        }
        await firstSetup;
      });
    });
  });

  describe("callMethod", () => {
    describe("method queueing", () => {
      test("should queue non-setup methods when not initialized", async () => {
        const consoleSpy = createConsoleWarnSpy();

        await callMethod("track", "test-event");

        expect(consoleSpy).toHaveBeenCalledWith(
          "🧱 Formbricks - Warning: Formbricks not initialized. This method will be queued and executed after initialization.",
        );
      });

      test("should flush queued methods after setup", async () => {
        const warnSpy = createConsoleWarnSpy();
        await callMethod("track", "queued-event");
        expect(warnSpy).toHaveBeenCalled();
        vi.spyOn(document.head, "appendChild").mockImplementation(
          createSuccessfulScriptMock(),
        );
        await setup({
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        });
        expect(mockFormbricks.track).toHaveBeenCalledWith("queued-event");
      });

      test("should flush multiple queued methods in order after setup", async () => {
        createConsoleWarnSpy();
        const callOrder: string[] = [];
        mockFormbricks.setEmail.mockImplementation(() => {
          callOrder.push("setEmail");
        });
        mockFormbricks.track.mockImplementation(() => {
          callOrder.push("track");
        });

        await callMethod("setEmail", "test@example.com");
        await callMethod("track", "queued-event");

        vi.spyOn(document.head, "appendChild").mockImplementation(
          createSuccessfulScriptMock(),
        );
        await setup({
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        });

        expect(mockFormbricks.setEmail).toHaveBeenCalledWith(
          "test@example.com",
        );
        expect(mockFormbricks.track).toHaveBeenCalledWith("queued-event");
        expect(callOrder).toEqual(["setEmail", "track"]);
      });
    });

    describe("after initialization", () => {
      test("should execute methods directly after successful setup", async () => {
        const setupArgs = {
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        };

        vi.spyOn(document.head, "appendChild").mockImplementation(
          createSuccessfulScriptMock(),
        );

        // First, set up the SDK
        await setup(setupArgs);

        // Now test that subsequent calls execute directly
        await callMethod("track", "test-event");

        expect(mockFormbricks.setup).toHaveBeenCalledWith(setupArgs);
        expect(mockFormbricks.track).toHaveBeenCalledWith("test-event");
      });

      test("should log an error instead of throwing when the loaded SDK lacks the method", async () => {
        const errorSpy = createConsoleErrorSpy();
        vi.spyOn(document.head, "appendChild").mockImplementation(
          createSuccessfulScriptMock(),
        );
        await setup({
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        });

        // mockFormbricks has no setEmbeddedData: the shape of a wrapper newer than the server's SDK
        await expect(
          callMethod("setEmbeddedData", { plan: "pro" }),
        ).resolves.toBeUndefined();

        expect(errorSpy).toHaveBeenCalledWith(
          expect.stringContaining("Method setEmbeddedData does not exist"),
        );
      });

      test("should pass multiple arguments to methods", async () => {
        vi.spyOn(document.head, "appendChild").mockImplementation(
          createSuccessfulScriptMock(),
        );

        await setup({
          appUrl: "https://app.formbricks.com",
          environmentId: "env123",
        });

        await callMethod("setAttribute", "key", "value");

        expect(mockFormbricks.setAttribute).toHaveBeenCalledWith(
          "key",
          "value",
        );
      });
    });
  });
  describe("on / off subscriptions", () => {
    // An instance whose setup() emits formbricks_setup_successful to whatever was registered on it
    // beforehand — the ordering the wrapper must preserve.
    const createEmittingInstance = () => {
      const registry = new Map<string, Set<(payload: unknown) => void>>();
      const instance = {
        ...mockFormbricks,
        on: vi.fn((event: string, handler: (payload: unknown) => void) => {
          const handlers =
            registry.get(event) ?? new Set<(payload: unknown) => void>();
          handlers.add(handler);
          registry.set(event, handlers);
          return () => handlers.delete(handler);
        }),
        off: vi.fn((event: string, handler: (payload: unknown) => void) => {
          registry.get(event)?.delete(handler);
        }),
        setup: vi.fn(() => {
          registry.get("formbricks_setup_successful")?.forEach((handler) => {
            handler({ workspaceId: "ws_1" });
          });
          return Promise.resolve();
        }),
      };
      return instance;
    };

    const runSetupWith = async (instance: Record<string, unknown>) => {
      vi.spyOn(document.head, "appendChild").mockImplementation(
        (element: Node) => {
          const script = element as HTMLScriptElement;
          setTimeout(() => {
            typedGlobalThis.formbricks = instance;
            if (script.onload) script.onload({} as Event);
          }, 0);
          return element;
        },
      );
      await setup({
        appUrl: "https://app.formbricks.com",
        workspaceId: "ws_1",
      });
    };

    test("subscriptions made before setup are forwarded to the SDK before setup runs", async () => {
      const instance = createEmittingInstance();
      const handler = vi.fn();

      on("formbricks_setup_successful", handler);
      await runSetupWith(instance);

      // The whole point: setup_successful fired during setup() and the handler heard it.
      expect(handler).toHaveBeenCalledWith({ workspaceId: "ws_1" });
      // And mechanically: on() reached the instance before setup() did.
      const onOrder = instance.on.mock.invocationCallOrder[0];
      const setupOrder = instance.setup.mock.invocationCallOrder[0];
      expect(onOrder).toBeLessThan(setupOrder);
    });

    test("an unsubscribe taken before load prevents the subscription from ever reaching the SDK", async () => {
      const instance = createEmittingInstance();
      const handler = vi.fn();

      const unsubscribe = on("formbricks_setup_successful", handler);
      unsubscribe();
      await runSetupWith(instance);

      expect(instance.on).not.toHaveBeenCalled();
      expect(handler).not.toHaveBeenCalled();
    });

    test("off() before load removes a pending subscription", async () => {
      const instance = createEmittingInstance();
      const handler = vi.fn();

      on("formbricks_survey_shown", handler);
      off("formbricks_survey_shown", handler);
      await runSetupWith(instance);

      expect(instance.on).not.toHaveBeenCalled();
    });

    test("an unsubscribe taken before load still works after the subscription was forwarded", async () => {
      const instance = createEmittingInstance();
      const handler = vi.fn();

      const unsubscribe = on("formbricks_survey_shown", handler);
      await runSetupWith(instance);
      unsubscribe();

      expect(instance.off).toHaveBeenCalledWith(
        "formbricks_survey_shown",
        handler,
      );
    });

    test("after setup, on() and off() pass straight through to the SDK", async () => {
      const instance = createEmittingInstance();
      await runSetupWith(instance);

      const handler = vi.fn();
      on("formbricks_survey_closed", handler);
      expect(instance.on).toHaveBeenCalledWith(
        "formbricks_survey_closed",
        handler,
      );

      off("formbricks_survey_closed", handler);
      expect(instance.off).toHaveBeenCalledWith(
        "formbricks_survey_closed",
        handler,
      );
    });

    // Debug mode's event. The wrapper forwards it like any other; the SDK decides when it fires.
    test("formbricks_debug passes through to the SDK, with its own payload type", async () => {
      const instance = createEmittingInstance();
      await runSetupWith(instance);

      const handler = vi.fn((event: TFormbricksDebugEvent) => {
        expectTypeOf(event.type).toEqualTypeOf<"survey" | "visit">();
        expectTypeOf(event.at).toEqualTypeOf<number>();
      });
      on("formbricks_debug", handler);

      expect(instance.on).toHaveBeenCalledWith("formbricks_debug", handler);
    });

    test("an older self-hosted SDK without events warns instead of crashing", async () => {
      const consoleWarnSpy = createConsoleWarnSpy();
      const legacyInstance = { ...mockFormbricks }; // no on/off
      const handler = vi.fn();

      on("formbricks_setup_successful", handler);

      await expect(runSetupWith(legacyInstance)).resolves.toBeUndefined();
      expect(handler).not.toHaveBeenCalled();
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining("does not support events"),
      );

      // And a post-setup on() against the legacy instance is a safe no-op.
      const unsubscribe = on("formbricks_survey_shown", vi.fn());
      expect(() => unsubscribe()).not.toThrow();
    });
  });

  describe("appearance", () => {
    const setupArgs = {
      workspaceId: "ws123",
      appUrl: "https://app.formbricks.com",
    };

    test("should forward appearance from the setup config to the SDK", async () => {
      vi.spyOn(document.head, "appendChild").mockImplementation(
        createSuccessfulScriptMock(),
      );

      await setup({ ...setupArgs, appearance: "dark" });

      expect(mockFormbricks.setup).toHaveBeenCalledWith({
        ...setupArgs,
        appearance: "dark",
      });
    });

    test("should apply a setAppearance made before load ahead of setup", async () => {
      const calls: string[] = [];
      const sdkSetAppearance = vi.fn(() => {
        calls.push("setAppearance");
      });
      mockFormbricks.setup.mockImplementation(() => {
        calls.push("setup");
      });
      Object.assign(mockFormbricks, { setAppearance: sdkSetAppearance });
      vi.spyOn(document.head, "appendChild").mockImplementation(
        createSuccessfulScriptMock(),
      );

      await setAppearance("system");
      await setup(setupArgs);

      expect(sdkSetAppearance).toHaveBeenCalledWith("system");
      expect(calls).toEqual(["setAppearance", "setup"]);
      delete (mockFormbricks as Record<string, unknown>).setAppearance;
      mockFormbricks.setup.mockReset();
    });

    test("should call the SDK directly once setup has run", async () => {
      const sdkSetAppearance = vi.fn();
      Object.assign(mockFormbricks, { setAppearance: sdkSetAppearance });
      vi.spyOn(document.head, "appendChild").mockImplementation(
        createSuccessfulScriptMock(),
      );

      await setup(setupArgs);
      await setAppearance("dark");

      expect(sdkSetAppearance).toHaveBeenCalledTimes(1);
      expect(sdkSetAppearance).toHaveBeenCalledWith("dark");
      delete (mockFormbricks as Record<string, unknown>).setAppearance;
    });

    test("should log instead of throwing when the SDK predates setAppearance", async () => {
      const consoleSpy = createConsoleErrorSpy();
      vi.spyOn(document.head, "appendChild").mockImplementation(
        createSuccessfulScriptMock(),
      );

      await setAppearance("dark");
      await setup(setupArgs);

      expect(consoleSpy).toHaveBeenCalledWith(
        "🧱 Formbricks - Error: Method setAppearance does not exist on formbricks",
      );
      expect(mockFormbricks.setup).toHaveBeenCalledWith(setupArgs);
    });
  });

  // The JS loader tries the web shell first and falls back to the old JS Core URL once
  // (ENG-7739). Each test routes the appended script by URL, so it can fail one and load the other.
  describe("web shell with the old JS Core as fallback", () => {
    const appUrl = "https://app.formbricks.com";
    const webShellUrl = `${appUrl}/js/sdk/web.umd.cjs`;
    const oldCoreUrl = `${appUrl}/js/formbricks.umd.cjs`;

    type TScriptOutcome =
      | "loads"
      | "load-error"
      | "csp-block"
      | "never-answers"
      | "loads-without-global";

    const routeScripts = (outcomes: Record<string, TScriptOutcome>) => {
      const appended: string[] = [];
      vi.spyOn(document.head, "appendChild").mockImplementation(
        (element: Node) => {
          const script = element as HTMLScriptElement;
          appended.push(script.src);
          const outcome = outcomes[script.src] ?? "load-error";
          setTimeout(() => {
            if (outcome === "loads") {
              typedGlobalThis.formbricks = mockFormbricks;
              script.onload?.({} as Event);
            } else if (outcome === "loads-without-global") {
              script.onload?.({} as Event);
            } else if (outcome === "load-error") {
              (script.onerror as (event: Event) => void)({} as Event);
            } else if (outcome === "csp-block") {
              // Only the CSP signal, no error event: the loader must react to the violation itself.
              const violation = Object.assign(
                new Event("securitypolicyviolation"),
                { blockedURI: script.src, disposition: "enforce" },
              );
              document.dispatchEvent(violation);
            }
          }, 0);
          return element;
        },
      );
      return appended;
    };

    afterEach(() => {
      vi.useRealTimers();
      globalThis.history.replaceState(null, "", "/");
      sessionStorage.clear();
    });

    test("loads the web shell and never the old URL when the web shell works", async () => {
      globalThis.history.replaceState(null, "", "/?formbricksDebug=true");
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      const appended = routeScripts({ [webShellUrl]: "loads" });

      await setup({ appUrl, workspaceId: "ws123" });

      expect(appended).toEqual([webShellUrl]);
      expect(mockFormbricks.setup).toHaveBeenCalledWith({
        appUrl,
        workspaceId: "ws123",
      });
      expect(infoSpy).toHaveBeenCalledWith(
        `🧱 Formbricks - Loaded ${webShellUrl}`,
      );
    });

    test.each([
      ["a load error", "load-error"],
      ["a CSP block", "csp-block"],
    ] as const)("falls back to the old URL after %s", async (_, outcome) => {
      globalThis.history.replaceState(null, "", "/?formbricksDebug=true");
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      const appended = routeScripts({
        [webShellUrl]: outcome,
        [oldCoreUrl]: "loads",
      });

      await setup({ appUrl, workspaceId: "ws123" });

      expect(appended).toEqual([webShellUrl, oldCoreUrl]);
      expect(mockFormbricks.setup).toHaveBeenCalledTimes(1);
      expect(infoSpy).toHaveBeenCalledWith(
        expect.stringContaining(`loaded ${oldCoreUrl} instead`),
      );
    });

    test("outside debug mode, which file loaded is not logged", async () => {
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      routeScripts({ [webShellUrl]: "load-error", [oldCoreUrl]: "loads" });

      await setup({ appUrl, workspaceId: "ws123" });

      expect(mockFormbricks.setup).toHaveBeenCalledTimes(1);
      expect(infoSpy).not.toHaveBeenCalled();
    });

    test("debug mode kept for the tab in sessionStorage logs which file loaded", async () => {
      sessionStorage.setItem("formbricks-debug", "true");
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      routeScripts({ [webShellUrl]: "loads" });

      await setup({ appUrl, workspaceId: "ws123" });

      expect(infoSpy).toHaveBeenCalledWith(
        `🧱 Formbricks - Loaded ${webShellUrl}`,
      );
    });

    test("falls back to the old URL when the web shell does not answer within 10 s", async () => {
      vi.useFakeTimers();
      vi.spyOn(console, "info").mockImplementation(() => {});
      const appended = routeScripts({
        [webShellUrl]: "never-answers",
        [oldCoreUrl]: "loads",
      });

      const setupPromise = setup({ appUrl, workspaceId: "ws123" });
      await vi.advanceTimersByTimeAsync(9_999);
      expect(appended).toEqual([webShellUrl]);

      await vi.advanceTimersByTimeAsync(10);
      await setupPromise;

      expect(appended).toEqual([webShellUrl, oldCoreUrl]);
      expect(mockFormbricks.setup).toHaveBeenCalledTimes(1);
    });

    test("falls back to the old URL when the web shell loads but sets no window.formbricks", async () => {
      vi.useFakeTimers();
      vi.spyOn(console, "info").mockImplementation(() => {});
      const appended = routeScripts({
        [webShellUrl]: "loads-without-global",
        [oldCoreUrl]: "loads",
      });

      const setupPromise = setup({ appUrl, workspaceId: "ws123" });
      await vi.advanceTimersByTimeAsync(1_000);
      await setupPromise;

      expect(appended).toEqual([webShellUrl, oldCoreUrl]);
      expect(mockFormbricks.setup).toHaveBeenCalledTimes(1);
    });

    test("tries the old URL only once and reports the failure when both fail", async () => {
      const errorSpy = createConsoleErrorSpy();
      const appended = routeScripts({
        [webShellUrl]: "load-error",
        [oldCoreUrl]: "load-error",
      });

      await setup({ appUrl, workspaceId: "ws123" });

      expect(appended).toEqual([webShellUrl, oldCoreUrl]);
      expect(errorSpy).toHaveBeenCalledWith(
        "🧱 Formbricks - Error: Failed to load Formbricks SDK",
      );
      expect(mockFormbricks.setup).not.toHaveBeenCalled();
    });

    test.each([
      ["the web shell", { [webShellUrl]: "loads" }],
      ["the fallback", { [webShellUrl]: "load-error", [oldCoreUrl]: "loads" }],
    ] as const)("replays the pre-load queue exactly once through %s", async (_, outcomes) => {
      createConsoleWarnSpy();
      vi.spyOn(console, "info").mockImplementation(() => {});
      await callMethod("setNonce", "nonce-123");
      await callMethod("track", "queued-event");
      routeScripts(outcomes);

      await setup({ appUrl, workspaceId: "ws123" });
      await setup({ appUrl, workspaceId: "ws123" });

      expect(mockFormbricks.setNonce).toHaveBeenCalledTimes(1);
      expect(mockFormbricks.setNonce).toHaveBeenCalledWith("nonce-123");
      expect(mockFormbricks.track).toHaveBeenCalledTimes(1);
      expect(mockFormbricks.track).toHaveBeenCalledWith("queued-event");
    });
  });
});
