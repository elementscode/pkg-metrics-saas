import { NotFoundError, Request, Response } from "@elements/app";
import { authorize, saasMetricsOptions } from "../../configure";
import { monthLong } from "../../format";
import { monthDetailOf } from "../../metrics";
import { MonthDetail, SaasMetricsAction } from "../../models";
import { loadHistory, today } from "../../services";

/** What the month page shows, as its load function returns it. */
export interface MonthData extends MonthDetail {
  /** The page's title, for the app's <title>: the month, as in "August 2026". */
  title: string;

  /** The path option: where the app routes the overview page. */
  path: string;

  /**
   * The customerPath option. A customer's name links to
   * `${customerPath}/${customerId}`, and is plain text when this is "".
   */
  customerPath: string;
}

/**
 * Loads the page of one month: what moved MRR in the month named by
 * req.params.month ("2026-08"), customer by customer, the trials decided in
 * it and its rates. An app routes it at `<path>/months/:month`. Billing is
 * read once.
 *
 * Throws NotFoundError for text that is not a month, a month that has not
 * begun, and a month before the first subscription. It has a route's
 * signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): MonthData {
  authorize(SaasMetricsAction.Read);

  const month = String(req.params?.month ?? "");
  const detail = monthDetailOf(loadHistory(), month, today());

  if (detail === null) {
    throw new NotFoundError(`There are no metrics for the month "${month}".`);
  }

  const options = saasMetricsOptions();

  return {
    ...detail,
    title: monthLong(detail.month),
    path: options.path,
    customerPath: options.customerPath,
  };
}
