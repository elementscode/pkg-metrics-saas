import { listPayments, listSubscriptions, monthlyRecurringRevenue } from "@elements/billing";
import { History, dayOf, failedPaymentsOf, historyOf, mrrByMonthOf, overviewOf } from "./metrics";
import { Day, FailedPayments, MrrMovements, Overview } from "./models";

/**
 * Each function here reads billing's subscriptions and payments
 * through the functions billing exports and returns one metric. The math
 * and each metric's exact definition are in metrics.ts. Nothing is written.
 * A day is a UTC day, "2026-12-22", and a month is "2026-12". A day or
 * month left out is today's.
 */

/**
 * Billing's records, arranged for the metric functions. Call it once for a
 * request and pass the History to the functions of metrics.ts to compute
 * several numbers from one read.
 *
 * It reads every subscription and every payment. A payment's state says
 * whether it was refunded, so the refunds are not read. The currency is the
 * one billing's monthlyRecurringRevenue() reports, which is billing's
 * currency option.
 *
 * @server
 */
export function loadHistory(): History {
  return historyOf({
    subscriptions: listSubscriptions(),
    payments: listPayments(),
    currency: monthlyRecurringRevenue().currency,
    readAt: new Date(),
  });
}

/**
 * Today as a UTC day.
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
