import { NotFoundError, Request, Response } from "@elements/app";
import { authorize } from "../../configure";
import { monthLong } from "../../format";
import { monthDetailOf, movementKindOf, movementPageOf, statementOf, totalsOf } from "../../metrics";
import { CustomerMovement, MetricsSaasAction, MonthDetail, MovementKind, MrrTotals, Paged } from "../../models";
import { loadHistory, today } from "../../services";

/** What the month page shows, as its load function returns it. */
export interface MonthData extends Omit<MonthDetail, "movements"> {
  /** The page's title, for the app's <title>: the month, as in "August 2026". */
  title: string;

  /** The month's movements. */
  movements: MrrTotals;

  /**
   * The movements of the month and of the months before it, the oldest
   * first: the columns of the statement. The last one is this month.
   */
  statement: MrrTotals[];

  /** The movement the table is filtered to, or "" for every movement. */
  kind: MovementKind | "";

  /** One page of the customers whose MRR changed, the largest change first. */
  moved: Paged<CustomerMovement>;
}

/**
 * The links of the month page, which the app's wrapper template passes as
 * `links`. overview is the address the app routes the overview page at.
 * month returns the address the app routes this page at for another month,
 * given the month as "2026-08". customer returns the address of the app's
 * page for one customer, given the customer's id. An app with no page for
 * a customer passes null, and each customer's name is then text with no
 * link.
 */
export interface MonthLinks {
  overview: string;
  month: (month: string) => string;
  customer: ((id: string) => string) | null;
}

/**
 * Loads the page of one month: what moved MRR in the month named by
 * req.params.month ("2026-08"), as a statement beside the months before it
 * and customer by customer, the trials decided in it and its rates. The app's route for it has a `:month` segment. The
 * subscriptions and their history are read once.
 *
 * The table shows one page of the customers. The query string names the
 * page, `page`, and the movement the table is filtered to, `kind`: new,
 * expansion, reactivation, contraction or churned.
 *
 * Throws NotFoundError for text that is not a month, a month that has not
 * begun, and a month before the first subscription. It has a route's
 * signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): MonthData {
  authorize(MetricsSaasAction.Read);

  const month = String(req.params?.month ?? "");
  const asOf = today();
  const history = loadHistory();
  const detail = monthDetailOf(history, month, asOf);

  if (detail === null) {
    throw new NotFoundError(`There are no metrics for the month "${month}".`);
  }

  const kind = movementKindOf(req.query?.kind);

  return {
    ...detail,
    title: monthLong(detail.month),
    movements: totalsOf(detail.movements),
    statement: statementOf(history, detail.month, asOf),
    kind: kind ?? "",
    moved: movementPageOf(detail.movements, Number(req.query?.page) || 1, kind),
  };
}
