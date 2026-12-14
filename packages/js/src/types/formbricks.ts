/**
 * What each Formbricks event carries. Kept in sync with SDK Core's `TFormbricksEventPayloads`
 * (packages/sdk-core/src/lib/common/events.ts in the formbricks monorepo) — the wrapper has no
 * dependency on it, so the contract is declared on both sides.
 */
export interface TFormbricksEventPayloads {
  formbricks_setup_successful: { workspaceId: string };
  /**
   * `setup()` ended with the SDK not set up. Sent by Formbricks 6.3 and later. When the instance has
   * saved data from an earlier visit, a `network_error` is retried every 60 seconds and a later success
   * sends `formbricks_setup_successful`.
   */
  formbricks_setup_failed: {
    reason:
      | "error_state"
      | "missing_field"
      | "invalid_input"
      | "forbidden"
      | "network_error"
      | "unknown";
  };
  formbricks_action_tracked: { action: string };
  formbricks_survey_shown: { surveyId: string };
  formbricks_response_submitted: {
    surveyId: string;
    responseId?: string;
    finished: boolean;
  };
  formbricks_survey_closed: { surveyId: string };
  /**
   * Debug mode only (`?formbricksDebug=true`): why each survey on a fired trigger did or did not
   * show, with every show condition's result, and the visitor's visit. A new subscriber first gets
   * what already happened on the page. Never pushed to the GTM dataLayer. Instances without show
   * conditions never send it.
   */
  formbricks_debug: TFormbricksDebugEvent;
}

export type TFormbricksEventName = keyof TFormbricksEventPayloads;

/**
 * The `formbricks_debug` payload. Typed loosely on purpose: its shape may change between versions,
 * so read it to debug, not to build on. `type` tells a survey decision from a visit update.
 */
export interface TFormbricksDebugEvent {
  type: "survey" | "visit";
  /** When it happened, in milliseconds since the Unix epoch. */
  at: number;
  [key: string]: unknown;
}

/**
 * How surveys render. Mirrors js-core's `TAppearance` (packages/js-core/src/lib/common/appearance.ts
 * in the formbricks monorepo). "system" follows the browser's color scheme.
 */
export type TAppearance = "light" | "dark" | "system";

/**
 * What `setEmbeddedData` accepts. Mirrors js-core's `TEmbeddedDataInput`
 * (packages/js-core/src/lib/survey/embedded-data.ts in the formbricks monorepo): `null` removes a
 * key, `undefined` is skipped.
 */
export type TEmbeddedDataInput = Record<
  string,
  string | number | boolean | Date | null | undefined
>;

export interface TFormbricks {
  /**
   * @description Initializes the Formbricks SDK.
   * @param setupConfig - The configuration for the Formbricks SDK.
   */
  setup: (setupConfig: TSetupConfig) => Promise<void>;

  /**
   * @description Sets the email of the user.
   * @param email - The email of the user.
   */
  setEmail: (email: string) => Promise<void>;

  /**
   * @description Sets an attribute of the user.
   * @param key - The key of the attribute.
   * @param value - The value of the attribute.
   */
  setAttribute: (key: string, value: string) => Promise<void>;

  /**
   * @description Sets multiple attributes of the user.
   * @param attributes - The attributes to set.
   */
  setAttributes: (attributes: Record<string, string>) => Promise<void>;

  /**
   * @description Sets the language of the user.
   * @param language - The language of the user.
   */
  setLanguage: (language: string) => Promise<void>;

  /**
   * @description Sets the user ID.
   * @param userId - The user ID to set.
   */
  setUserId: (userId: string) => Promise<void>;

  /**
   * @description Sets the CSP nonce for inline styles
   * @param nonce - The CSP nonce value (without 'nonce-' prefix), or undefined to clear
   */
  setNonce: (nonce: string | undefined) => Promise<void>;

  /**
   * @description Sets how surveys render: "light" (default), "dark", or "system" to follow the
   * browser. Works before setup() too, and an open survey switches in place. Needs Formbricks 6.1
   * or later; older instances log an error and keep rendering light.
   * @param appearance - "light" | "dark" | "system"
   */
  setAppearance: (appearance: TAppearance) => Promise<void>;

  /**
   * @description Tracks an event.
   * @param code - The code of the event.
   * @param properties - The properties of the event.
   */
  track: (
    code: string,
    properties?: {
      hiddenFields: Record<string | number, string | number | string[]>;
    },
  ) => Promise<void>;

  /**
   * @description Logs out the user
   */
  logout: () => Promise<void>;

  /**
   * @description Registers a route change.
   */
  registerRouteChange: () => Promise<void>;
  /**
   * @description Attaches Embedded Data to future responses without tying it to a trigger. Merges
   * into the SDK's in-memory bag: last write wins per key, `null` removes a key, `undefined` is
   * skipped. Values land only on fields the survey declares as ingested Embedded Data.
   * @param data - The keys to set or remove.
   */
  setEmbeddedData: (data: TEmbeddedDataInput) => Promise<void>;
  /**
   * @description Removes one Embedded Data key, or clears the whole bag when called with no
   * argument. Only a literal zero-argument call clears everything.
   * @param key - The key to remove.
   */
  clearEmbeddedData: (...args: [] | [key: string]) => Promise<void>;

  /**
   * @description Subscribes to a Formbricks event. Safe to call before setup(); subscriptions made
   * early are forwarded to the SDK before setup runs, so `formbricks_setup_successful` is caught.
   * @param event - Full event name, e.g. "formbricks_survey_shown".
   * @param handler - Called with that event's payload.
   * @returns A function that removes this subscription.
   */
  on: <E extends TFormbricksEventName>(
    event: E,
    handler: (payload: TFormbricksEventPayloads[E]) => void,
  ) => () => void;

  /**
   * @description Removes a subscription registered with on().
   * @param event - The event name the handler was registered for.
   * @param handler - The same function reference that was passed to on().
   */
  off: <E extends TFormbricksEventName>(
    event: E,
    handler: (payload: TFormbricksEventPayloads[E]) => void,
  ) => void;
}

export type TSetupConfig = (
  | {
      workspaceId: string;
      /**
       * @deprecated use workspaceId instead, environmentId will be removed in a future version
       */
      environmentId?: string;
      appUrl: string;
    }
  | {
      workspaceId?: string;
      /**
       * @deprecated use workspaceId instead, environmentId will be removed in a future version
       */
      environmentId: string;
      appUrl: string;
    }
) & {
  /**
   * How surveys render. Defaults to light; can be changed later with `setAppearance()`. Needs
   * Formbricks 6.1 or later; older instances ignore it.
   */
  appearance?: TAppearance;
  /**
   * Whether to prefetch the survey renderer. Defaults to true. Set to false when a strict CSP
   * blocks prefetch requests; the renderer still loads when a survey is triggered. Requires a
   * Formbricks instance with js-core prefetch support; older instances ignore this option.
   */
  prefetch?: boolean;
};
