# @elements/saas-metrics

The numbers of a subscription business, computed from the records of
`@elements/billing`: monthly recurring revenue (MRR), the movements of MRR in
each month, churn, net revenue retention, average revenue per customer,
lifetime value, trials and revenue at risk. The package comes with two pages.
The overview page draws these numbers as stat cards, charts and tables. A
click on a month of a chart opens the month page, which shows what moved MRR
in that month, customer by customer.

The package reads billing through the functions billing exports
(`listSubscriptions`, `listPayments`, `listRefunds`). The package has no
tables and writes no rows. Money is an integer number of cents. A day is a
UTC day written `"2026-12-22"`, and a number "on" a day is the number at the
end of that day. A month is a calendar month written `"2026-12"`. A rate is a
fraction: `0.05` is 5%.

## The app's edits

The app depends on `@elements/billing` and on this package. The `configure`
call goes in the app's `setup/packages.ts`. The two routes go in `index.ts`.
The package has no router: the app routes each page, and "Pages and
templates" below has the two files of an app page.

```ts setup/packages.ts
import * as saasMetrics from "@elements/saas-metrics";

saasMetrics.configure(config.saasMetrics, {
  authorize: (action) => {
    switch (action) {
      case saasMetrics.SaasMetricsAction.Read:
        requireFinance();

        return true;
    }

    return false;
  },
});
```

```ts index.ts
import metrics from "#app/pages/metrics";
import metricsMonth from "#app/pages/metrics-month";

app.route("/metrics", metrics);
app.route("/metrics/months/:month", metricsMonth);
```

```jsoc config.jsoc
saasMetrics: {
  path: "/metrics",
  customerPath: "/billing/customers",
},
```

## configure

```ts
function configure(opts?: SaasMetricsOptions, hooks?: SaasMetricsHooks): void;

interface SaasMetricsOptions {
  path?: string; // where the app routes the overview page, "/metrics" by default
  customerPath?: string; // where the app shows one billing customer, not set by default
}

interface SaasMetricsHooks {
  authorize?: (action: SaasMetricsAction) => boolean | Promise<boolean>;
}

enum SaasMetricsAction {
  Read,
}
```

`customerPath` is the address of the app's page for one billing customer,
without the id, such as `"/billing/customers"`. When it is set, a customer's
name on the month page is a link to `${customerPath}/${customerId}`, where
`customerId` is the id of the row in `billing.customers`. When it is not set,
the name is plain text.

`authorize` is given a `SaasMetricsAction` and must return `true` to allow the
current session, as the example above does after `requireFinance()`. When the
hook returns nothing, `false` or any other value, and when the app passes no
`authorize`, the `load` function of each page throws a `ForbiddenError`. An
error the hook throws, such as an `AuthError` for a signed-out person, passes
through unchanged.

| Action | Allows | Functions that pass it |
|---|---|---|
| `SaasMetricsAction.Read` | Open the overview page and the month page and read every number on them. | The `load` function of each page: `overview`, `month` |

The functions in the next two sections do not call `authorize`. They take
plain arguments and return numbers, and the app decides who calls them.

## How MRR is computed for a past day

Billing stores the state a subscription has now and every payment the
subscription made. The package uses a field billing stores when the field is
set, and computes the MRR of a past day from the payments:

- A payment counts when the payment has a `subscriptionId`, `grossCents` is
  more than `taxCents`, and the refunds of the payment add up to less than
  `grossCents`.
- A subscription starts to count on the day of its first counted payment. A
  trial that has not paid counts nothing.
- The quantity is billing's `quantity`. Billing stores the quantity a
  subscription has now and not the day the quantity changed, so the stored
  quantity counts from the first payment of the latest run of payments with
  the same `grossCents - taxCents`. A payment before that run has its own
  quantity: `(grossCents - taxCents) / price`, rounded, and at least 1.
- The MRR of a subscription is the result of `monthlyCents(amountCents,
  interval, quantity)` from `@elements/billing`: the price times the quantity
  for a monthly price, and that amount divided by 12 and rounded to a cent
  for a yearly price. Billing's `monthlyRecurringRevenue()` adds up the same
  function, so billing's overview page and the metrics page show the same
  MRR for the same paying subscriptions.
- A subscription stops counting on the day of `endedAt`. A subscription
  canceled at the end of its paid period has `canceledAt` on the day of the
  request and `endedAt` later, and counts until `endedAt`.
