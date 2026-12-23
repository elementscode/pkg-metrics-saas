import { Request, Response, redirect } from "@elements/app";
import { authorize, metricsSaasOptions } from "../../configure";
import {
  failedPaymentsOf,
  firstMonthOf,
  monthOf,
  movementPageOf,
  mrrByMonthOf,
  overviewOf,
  pageOf,
  totalsOf,
  trialsOf,
} from "../../metrics";
import {
  ActiveTrial,
  CustomerMovement,
  MetricsSaasAction,
  Month,
  MrrTotals,
  Overview,
  Paged,
  PastDue,
  TrialsDecided,
} from "../../models";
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
  months: MrrTotals[];

  /** The movements of the month of the "as of" day. */
  movements: MrrTotals;

  /** One page of the customers whose MRR changed this month, the largest change first. */
  moved: Paged<CustomerMovement>;

  /** The trials decided this month. */
  trials: TrialsDecided;

  /** One page of the subscriptions that are past due, the largest first. */
  pastDue: Paged<PastDue>;

  /** One page of the trials that are running, the soonest to end first. */
  running: Paged<ActiveTrial>;
}

function pageNumber(value: unknown): number {
  return Number(value) || 1;
}

/**
 * Loads the overview page: the headline numbers, the last twelve months of
 * MRR and its movements, this month's movements customer by customer, the
 * trials and the revenue at risk. The subscriptions and their history are
 * read once.
 *
 * Each of the three tables shows one page of its rows, and the page of each
 * is in the query string: `page` for the movements, `pastDue` for the
 * subscriptions that are past due and `trials` for the trials that are
 * running.
 *
 * A request with `?month=2026-08` is sent on to that month's page, so a
 * link to the metrics of one month lands on the month. It has a route's
 * signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): OverviewData {
  authorize(MetricsSaasAction.Read);

  const path = metricsSaasOptions().path;
  const month = req.query?.month;

  if (typeof month === "string" && month !== "") {
    redirect(`${path}/months/${encodeURIComponent(month)}`);
  }

  const asOf = today();
  const history = loadHistory();
  const months = mrrByMonthOf(history, 12, asOf);
  const current = months[months.length - 1];
  const trials = trialsOf(history, monthOf(asOf), asOf);

  return {
    title: "Metrics",
    path,
    firstMonth: firstMonthOf(history),
    overview: overviewOf(history, asOf),
    months: months.map(totalsOf),
    movements: totalsOf(current),
    moved: movementPageOf(current, pageNumber(req.query?.page)),
    trials: {
      month: trials.month,
      decided: trials.decided,
      converted: trials.converted,
      conversionRate: trials.conversionRate,
    },
    pastDue: pageOf(failedPaymentsOf(history, asOf).subscriptions, pageNumber(req.query?.pastDue)),
    running: pageOf(trials.active, pageNumber(req.query?.trials)),
  };
}
