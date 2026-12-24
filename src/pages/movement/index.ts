import { Request, Response } from "@elements/app";
import { authorize } from "../../configure";
import { monthOf, statementOf } from "../../metrics";
import { Day, MetricsSaasAction, MrrTotals } from "../../models";
import { loadHistory, today } from "../../services";

/** What the movement page shows, as its load function returns it. */
export interface MovementData {
  /** The page's title, for the app's <title>. */
  title: string;

  /** The day the numbers are read on. The last month stops at it. */
  asOf: Day;
  currency: string;

  /**
   * The movements of the last twelve months, the oldest first, ending with
   * the month of the "as of" day, with no month before the first
   * subscription: the bars of the chart and the columns of the statement.
   */
  months: MrrTotals[];
}

/**
 * The links of the movement page, which the app's wrapper template passes
 * as `links`. overview is the address the app routes the overview page at.
 * month returns the address the app routes the month page at for a month,
 * given the month as "2026-08". An app that does not route the month page
 * passes null: a click on a bar then opens nothing, and the months and the
 * figures of the statement are text with no link.
 */
export interface MovementLinks {
  overview: string;
  month: ((month: string) => string) | null;
}

/**
 * Loads the movement page: the movements of MRR in each of the last twelve
 * months, for the chart and the statement. The subscriptions and their
 * history are read once. It has a route's signature, so an app's route
 * passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): MovementData {
  authorize(MetricsSaasAction.Read);

  const asOf = today();
  const history = loadHistory();

  return {
    title: "MRR Movement",
    asOf,
    currency: history.currency,
    months: statementOf(history, monthOf(asOf), asOf),
  };
}
