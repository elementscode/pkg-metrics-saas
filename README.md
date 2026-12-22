# @elements/saas-metrics

The numbers of a subscription business, computed from the records of
`@elements/billing`: monthly recurring revenue (MRR), the movements of MRR in
each month, churn, net revenue retention, average revenue per customer,
lifetime value, trials and revenue at risk. The package comes with one page
that draws these numbers as stat cards, charts and tables.

The package reads billing through the functions billing exports
(`listSubscriptions`, `listPayments`, `listRefunds`). The package has no
tables and writes no rows. Money is an integer number of cents. A day is a
UTC day written `"2026-12-22"`, and a number "on" a day is the number at the
end of that day. A month is a calendar month written `"2026-12"`. A rate is a
fraction: `0.05` is 5%.

## The app's edits

The app depends on `@elements/billing` and on this package. The `configure`
call goes in the app's `setup/packages.ts`. The route goes in `index.ts`.

```ts setup/packages.ts
import * as saasMetrics from "@elements/saas-metrics";

saasMetrics.configure(config.saasMetrics, {
  authorize: (action) => {
    switch (action) {
      case saasMetrics.SaasMetricsAction.Read:
        requireFinance();
        break;
    }
  },
});
```

```ts index.ts
import { router as metricsRouter } from "@elements/saas-metrics/router";

app.route("/metrics/*", metricsRouter);
```

```jsoc config.jsoc
saasMetrics: {
  path: "/metrics",
},
```

## configure

```ts
function configure(opts?: SaasMetricsOptions, hooks?: SaasMetricsHooks): void;

interface SaasMetricsOptions {
  path?: string; // where the app mounts the router, "/metrics" by default
}

interface SaasMetricsHooks {
  authorize?: (action: SaasMetricsAction) => unknown;
}

enum SaasMetricsAction {
  Read,
}
```

`authorize` is given a `SaasMetricsAction` and throws to refuse the current
session. When the app passes no `authorize`, `metricsPage` throws a
`ForbiddenError`.

| Action | Allows | Functions that pass it |
|---|---|---|
| `SaasMetricsAction.Read` | Open the metrics page and read every number on the page. | `metricsPage` |

The functions in the next two sections do not call `authorize`. They take
plain arguments and return numbers, and the app decides who calls them.

## How MRR is computed for a past day

Billing stores the status a subscription has now and every payment the
subscription made. The package computes the MRR of a past day from the
payments:

- A payment counts when the payment has a `subscriptionId`, `grossCents` is
  more than `taxCents`, and the refunds of the payment add up to less than
  `grossCents`.
- A subscription starts to count on the day of its first counted payment. A
  trial that has not paid counts nothing.
- The quantity from a payment on is `(grossCents - taxCents) / price`,
  rounded, and at least 1.
- The MRR of a subscription is the price times the quantity for a monthly
  price. For a yearly price the MRR is a twelfth of that amount, rounded to a
  cent.
- A subscription whose status is not `active`, `trialing` or `past_due` stops
  counting on the day of `canceledAt`. With no `canceledAt` the day is that of
  `currentPeriodEnd`, and with neither, the end of the period the last payment
  paid for.
- A `past_due` subscription counts in MRR and is listed as revenue at risk.

## Functions that read billing

Every function has the `@server` build tag. A day or month left out is
today's.

| Function | Result |
|---|---|
| `mrr(asOf?: Day): number` | MRR when the day `asOf` ends: the sum, over the subscriptions that pay on that day, of the price per month times the quantity. |
| `mrrMovements(month?: Month): MrrMovements` | The change of MRR in the month, in five groups. Each customer's MRR on the last day of the month before is compared with the customer's MRR on the last day of the month. `new`: zero before, and the customer never paid before the month. `reactivation`: zero before, and the customer paid in an earlier month. `churned`: zero after. `expansion` and `contraction`: above zero both times, higher or lower after. `endCents = startCents + newCents + expansionCents + reactivationCents - contractionCents - churnedCents` exactly. The current month ends today. |
| `mrrByMonth(months = 12, asOf?: Day): MrrMovements[]` | The movements of each of the last months, the oldest first, ending with the month of `asOf`. |
| `customerChurnRate(month?: Month): number` | The customers who paid at the start of the month and pay nothing at the end, divided by the customers who paid at the start. 0 when no customer paid at the start. |
| `revenueChurnRate(month?: Month): number` | Churned MRR plus contraction MRR, divided by MRR at the start of the month. Expansion is not subtracted. 0 when MRR at the start is 0. |
| `netRevenueRetention(month?: Month): number \| null` | `(start + expansion - contraction - churned) / start`: MRR at the end of the month from the customers who paid at the start, divided by MRR at the start. Null when MRR at the start is 0. |
| `arpu(asOf?: Day): number` | MRR divided by the paying customers on the day, rounded to a cent. 0 with no paying customer. |
| `ltv(asOf?: Day): number \| null` | `arpu(asOf)` divided by the average `customerChurnRate` of the six calendar months before the month of `asOf`. Null when that average is 0. |
| `trials(month?: Month): Trials` | `started`: the trials that began in the month. `converted`: the trials among them that have paid. `conversionRate`: `converted / started`. `active`: the subscriptions whose status is `trialing` now, each with the day `currentPeriodEnd` falls on. The first three are null, see "Records billing does not export". |
| `failedPayments(asOf?: Day): FailedPayments` | The subscriptions whose status is `past_due` now, each with its MRR, and `atRiskCents`, the sum. |
| `overview(asOf?: Day): Overview` | One `Stat` (`{ value, previous, change }`) for each of `mrr`, `arr`, `payingCustomers`, `arpu`, `ltv`, `netRevenueRetention`, `customerChurnRate`, `revenueChurnRate`, `trialConversionRate` and `revenueAtRisk`. A money or count `Stat` is taken on `asOf` and compared with the last day of the month before. A rate `Stat` is the month of `asOf` up to `asOf`, compared with the month before. |
| `mrrCard(asOf?: Day): MrrCardData` | The `data` attribute of `<MrrCard>`. |
| `loadHistory(): History` | Billing's records, read once, to pass to the functions of the next section. |
| `today(): Day` | Today as a UTC day. |

