import { listPayments, listSubscriptions, monthlyRecurringRevenue } from "@elements/billing";
import {
  History,
  addMonths,
  arpuOf,
  customerChurnRateOf,
  dayOf,
  failedPaymentsOf,
  historyOf,
  ltvOf,
  monthOf,
  mrrByMonthOf,
  mrrMovementsOf,
  mrrOf,
  netRevenueRetentionOf,
  overviewOf,
  revenueChurnRateOf,
  trialsOf,
} from "./metrics";
import { Day, FailedPayments, Month, MrrCardData, MrrMovements, Overview, Trials } from "./models";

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
 * Monthly recurring revenue at the end of a day, in cents.
 *
 * @server
 */
export function mrr(asOf: Day = today()): number {
  return mrrOf(loadHistory(), asOf);
}

/**
 * How MRR changed in a month: new, expansion, reactivation, contraction and
 * churned, with the start and the end. The current month stops at today.
 *
 * @server
 */
export function mrrMovements(month: Month = monthOf(today())): MrrMovements {
  return mrrMovementsOf(loadHistory(), month, today());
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
 * The share of the customers paying at the start of a month who pay
 * nothing at its end. 0.05 is 5%.
 *
 * @server
 */
export function customerChurnRate(month: Month = monthOf(today())): number {
  return customerChurnRateOf(loadHistory(), month, today());
}

/**
 * Churned plus contraction MRR of a month, divided by MRR at its start.
 *
 * @server
 */
export function revenueChurnRate(month: Month = monthOf(today())): number {
  return revenueChurnRateOf(loadHistory(), month, today());
}

/**
 * MRR at the end of a month from the customers who paid at its start,
 * divided by MRR at its start. Null when MRR at the start is 0.
 *
 * @server
 */
export function netRevenueRetention(month: Month = monthOf(today())): number | null {
  return netRevenueRetentionOf(loadHistory(), month, today());
}

/**
 * MRR divided by paying customers at the end of a day, in cents.
 *
 * @server
 */
export function arpu(asOf: Day = today()): number {
  return arpuOf(loadHistory(), asOf);
}

/**
 * ARPU divided by the average customer churn rate of the six whole months
 * before, in cents. Null when that churn is 0.
 *
 * @server
 */
export function ltv(asOf: Day = today()): number | null {
  return ltvOf(loadHistory(), asOf);
}

/**
 * The trials of a month: started, decided, converted, the conversion rate
 * of the decided trials, and the trials running now with the day each
 * ends. A running trial is not in the rate.
 *
 * @server
 */
export function trials(month: Month = monthOf(today())): Trials {
  return trialsOf(loadHistory(), month, today());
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

/**
 * The data of the MrrCard template: MRR on a day and at the end of the
 * month before.
 *
 * @server
 */
export function mrrCard(asOf: Day = today()): MrrCardData {
  const history = loadHistory();
  const result = overviewOf(history, asOf);

  return { currency: result.currency, mrr: result.mrr };
}
