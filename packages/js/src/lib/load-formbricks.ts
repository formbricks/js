import type {
  TAppearance,
  TFormbricks,
  TFormbricksEventName,
  TFormbricksEventPayloads,
  TSetupConfig,
} from "../types/formbricks";

type Result<T, E = Error> = { ok: true; data: T } | { ok: false; error: E };

let coreInstance: TFormbricks | null = null;
let isInitializing = false;
const queue: { method: string; args: unknown[] }[] = [];

/**
 * The latest `setAppearance()` made before the SDK script loaded. js-core applies appearance
 * outside its command queue and before setup, so this is handed over right after the script loads,
 * before `setup()` runs — queuing it behind setup would show a survey triggered during setup in the
 * wrong theme first.
 */
let pendingAppearance: TAppearance | undefined;

/**
 * Subscriptions made before the SDK script has loaded. Unlike the method queue below, these are
 * forwarded to the SDK BEFORE `setup()` runs — a `formbricks_setup_successful` handler queued
 * behind setup would always register too late to hear it. Entries stay in the array so the
 * unsubscribe closures handed back by `on()` keep working across the load boundary: `target`
 * records where a subscription was forwarded, `removed` marks ones taken back while still pending.
 */
interface TPendingSubscription {
  event: TFormbricksEventName;
  handler: (payload: unknown) => void;
  target: TFormbricks | null;
  removed: boolean;
}
const subscriptions: TPendingSubscription[] = [];

/**
 * A self-hosted instance can serve an older js-core that predates events — feature-detect instead
 * of crashing, so the rest of the SDK keeps working against it.
 */
const supportsEvents = (instance: TFormbricks): boolean => {
  if (typeof instance.on === "function" && typeof instance.off === "function") {
    return true;
  }
  console.warn(
    "🧱 Formbricks - Warning: this Formbricks instance does not support events yet (formbricks.on). Update your self-hosted Formbricks to use event subscriptions.",
  );
  return false;
};

const flushSubscriptionsTo = (instance: TFormbricks): void => {
  if (subscriptions.length > 0 && !supportsEvents(instance)) return;
  for (const entry of subscriptions) {
    if (entry.removed || entry.target) continue;
    instance.on(entry.event, entry.handler);
    entry.target = instance;
  }
};

export const on = <E extends TFormbricksEventName>(
  event: E,
  handler: (payload: TFormbricksEventPayloads[E]) => void,
): (() => void) => {
  if (coreInstance) {
    if (!supportsEvents(coreInstance)) {
      return () => undefined;
    }
    return coreInstance.on(event, handler);
  }

  const entry: TPendingSubscription = {
    event,
    handler: handler as (payload: unknown) => void,
    target: null,
    removed: false,
  };
  subscriptions.push(entry);

  return () => {
    entry.removed = true;
    entry.target?.off(event, handler);
  };
};

export const off = <E extends TFormbricksEventName>(
  event: E,
  handler: (payload: TFormbricksEventPayloads[E]) => void,
): void => {
  for (const entry of subscriptions) {
    if (
      entry.event === event &&
      entry.handler === (handler as (payload: unknown) => void) &&
      !entry.removed
    ) {
      entry.removed = true;
      entry.target?.off(event, handler);
    }
  }

  // Subscriptions made after load went straight to the SDK and are not in the array above.
  if (coreInstance && typeof coreInstance.off === "function") {
    coreInstance.off(event, handler);
  }
};