- With no `endedAt`, a subscription whose status is not `active`, `trialing`
  or `pastDue` (billing's `isRunning(status)` is false) stops counting on the
  day of `canceledAt`. With no
  `canceledAt` the day is that of `currentPeriodEndsAt`, and with neither, the
  end of the period the last payment paid for.
- A `pastDue` subscription counts in MRR and is listed as revenue at risk.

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
| `trials(month?: Month): Trials` | A subscription had a trial when its `trialEndsAt` is set. `started`: the trials whose `startedAt` is in the month. `decided`: the trials whose outcome became known in the month, up to today. A trial is decided on the day of `trialEndsAt`, or on the day the subscription ended when that came first, so a trial counts in the month its trial ended. A trial that is still running is decided in no month. `converted`: the decided trials that have a counted payment on or after the day of `trialEndsAt`, or the status `active`. `conversionRate`: `converted / decided`, so a running trial does not count as one that failed to convert. It is null when no trial was decided in the month. Example: 7 trials ended this month, 4 of them converted and 3 more are still running, so the rate is 4 of 7, 57.1%. `active`: the subscriptions whose status is `trialing` now, each with the day `trialEndsAt` falls on and the price per month times the quantity. The first four are null when no subscription has a `startedAt`. |
| `failedPayments(asOf?: Day): FailedPayments` | The subscriptions whose status is `pastDue` now, each with its MRR, and `atRiskCents`, the sum. |
| `overview(asOf?: Day): Overview` | One `Stat` (`{ value, previous, change }`) for each of `mrr`, `arr`, `payingCustomers`, `arpu`, `ltv`, `netRevenueRetention`, `customerChurnRate`, `revenueChurnRate`, `trialConversionRate` and `revenueAtRisk`. A money or count `Stat` is taken on `asOf` and compared with the last day of the month before. A rate `Stat` is the month of `asOf` up to `asOf`, compared with the month before. `trialConversionRate` follows the rule of `trials` for both months: the trials whose trial ended in the month, up to `asOf`. The month page counts the same trials. Its `value` is null while no trial has ended in the month of `asOf`, and the page then writes "No rate yet" with "No trial has ended this month" under it. |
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
trialsDecidedOf(history: History, month: Month, asOf: Day): TrialsDecided;
monthDetailOf(history: History, month: string, asOf: Day): MonthDetail | null;
firstMonthOf(history: History): Month | null;
failedPaymentsOf(history: History, asOf: Day): FailedPayments;
overviewOf(history: History, asOf: Day): Overview;
dayOf(at: Date | string): Day;
monthOf(day: Day): Month;
addMonths(month: Month, count: number): Month;
lastDayOf(month: Month): Day;
```

`trialsDecidedOf` is the one rule for the month a trial counts in. A trial
counts in the month its trial ended: it is decided on the day of its
`trialEndsAt`, or on the day the subscription ended when that came first.
`trialsOf`, `overviewOf` and `monthDetailOf` all take `decided`, `converted`
and the rate from `trialsDecidedOf`, so the overview page and the month page
show the same trial conversion for a month. Example: a trial that started on
May 20 and ended on June 3 with a payment is one of June's converted trials
and is in none of May's numbers but `started`.

`monthDetailOf` is the data of the month page: the month's `MrrMovements`,
its `TrialsDecided`, its three rates, `previousMonth` and `nextMonth`. It is
null for text that is not a month such as `"2026-08"`, for a month after the
month of `asOf`, and for a month before the first subscription.
`firstMonthOf` is the month of the first subscription.

Each `CustomerMovement` has `before` and `after`: what the customer paid for
on the last day of the month before and at the end of the month. Each is a
list of `PlanHeld` (`{ productName, amountCents, interval, quantity }`), one
for each subscription that was paying, and is empty when the customer paid
nothing. `productName` comes from the `productName` of the subscription row.

The types `Records`, `MetricSubscription`, `MetricPayment`, `MetricRefund`,
`MrrMovements`, `CustomerMovement`, `PlanHeld`, `Trials`, `TrialsDecided`,
`ActiveTrial`, `FailedPayments`, `PastDue`, `Stat`, `Overview`,
`MrrCardData` and `MonthDetail` are exported from `@elements/saas-metrics`
and from `@elements/saas-metrics/models`. `OverviewData` and `MonthData` are
exported from their pages, `@elements/saas-metrics/pages/overview` and
`@elements/saas-metrics/pages/month`.

## Pages and templates

The package has no router and no `<html>` page. Each page is one folder under
`src/pages` with two files. `index.ts` exports the page's data type and a
default `load(req, res)` function, which calls `authorize`, reads billing
once and returns the data. `template.ehtml` exports one template that takes
the data in its `data` attribute and holds the content of the page.

| Page folder | Tag | Data type | Route in the app | What `load` checks |
|---|---|---|---|---|
| `overview` | `<Overview>` | `OverviewData` | `<path>` | `authorize(SaasMetricsAction.Read)` |
| `month` | `<Month>` | `MonthData` | `<path>/months/:month` | `authorize(SaasMetricsAction.Read)`, then throws a `NotFoundError` when `req.params.month` is not a month that has a page |

Every data type has `title`, for the app's `<title>`: `"Metrics"` on the
overview page and the month in words, such as `"August 2026"`, on the month
page.

**The overview page.** A click on a month of one of its three charts opens
that month's page, and so does the link to the right of the heading of the movements
table. A request with `?month=2026-08` is redirected to
`<path>/months/2026-08`.

**The month page.** `:month` is written `"2026-08"`. From top to bottom the
page has a link back to the overview page, the month in words with links to
the month before and the month after, the movement of MRR as an equation
(start of month, plus new, expansion and reactivation, minus contraction and
churned, equals end of month) with the count of customers under each amount,
one table of customers for each movement that has customers, and a table of
the month's trial conversion, customer churn, revenue churn and net revenue
retention, each with a sentence that works the rate out with the month's
numbers. The amounts of the equation are written with cents when one of them
has cents. The current month has no link to a next
month and ends today. `load` throws `NotFoundError` (status 404) for
text that is not a month, a month that has not begun, and a month before the
first subscription.

The two files of an app page:

```ts app/pages/metrics-month/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/saas-metrics/pages/month";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({
    data: load(req, res),
  });
}
```

```ehtml app/pages/metrics-month/template.ehtml
import type { MonthData } from "@elements/saas-metrics/pages/month";
import { Month } from "@elements/saas-metrics/pages/month/template";
import { SiteLayout } from "#app/shared/templates/site-layout";

