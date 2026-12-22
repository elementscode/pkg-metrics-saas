import { Request } from "@elements/app";
import { authorize, saasMetricsOptions } from "./configure";
import { failedPaymentsOf, monthOf, mrrByMonthOf, overviewOf, trialsOf } from "./metrics";
import { MetricsViewData, SaasMetricsAction } from "./models";
import { loadHistory, today } from "./services";

/**
 * The metrics page, for MetricsView: the headline numbers, the last twelve
 * months of MRR and its movements, this month's movements customer by
 * customer, the trials and the revenue at risk. Billing is read once.
 *
 * @server
 */
export function metricsPage(req: Request): MetricsViewData {
  authorize(SaasMetricsAction.Read);

  const asOf = today();
  const history = loadHistory();
  const months = mrrByMonthOf(history, 12, asOf);

  return {
    path: saasMetricsOptions().path,
    overview: overviewOf(history, asOf),
    months,
    movements: months[months.length - 1],
    trials: trialsOf(history, monthOf(asOf), asOf),
    failed: failedPaymentsOf(history, asOf),
  };
}