const loadScript = (scriptSrc: string): Promise<Result<void>> => {
  // Remove any previously appended script to prevent duplicates on retry
  const existingScript = document.querySelector(`script[src="${scriptSrc}"]`);
  if (existingScript) {
    existingScript.remove();
  }

  const script = document.createElement("script");
  script.type = "text/javascript";
  script.src = scriptSrc;
  script.async = true;

  const loadPromise = new Promise<Result<void>>((resolve) => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    // Browsers also fire `error` on a CSP-blocked script; the violation event is the direct signal.
    const onCspViolation = (event: SecurityPolicyViolationEvent): void => {
      if (event.blockedURI === scriptSrc && event.disposition !== "report") {
        finish({
          ok: false,
          error: new Error("Formbricks SDK blocked by Content Security Policy"),
        });
      }
    };

    const finish = (result: Result<void>): void => {
      clearTimeout(timeoutId);
      document.removeEventListener("securitypolicyviolation", onCspViolation);
      script.onload = null;
      script.onerror = null;
      resolve(result);
    };

    timeoutId = setTimeout(() => {
      finish({
        ok: false,
        error: new Error("Formbricks SDK loading timed out"),
      });
    }, 10000);

    document.addEventListener("securitypolicyviolation", onCspViolation);

    script.onload = () => {
      clearTimeout(timeoutId);

      // UMD should set globalThis.formbricks synchronously on execution.
      // Poll briefly as a fallback in case UMD environment detection was
      // fooled (e.g. a leaked `exports` global) and the assignment was
      // routed to module.exports instead of globalThis.
      if ((globalThis as unknown as Record<string, unknown>).formbricks) {
        finish({ ok: true, data: undefined });
        return;
      }

      let attempts = 0;
      const poll = setInterval(() => {
        if ((globalThis as unknown as Record<string, unknown>).formbricks) {
          clearInterval(poll);
          finish({ ok: true, data: undefined });
        } else if (++attempts >= 50) {
          clearInterval(poll);
          finish({
            ok: false,
            error: new Error(
              "Formbricks SDK loaded but not available on globalThis",
            ),
          });
        }
      }, 10);
    };

    script.onerror = () => {
      finish({
        ok: false,
        error: new Error("Failed to load Formbricks SDK"),
      });
    };
  });

  // Register handlers above BEFORE appending to DOM so that a cached
  // script whose onload fires on the next microtask is always caught.
  document.head.appendChild(script);
  return loadPromise;
};

/**
 * Debug mode as the loaded script reads it: `?formbricksDebug=true`, kept for the tab in sessionStorage.
 * Read only here; the loaded script owns the stored flag.
 */
const isDebugMode = (): boolean => {
  const { search } = globalThis.location;
  if (search.includes("formbricksDebug=true")) return true;
  if (search.includes("formbricksDebug=false")) return false;
  try {
    return sessionStorage.getItem("formbricks-debug") === "true";
  } catch {
    return false;
  }
};

/**
 * Loads the web shell (`/js/sdk/web.umd.cjs`, served from Formbricks 6.3). If it fails (load error,
 * CSP block, timeout, or no `window.formbricks`), loads the old JS Core (`/js/formbricks.umd.cjs`)
 * once instead, for servers older than 6.3 and for sites whose CSP allows only the old path.
 */
const loadFormbricksSDK = async (appUrl: string): Promise<Result<void>> => {
  if ((globalThis as unknown as Record<string, unknown>).formbricks) {
    return { ok: true, data: undefined };
  }

  const webShellSrc = `${appUrl}/js/sdk/web.umd.cjs`;
  const webShellResult = await loadScript(webShellSrc);
  // Which file loaded is logged in debug mode only: the scripts it loads log errors only otherwise.
  if (webShellResult.ok) {
    if (isDebugMode()) console.info(`🧱 Formbricks - Loaded ${webShellSrc}`);
    return webShellResult;
  }

  const oldCoreSrc = `${appUrl}/js/formbricks.umd.cjs`;
  const oldCoreResult = await loadScript(oldCoreSrc);
  if (oldCoreResult.ok && isDebugMode()) {
    console.info(
      `🧱 Formbricks - Could not load ${webShellSrc} (${webShellResult.error.message}), loaded ${oldCoreSrc} instead`,
    );
  }
  return oldCoreResult;
};

