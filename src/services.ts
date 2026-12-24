import { changeRows, metricsSaasOptions, subscriptionRows } from "./configure";
import { History, dayOf, failedPaymentsOf, historyOf, mrrByMonthOf, overviewOf } from "./metrics";
import { Day, FailedPayments, MrrMovements, Overview } from "./models";

/**
 * Each function here reads the subscriptions and their history through the
 * app's hooks and returns one metric. The math and each metric's exact
 * definition are in metrics.ts. Nothing is written. A day is a calendar day,
 * "2026-12-22", and a month is "2026-12". A day or month left out is
 * today's.
 */

/**
 * The subscriptions and their history, arranged for the metric functions.
 * Call it once for a request and pass the History to the functions of
 * metrics.ts to compute several numbers from one read. It calls the
 * `subscriptions` hook and the `subscriptionChanges` hook once each. The
 * currency is the currency option.
 *
 * @server
 */
export function loadHistory(): History {
  return historyOf({
    subscriptions: subscriptionRows(),
    changes: changeRows(),
    currency: metricsSaasOptions().currency,
    readAt: new Date(),
  });
}

/**
 * Today on the app server's clock: the local day of the time zone its
 * process runs in, which is the day the app's other pages print.
 *
 * @server
 */
export function today(): Day {
  return dayOf(new Date());
}

/**
 * The movements of each of the last months, the oldest first, ending with
 * the month of asOf.
 *
 * @server
 */
export function mrrByMonth(months: number = 12, asOf: Day = today()): MrrMovements[] {
  return mrrByMonthOf(loadHistory(), months, asOf);
}

/**
 * Revenue at risk: the pastDue subscriptions and their MRR.
 *
 * @server
 */
export function failedPayments(asOf: Day = today()): FailedPayments {
  return failedPaymentsOf(loadHistory(), asOf);
}

/**
 * The headline numbers, each with the same number for the month before.
 *
 * @server
 */
export function overview(asOf: Day = today()): Overview {
  return overviewOf(loadHistory(), asOf);
}
