import { NotFoundError, Request, redirect } from "@elements/app";
import { authorize, saasMetricsOptions } from "./configure";
import {
  failedPaymentsOf,
  firstMonthOf,
  monthDetailOf,
  monthOf,
  mrrByMonthOf,
  overviewOf,
  trialsOf,
} from "./metrics";
import { MetricsViewData, MonthViewData, SaasMetricsAction } from "./models";
import { loadHistory, today } from "./services";

/**
 * The metrics page, for MetricsView: the headline numbers, the last twelve
 * months of MRR and its movements, this month's movements customer by
 * customer, the trials and the revenue at risk. Billing is read once.
 *
 * A request with `?month=2026-08` is sent on to that month's page, so a
 * link to the metrics of one month lands on the month.
 *
 * @server
 */
export function metricsPage(req: Request): MetricsViewData {
  authorize(SaasMetricsAction.Read);

  const path = saasMetricsOptions().path;
  const month = req.query?.month;

  if (typeof month === "string" && month !== "") {
    redirect(`${path}/months/${encodeURIComponent(month)}`);
  }

  const asOf = today();
  const history = loadHistory();
  const months = mrrByMonthOf(history, 12, asOf);

  return {
    path,
    firstMonth: firstMonthOf(history),
    overview: overviewOf(history, asOf),
    months,
    movements: months[months.length - 1],
    trials: trialsOf(history, monthOf(asOf), asOf),
    failed: failedPaymentsOf(history, asOf),
  };
}

/**
 * The page of one month, for MonthView: what moved MRR in the month named
 * by req.params.month ("2026-08"), customer by customer, the trials decided
 * in it and its rates. Billing is read once.
 *
 * Throws NotFoundError for text that is not a month, a month that has not
 * begun, and a month before the first subscription.
 *
 * @server
 */
export function monthPage(req: Request): MonthViewData {
  authorize(SaasMetricsAction.Read);

  const month = String(req.params?.month ?? "");
  const detail = monthDetailOf(loadHistory(), month, today());

  if (detail === null) {
    throw new NotFoundError(`There are no metrics for the month "${month}".`);
  }

  const options = saasMetricsOptions();

  return { ...detail, path: options.path, customerPath: options.customerPath };
}