const validateSetupArgs = (config: TSetupConfig): TSetupConfig | null => {
  const { appUrl, environmentId, workspaceId, appearance, prefetch } = config;

  if (!appUrl) {
    console.error("🧱 Formbricks - Error: appUrl is required");
    return null;
  }

  if (!workspaceId && !environmentId) {
    console.error(
      "🧱 Formbricks - Error: workspaceId or environmentId is required",
    );
    return null;
  }

  if (environmentId && !workspaceId) {
    console.warn(
      "🧱 Formbricks - Warning: environmentId is deprecated and will be removed in a future version. Please use workspaceId instead.",
    );
  }

  // Removing trailing slash
  const appUrlWithoutTrailingSlash = appUrl.endsWith("/")
    ? appUrl.slice(0, -1)
    : appUrl;

  // Only forwarded when set, so setup() calls without it reach the SDK exactly as before.
  const appearanceArg = appearance === undefined ? {} : { appearance };
  const prefetchArg = prefetch === undefined ? {} : { prefetch };

  if (workspaceId) {
    return {
      appUrl: appUrlWithoutTrailingSlash,
      workspaceId,
      ...(environmentId ? { environmentId } : {}),
      ...appearanceArg,
      ...prefetchArg,
    };
  }

  return {
    appUrl: appUrlWithoutTrailingSlash,
    environmentId: environmentId as string,
    ...appearanceArg,
    ...prefetchArg,
  };
};

const processQueue = (): void => {
  while (queue.length > 0) {
    const entry = queue.shift();
    // Should never happen as we check for length above
    if (!entry) break;
    if (!coreInstance) break;

    if (
      typeof coreInstance[entry.method as keyof typeof coreInstance] !==
      "function"
    ) {
      console.error(
        `🧱 Formbricks - Error: Method ${entry.method} does not exist on formbricks`,
      );
      continue;
    }

    // @ts-expect-error -- Required for dynamic function calls
    (coreInstance[entry.method as keyof typeof coreInstance] as unknown)(
      ...entry.args,
    );
  }
};

const applyPendingAppearanceTo = (instance: TFormbricks): void => {
  if (pendingAppearance === undefined) return;
  const appearance = pendingAppearance;
  pendingAppearance = undefined;
  if (typeof instance.setAppearance !== "function") {
    console.error(
      "🧱 Formbricks - Error: Method setAppearance does not exist on formbricks",
    );
    return;
  }
  void instance.setAppearance(appearance);
};

export const setAppearance = async (appearance: TAppearance): Promise<void> => {
  if (coreInstance) {
    await callMethod("setAppearance", appearance);
    return;
  }
  pendingAppearance = appearance;
};

export const setup = async (config: TSetupConfig): Promise<void> => {
  if (isInitializing) {
    console.warn(
      "🧱 Formbricks - Warning: Formbricks is already initializing.",
    );
    return;
  }

  const validatedArgs = validateSetupArgs(config);
  if (!validatedArgs) return;

  isInitializing = true;
  try {
    const loadResult = await loadFormbricksSDK(validatedArgs.appUrl);
    const instance = (globalThis as unknown as Record<string, unknown>)
      .formbricks as TFormbricks | undefined;

    if (!loadResult.ok || !instance) {
      console.error("🧱 Formbricks - Error: Failed to load Formbricks SDK");
      return;
    }

    // Before setup on purpose: subscriptions must be listening when setup emits
    // formbricks_setup_successful. The method queue stays after setup — those calls need a
    // set-up SDK, subscriptions need the opposite order.
    flushSubscriptionsTo(instance);
    applyPendingAppearanceTo(instance);
    await instance.setup({ ...validatedArgs });
    coreInstance = instance;
    processQueue();
  } catch (err) {
    coreInstance = null;
    console.error("🧱 Formbricks - Error: setup failed", err);
  } finally {
    isInitializing = false;
  }
};

export const callMethod = async (
  method: string,
  ...args: unknown[]
): Promise<void> => {
  if (coreInstance) {
    // Same guard as processQueue: a wrapper newer than the server's SDK would otherwise surface a
    // bare TypeError from inside this file instead of naming the missing method.
    if (
      typeof coreInstance[method as keyof typeof coreInstance] !== "function"
    ) {
      console.error(
        `🧱 Formbricks - Error: Method ${method} does not exist on formbricks`,
      );
      return;
    }
    // @ts-expect-error -- Required for dynamic function calls
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    await coreInstance[method](...args);
  } else {
    console.warn(
      "🧱 Formbricks - Warning: Formbricks not initialized. This method will be queued and executed after initialization.",
    );
    queue.push({ method, args });
  }
};
