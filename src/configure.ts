import { ForbiddenError } from "@elements/app";
import { SaasMetricsAction } from "./models";

/**
 * Plain values from the app's config.jsoc, passed as `config.saasMetrics`.
 */
export interface SaasMetricsOptions {
  /** The path the app routes the overview page at. Links in the pages start with it. */
  path?: string;

  /**
   * Where the app shows one billing customer, such as "/billing/customers".
   * When set, a customer's name on the month page links to
   * `${customerPath}/${customerId}`. Left out, the name is plain text.
   */
  customerPath?: string;
}

/** Functions the app passes to the metrics. */
export interface SaasMetricsHooks {
  /**
   * Decides whether the current session may take an action. It is given
   * the action and returns true to allow it. Any other answer refuses:
   * nothing, false, or a thrown error. Each page's load calls it first with
   * `SaasMetricsAction.Read`. With no `authorize` passed, it refuses.
   */
  authorize?: (action: SaasMetricsAction) => boolean | Promise<boolean>;
}

const DEFAULTS: Required<SaasMetricsOptions> = {
  path: "/metrics",
  customerPath: "",
};

let options: Required<SaasMetricsOptions> = DEFAULTS;

let hooks: SaasMetricsHooks = {};

/**
 * Sets the options and hooks. Call it in the app's setup/packages.ts, which
 * the web server, the job worker and tests all run.
 *
 * @server
 */
export function configure(opts?: SaasMetricsOptions, fns?: SaasMetricsHooks): void {
  options = { ...DEFAULTS, ...opts };
  hooks = { ...fns };
}

/** @server */
export function saasMetricsOptions(): Required<SaasMetricsOptions> {
  return options;
}

/**
 * Returns the value of a hook that may be async. A hook the app passes can
 * query the database, and the build then makes it async. The build awaits
 * this call, so the functions that call hooks are written like the rest of
 * the package, without `await`.
 *
 * @redirect to=settleAsync
 */
export function settle<T>(value: T | Promise<T>): T {
  return value as T;
}

export async function settleAsync<T>(value: T | Promise<T>): Promise<T> {
  return await value;
}

/**
 * Throws unless the app's `authorize` hook returns true for the action. A
 * missing hook, and a hook that returns nothing, false or any other value,
 * refuses with a ForbiddenError. An error the hook throws passes through
 * unchanged. The hook's answer is waited for, so a hook that reads the
 * user's roles from the database refuses before anything is loaded or
 * written.
 *
 * @server
 */
export function authorize(action: SaasMetricsAction): void {
  if (settle(hooks.authorize?.(action)) !== true) {
    throw new ForbiddenError(
      "@elements/saas-metrics: pass an authorize function to saasMetrics.configure() to allow access.",
    );
  }
}
