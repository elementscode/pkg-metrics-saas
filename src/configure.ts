import { AuthError, ForbiddenError, session } from "@elements/app";
import { MetricChange, MetricSubscription, MetricsSaasAction } from "./models";

/**
 * Plain values from the app's config.jsoc, passed as `config.metricsSaas`.
 */
export interface MetricsSaasOptions {
  /**
   * The currency every amount is in and is written in. A subscription
   * priced in another currency adds nothing to a sum of money.
   */
  currency?: string;
}

/** Functions the app passes to the metrics. */
export interface MetricsSaasHooks {
  /**
   * Decides whether the current session may take an action. It is given
   * the action and returns true to allow it. Any other answer refuses:
   * nothing, false, or a thrown error. Each page's load calls it first with
   * `MetricsSaasAction.Read`. With no `authorize` passed, it refuses.
   */
  authorize?: (action: MetricsSaasAction) => boolean | Promise<boolean>;

  /**
   * Returns every subscription as it is now, each with what it adds to
   * recurring revenue per month now. The package has no table of its own
   * and reads every subscription from this function.
   */
  subscriptions?: () => MetricSubscription[] | Promise<MetricSubscription[]>;

  /**
   * Returns every row of the subscriptions' history: one row for each
   * subscription when it was added and one each time its status, price or
   * quantity changed, each with what the subscription added to recurring
   * revenue per month from then on. A past month is told from these rows.
   */
  subscriptionChanges?: () => MetricChange[] | Promise<MetricChange[]>;
}

const DEFAULTS: Required<MetricsSaasOptions> = {
  currency: "USD",
};

let options: Required<MetricsSaasOptions> = DEFAULTS;

let hooks: MetricsSaasHooks = {};

/**
 * Sets the options and hooks. Call it in the app's setup/packages.ts, which
 * the web server, the job worker and tests all run.
 *
 * @server
 */
export function configure(opts?: MetricsSaasOptions, fns?: MetricsSaasHooks): void {
  options = { ...DEFAULTS, ...opts };
  hooks = { ...fns };
}

/** @server */
export function metricsSaasOptions(): Required<MetricsSaasOptions> {
  return options;
}

/**
 * Throws unless the app's `authorize` hook returns true for the action. A
 * missing hook, and a hook that returns nothing, false or any other value,
 * refuses with a ForbiddenError. An error the hook throws passes through
 * unchanged. The hook's answer is waited for, so a hook that reads the
 * user's roles from the database refuses before anything is loaded. With
 * nobody signed in the package throws an AuthError, which an app's guard
 * sends to sign in, and does not call the hook.
 *
 * @server
 * @redirect to=authorizeAsync
 */
export function authorize(action: MetricsSaasAction): void {
  throw new Error("@elements/metrics-saas: authorize() is called through authorizeAsync().");
}

/*
 * The actions a person takes with no session. The package has none: every
 * page is for a signed-in person.
 */
const PUBLIC_ACTIONS: ReadonlySet<MetricsSaasAction> = new Set<MetricsSaasAction>();

/** @server */
export async function authorizeAsync(action: MetricsSaasAction): Promise<void> {
  // Nobody is signed in, so the package refuses and the hook is not asked:
  // a hook never decides for a request that has no user.
  if (!PUBLIC_ACTIONS.has(action) && !session.isLoggedIn()) {
    throw new AuthError();
  }

  if (!hooks.authorize) {
    throw new ForbiddenError(
      "@elements/metrics-saas: pass an authorize function to metricsSaas.configure() to allow access.",
    );
  }

  if ((await hooks.authorize(action)) !== true) {
    throw new ForbiddenError();
  }
}

/**
 * Every subscription as it is now, from the app's `subscriptions` hook.
 *
 * @server
 * @redirect to=subscriptionRowsAsync
 */
export function subscriptionRows(): MetricSubscription[] {
  throw new Error("@elements/metrics-saas: subscriptionRows() is called through subscriptionRowsAsync().");
}

/** @server */
export async function subscriptionRowsAsync(): Promise<MetricSubscription[]> {
  if (!hooks.subscriptions) {
    throw new Error("@elements/metrics-saas: pass a subscriptions function to metricsSaas.configure().");
  }

  return await hooks.subscriptions();
}

/**
 * Every row of the subscriptions' history, from the app's
 * `subscriptionChanges` hook.
 *
 * @server
 * @redirect to=changeRowsAsync
 */
export function changeRows(): MetricChange[] {
  throw new Error("@elements/metrics-saas: changeRows() is called through changeRowsAsync().");
}

/** @server */
export async function changeRowsAsync(): Promise<MetricChange[]> {
  if (!hooks.subscriptionChanges) {
    throw new Error("@elements/metrics-saas: pass a subscriptionChanges function to metricsSaas.configure().");
  }

  return await hooks.subscriptionChanges();
}
