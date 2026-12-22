import { Request, Response, redirect } from "@elements/app";
import { authorize, saasMetricsOptions } from "../../configure";
import { failedPaymentsOf, firstMonthOf, monthOf, mrrByMonthOf, overviewOf, trialsOf } from "../../metrics";
import { FailedPayments, Month, MrrMovements, Overview, SaasMetricsAction, Trials } from "../../models";
import { loadHistory, today } from "../../services";

/** What the overview page shows, as its load function returns it. */
export interface OverviewData {
  /** The page's title, for the app's <title>. */
  title: string;

  /** The path option: where the app routes this page. */
  path: string;

  /**
   * The month of the first subscription, or null with no subscription. A
   * month from this one on has a month page.
   */
  firstMonth: Month | null;
  overview: Overview;

  /** The last twelve months, the oldest first. */
  months: MrrMovements[];

  /** The movements of the month of the "as of" day. */
  movements: MrrMovements;
  trials: Trials;
  failed: FailedPayments;
}

/**
 * Loads the overview page: the headline numbers, the last twelve months of
 * MRR and its movements, this month's movements customer by customer, the
 * trials and the revenue at risk. Billing is read once.
 *
 * A request with `?month=2026-08` is sent on to that month's page, so a
 * link to the metrics of one month lands on the month. It has a route's
 * signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): OverviewData {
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
    title: "Metrics",
    path,
    firstMonth: firstMonthOf(history),
    overview: overviewOf(history, asOf),
    months,
    movements: months[months.length - 1],
    trials: trialsOf(history, monthOf(asOf), asOf),
    failed: failedPaymentsOf(history, asOf),
  };
}
