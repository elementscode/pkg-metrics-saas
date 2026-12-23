import { NotFoundError, Request, Response } from "@elements/app";
import { authorize, metricsSaasOptions } from "../../configure";
import { monthLong } from "../../format";
import { monthDetailOf, movementKindOf, movementPageOf, totalsOf } from "../../metrics";
import { CustomerMovement, MetricsSaasAction, MonthDetail, MovementKind, MrrTotals, Paged } from "../../models";
import { loadHistory, today } from "../../services";

/** What the month page shows, as its load function returns it. */
export interface MonthData extends Omit<MonthDetail, "movements"> {
  /** The page's title, for the app's <title>: the month, as in "August 2026". */
  title: string;

  /** The path option: where the app routes the overview page. */
  path: string;

  /**
   * The customerPath option. A customer's name links to
   * `${customerPath}/${customerId}`, and is plain text when this is "".
   */
  customerPath: string;

  /** The month's movements. */
  movements: MrrTotals;

  /** The movement the table is filtered to, or "" for every movement. */
  kind: MovementKind | "";

  /** One page of the customers whose MRR changed, the largest change first. */
  moved: Paged<CustomerMovement>;
}

/**
 * Loads the page of one month: what moved MRR in the month named by
 * req.params.month ("2026-08"), customer by customer, the trials decided in
 * it and its rates. An app routes it at `<path>/months/:month`. The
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
  const detail = monthDetailOf(loadHistory(), month, today());

  if (detail === null) {
    throw new NotFoundError(`There are no metrics for the month "${month}".`);
  }

  const options = metricsSaasOptions();
  const kind = movementKindOf(req.query?.kind);

  return {
    ...detail,
    title: monthLong(detail.month),
    path: options.path,
    customerPath: options.customerPath,
    movements: totalsOf(detail.movements),
    kind: kind ?? "",
    moved: movementPageOf(detail.movements, Number(req.query?.page) || 1, kind),
  };
}