<html lang="en" (
  data: MonthData,
)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <SiteLayout>
      <Month {data} />
    </SiteLayout>
  </body>
</html>
```

The overview page is composed the same way, with
`@elements/saas-metrics/pages/overview` and `<Overview {data} />`.

`<Overview>` is built from smaller templates. An app places one on its own
page and passes the result of the function named in the table:

| Template | Import | Attributes |
|---|---|---|
| `<MrrCard>` | `@elements/saas-metrics/templates/mrr-card` | `data`: `mrrCard()` |
| `<MrrChart>` | `@elements/saas-metrics/templates/mrr-chart` | `months`: `mrrByMonth()`, `currency?`, `onMonth?` |
| `<MovementsChart>` | `@elements/saas-metrics/templates/movements-chart` | `months`: `mrrByMonth()`, `currency?`, `onMonth?` |
| `<CustomersChart>` | `@elements/saas-metrics/templates/customers-chart` | `months`: `mrrByMonth()`, `onMonth?` |

The stat cards of both pages are `<StatCard>` from `@elements/ui/stat-card`.
`<MrrCard>` renders one.

`onMonth: (month: string) => unknown` is called with the month, `"2026-08"`,
when a person clicks it in the chart. `<Overview>` passes a function that
opens the month page.

## The fields billing stores, and rows without them

Billing stores `startedAt`, `trialEndsAt`, `quantity` and `endedAt` on a
subscription, and `@elements/billing-stripe` fills the four from Stripe. A
row from billing always has a `startedAt` and a `quantity`.
`MetricSubscription` has the four as optional fields, for a row written by
hand.

`MetricSubscription.status` is billing's `SubscriptionStatus` enum,
`MetricSubscription.interval` and `PlanHeld.interval` are billing's
`PriceInterval` enum, and `MetricPayment.state` is billing's `PaymentState`
enum. The package has no table and no enum of its own.

| Field | When the field is set | When the field is null or left out |
|---|---|---|
| `startedAt` | The month a trial started in, for `started`. | The subscription is in no month's `started`. When no subscription has a `startedAt`, the four trial numbers are null and the page writes "Needs a start date from billing" on the trial conversion card. |
| `trialEndsAt` | The subscription had a trial, and the trial converted as `trials` says above. | Null: the subscription had no trial. Left out of a `MetricSubscription`: the subscription had a trial when its `startedAt` day is before the day of its first counted payment or it never paid, converted when it has a counted payment, and is decided when it converted or ended. A row from billing always has the field. |
| `quantity` | The quantity from the latest run of payments with the same amount on. | Each payment's quantity is its amount before tax divided by the price, rounded. A row from billing always has a quantity, 1 by default. |
| `endedAt` | The day the subscription churned. | The day of `canceledAt`, as "How MRR is computed for a past day" says. A subscription canceled at the end of its period is then counted as churned on the day of the request. |

Billing does not store these, so the package cannot compute them:

- **The day a quantity changed.** The package reads the day from the
  payments. A quantity changed after the last payment counts from that
  payment's day.
- **The earlier prices and statuses of a subscription.** Each past month is
  computed with the price the subscription has now. A trial with no payment
  after `trialEndsAt` is converted when its status is `active` now. Revenue at
  risk is known for today only, so `overview().revenueAtRisk.previous` is
  null.

## Tests

`src/metrics.test.ts` checks each function over arrays written in the file,
against numbers worked out in its comments. `src/test.ts` writes rows through
billing's functions and checks the functions that read billing, the
`authorize` hook and the two pages.