## Functions over plain arrays

Each function above reads billing and calls one of these. They read no
database and no clock, so a test passes arrays written in the test file.
`historyOf` takes `{ subscriptions, payments, refunds }`, and rows of billing's
`listSubscriptions()`, `listPayments()` and `listRefunds()` fit.

```ts
historyOf(records: Records): History;
mrrOf(history: History, asOf: Day): number;
payingCustomersOf(history: History, asOf: Day): number;
mrrMovementsOf(history: History, month: Month, asOf?: Day): MrrMovements;
mrrByMonthOf(history: History, months: number, asOf: Day): MrrMovements[];
customerChurnRateOf(history: History, month: Month, asOf?: Day): number;
revenueChurnRateOf(history: History, month: Month, asOf?: Day): number;
netRevenueRetentionOf(history: History, month: Month, asOf?: Day): number | null;
arpuOf(history: History, asOf: Day): number;
ltvOf(history: History, asOf: Day): number | null;
trialsOf(history: History, month: Month, asOf: Day): Trials;
failedPaymentsOf(history: History, asOf: Day): FailedPayments;
overviewOf(history: History, asOf: Day): Overview;
dayOf(at: Date | string): Day;
monthOf(day: Day): Month;
addMonths(month: Month, count: number): Month;
lastDayOf(month: Month): Day;
```

The types `Records`, `MetricSubscription`, `MetricPayment`, `MetricRefund`,
`MrrMovements`, `CustomerMovement`, `Trials`, `ActiveTrial`, `FailedPayments`,
`PastDue`, `Stat`, `Overview`, `MrrCardData` and `MetricsViewData` are
exported from `@elements/saas-metrics` and from
`@elements/saas-metrics/models`.

## Pages and templates

The page is one View template and one page function. `metricsPage(req)` calls
`authorize(SaasMetricsAction.Read)`, reads billing once and returns the View's
`data` attribute. An app with its own layout calls `metricsPage` in its own
route and renders `<MetricsView>` in its own page:

```ts
import { metricsPage } from "@elements/saas-metrics";

export default function route(req: Request, res: Response) {
  return new html({ data: metricsPage(req) });
}
```

```ehtml
import { MetricsView } from "@elements/saas-metrics/templates/metrics-view";

<SiteLayout>
  <MetricsView {data} />
</SiteLayout>
```

| Route | View import | Page function |
|---|---|---|
| `<path>/` | `@elements/saas-metrics/templates/metrics-view` (`MetricsView`) | `metricsPage(req)` |

`<MetricsView>` is built from smaller templates. An app places one on its own
page and passes the result of the function named in the table:

| Template | Import | Attributes |
|---|---|---|
| `<MrrCard>` | `@elements/saas-metrics/templates/mrr-card` | `data`: `mrrCard()` |
| `<MrrChart>` | `@elements/saas-metrics/templates/mrr-chart` | `months`: `mrrByMonth()`, `currency?` |
| `<MovementsChart>` | `@elements/saas-metrics/templates/movements-chart` | `months`: `mrrByMonth()`, `currency?` |
| `<CustomersChart>` | `@elements/saas-metrics/templates/customers-chart` | `months`: `mrrByMonth()` |
| `<StatCard>` | `@elements/saas-metrics/templates/stat-card` | `label`, `value`, `note?`, `look?` (`"up"`, `"down"` or `"flat"`) |

## Records billing does not export

- **The start of a subscription.** Billing's `Subscription` has no start
  time. `trials().started`, `converted` and `conversionRate` are null, and
  the page writes "Needs a start date from billing" on the trial conversion
  card. `MetricSubscription` has an optional `startedAt`. When a row has
  `startedAt`, the three numbers are computed.
- **The quantity of a subscription.** The package computes the quantity from
  each payment's amount. A payment for part of a period gives a wrong
  quantity until the next payment.
- **The day a cancellation took effect.** Billing has `canceledAt`, the time
  the cancellation was asked for. A subscription canceled at the end of its
  paid period is counted as churned on the day of `canceledAt`.
- **The earlier prices and statuses of a subscription.** Each past month is
  computed with the price the subscription has now. Revenue at risk is known
  for today only, so `overview().revenueAtRisk.previous` is null.

## Tests

`src/metrics.test.ts` checks each function over arrays written in the file,
against numbers worked out in its comments. `src/test.ts` writes rows through
billing's functions and checks the functions that read billing, the
`authorize` hook and the page.
