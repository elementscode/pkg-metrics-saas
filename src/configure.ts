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
   * the action and throws to refuse. Each page's load calls it first with
   * `SaasMetricsAction.Read`. With no `authorize` passed, it refuses.
   */
  authorize?: (action: SaasMetricsAction) => unknown;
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
 * Throws unless the app's `authorize` hook allows the current session to
 * take the action.
 *
 * @server
 */
export function authorize(action: SaasMetricsAction): void {
  if (!hooks.authorize) {
    throw new ForbiddenError(
      "@elements/saas-metrics: pass an authorize function to saasMetrics.configure() to allow access.",
    );
  }

  hooks.authorize(action);
}
