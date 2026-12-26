![The metrics page: MRR, ARR, paying customers, ARPU, net revenue retention, churn, trial conversion and revenue at risk, with charts by month.](.github/metrics-saas.png)

# @elements/metrics-saas

The numbers of a subscription business: monthly recurring revenue (MRR), the
movements of MRR in each month, churn, net revenue retention, average revenue
per customer, lifetime value, trials and revenue at risk, with three pages
that show them. The app passes two hooks that return the subscriptions and
their history, each row with `recurringCents`, the amount the row adds to
recurring revenue per month. The package adds those amounts up.

Install [Elements](https://elements.dev), then add this package to your app:

```bash Terminal
elements install @elements/metrics-saas
```

Or tell your agent to add `@elements/metrics-saas` to your app.

Money is an integer number of cents. A day is written `"2026-12-22"`, a
month `"2026-12"`, and a rate is a fraction: `0.05` is 5%.

## Integration

### Install

```bash Terminal
elements install @elements/metrics-saas
```

### Config Keys

No key must be set. The one option, `currency`, is under Configuration.

### Setup

All three hooks are required. The pages refuse every request without
`authorize`, and throw an `Error` without `subscriptions` or
`subscriptionChanges`.

```ts setup/packages.ts
import * as auth from "@elements/auth";
import * as metricsSaas from "@elements/metrics-saas";
import { MetricsSaasAction } from "@elements/metrics-saas/models";

/** @server */
export function authorizeMetricsSaas(action: MetricsSaasAction): boolean {
  switch (action) {
    case MetricsSaasAction.Read:
      auth.requireRoles(["finance"]);

      return true;

    default:
      return false;
  }
}

metricsSaas.configure({}, {
  authorize: authorizeMetricsSaas,
  subscriptions: () => [],
  subscriptionChanges: () => [],
});
```

This `authorize` allows the pages to a user with the `finance` role of
`@elements/auth`. With `() => []` every number on the pages is zero. Hooks below returns the
rows of `@elements/billing`.

### Routes

```ts index.ts
import metricsOverview from "#app/pages/metrics/overview";

app.route("/metrics", metricsOverview);
```

```ts app/pages/metrics/overview/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/metrics-saas/pages/overview";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({
    data: load(req, res),
  });
}
```

```ehtml app/pages/metrics/overview/template.ehtml
import "./style.css";
import type { OverviewData } from "@elements/metrics-saas/pages/overview";
import { Overview } from "@elements/metrics-saas/pages/overview/template";

<html lang="en" (
  data: OverviewData,
)>
  <head><title>{data.title}</title></head>
  <body>
    <Overview {data} links={{ month: null, movement: null }} />
  </body>
</html>
```

```css app/pages/metrics/overview/style.css
@import "#app/shared/styles/page.css";
```

The two optional pages are written the same way, with the folder, tag, data
type and `links` listed under Pages:
`app.route("/metrics/months/:month", metricsMonth)` and
`app.route("/metrics/movement", metricsMovement)`. A link that is `null` is
not drawn.

### Menu

| Path | Label | Icon |
|---|---|---|
| `/metrics` | Metrics | `trending-up` |
| `/metrics/movement` | MRR Movement | `list-ordered` |

### Hooks

An app with `@elements/billing` passes these two functions as
`subscriptions` and `subscriptionChanges`. `billing.recurringCents(row)`
computes the amount from the row's status, price, interval and quantity.

```ts app/shared/metrics/saas.ts
import * as billing from "@elements/billing";
import type { MetricChange, MetricSubscription } from "@elements/metrics-saas/models";

/** @server */
export function subscriptions(): MetricSubscription[] {
  return billing.listSubscriptions().map((row) => ({ ...row, recurringCents: billing.recurringCents(row) }));
}

/** @server */
export function subscriptionChanges(): MetricChange[] {
  return billing.listSubscriptionChanges().map((row) => ({ ...row, recurringCents: billing.recurringCents(row) }));
}
```

`elements scaffold show saas` describes an app with `@elements/metrics-saas`.

## Exports

Each function is exported from `@elements/metrics-saas`, and each type and
enum also from `@elements/metrics-saas/models`. These five have the
`@server` build tag and call the hooks. A day left out is today.

| Function | Returns |
|---|---|
| `loadHistory()` | `History`, from one call of each of the two hooks. |
| `mrrByMonth(months = 12, asOf?)` | `MrrMovements[]`, the oldest month first. |
| `failedPayments(asOf?)` | `{ asOf, atRiskCents, subscriptions }`: the subscriptions whose status is `pastDue` now, each `{ subscriptionId, customerId, customerName, customerEmail, monthlyCents }`. The package reads no payment. |
| `overview(asOf?)` | One `Stat` (`{ value, previous, change }`) for each of `mrr`, `arr`, `payingCustomers`, `arpu`, `ltv`, `netRevenueRetention`, `customerChurnRate`, `revenueChurnRate`, `trialConversionRate` and `revenueAtRisk`. A money or count `Stat` is compared with the last day of the month before, and a rate with the month before. |
| `today()` | Today on the app server's clock. |

The functions below read no hook and no clock. Each takes a `History`, which
`historyOf({ subscriptions, changes, currency?, readAt? })` builds from rows.

| Function | Returns |
|---|---|
| `mrrOf(history, asOf)` | MRR when the day ends. A `pastDue` subscription counts. |
| `payingCustomersOf(history, asOf)` | The count of customers whose MRR is above zero on the day. |
| `mrrMovementsOf(history, month, asOf?)` | `MrrMovements`: `month`, `startCents`, `endCents`, the amount and the count of customers of each `MovementKind`, and `customers`, a `CustomerMovement` for every customer whose MRR changed, the largest change first. `endCents = startCents + newCents + expansionCents + reactivationCents - contractionCents - churnedCents`. |
| `mrrByMonthOf(history, months, asOf)` | `MrrMovements[]`, the oldest month first. |
| `totalsOf(movements)` | `MrrTotals`: a month's movements without `customers`, for a chart. |
| `statementOf(history, month, asOf, months = 12)` | `MrrTotals[]` for the month and the months before it, the oldest first. |
| `netNewMrrOf(totals)` | The change of MRR over the month. |
| `statementSums(totals)` | True when start plus the movements is the end, for MRR and for customers. |
| `movementPageOf(movements, page, kind?)` | `Paged<CustomerMovement>` (`{ rows, total, page, pageSize }`): 25 of a month's `customers`, of one `MovementKind` or all. |
| `movementKindOf(value)` | The `MovementKind` a query value names, or undefined. |
| `pageOf(rows, page, pageSize?)` | `Paged<T>`. |
| `customerChurnRateOf(history, month, asOf?)` | The customers who paid at the start of the month and pay nothing at the end, divided by the customers who paid at the start. |
| `revenueChurnRateOf(history, month, asOf?)` | Churned plus contraction MRR, divided by MRR at the start of the month. |
| `netRevenueRetentionOf(history, month, asOf?)` | `(start + expansion - contraction - churned) / start`. Null when MRR at the start is 0. |
| `arpuOf(history, asOf)` | MRR divided by the paying customers on the day. |
| `ltvOf(history, asOf)` | `arpuOf` divided by the average `customerChurnRateOf` of the six months before. Null when that average is 0. |
| `trialsOf(history, month, asOf)` | `Trials`: `started`, `decided`, `converted`, `conversionRate` and `active`. A subscription had a trial when its `trialEndsAt` is set. |
| `trialsDecidedOf(history, month, asOf)` | `TrialsDecided`: the trials that ended in the month, and how many reached the status `active`. `conversionRate` is null when no trial was decided. |
| `monthDetailOf(history, month, asOf)` | `MonthDetail`: the month's `MrrMovements`, `TrialsDecided`, three rates, `previousMonth` and `nextMonth`. Null for a month with no page. |
| `firstMonthOf(history)` | The month of the first subscription, or null. |
| `failedPaymentsOf(history, asOf)`, `overviewOf(history, asOf)` | What `failedPayments` and `overview` return, from a `History`. |
| `dayOf(at)`, `monthOf(day)`, `addMonths(month, count)`, `lastDayOf(month)` | Calendar arithmetic on days and months. |

In a month's movements a customer is `new` with zero MRR before and no
payment in any earlier month, `reactivation` with zero before and a payment
in an earlier month, `churned` with zero after, and `expansion` or
`contraction` with MRR above zero both times.

`ABOUT` holds one or two sentences on each number, such as `ABOUT.mrr`. An
app's own page passes one to the `info` attribute of a `StatCard` of
`@elements/ui`.

| Template | Import | Attributes |
|---|---|---|
| `<MovementStatement>` | `@elements/metrics-saas/templates/movement-statement` | `months`, `currency?`, `monthLink?`, `label?` |
| `<MonthStatement>` | `@elements/metrics-saas/templates/month-statement` | `totals`, `block?` (`"mrr"` or `"customers"`), `currency?`, `label?` |
| `<MrrChart>` | `@elements/metrics-saas/templates/mrr-chart` | `months`, `currency?`, `onMonth?` |
| `<MovementsChart>` | `@elements/metrics-saas/templates/movements-chart` | `months`, `currency?`, `onMonth?` |
| `<CustomersChart>` | `@elements/metrics-saas/templates/customers-chart` | `months`, `onMonth?` |

`months` is `MrrTotals[]`, which `mrrByMonth().map(totalsOf)` and
`statementOf` return, and `totals` is one of them.
`onMonth: (month: string) => unknown` is called with the month a person
clicks. `monthLink: (month: string) => string` returns the address of the
app's month page.

## Hooks

The package awaits each hook, and calls `subscriptions` and
`subscriptionChanges` on each page load. It stores nothing.

| Hook | Type | Returns |
|---|---|---|
| `authorize` | `(action: MetricsSaasAction) => boolean \| Promise<boolean>` | Only `true` allows the action. Any other value, and no hook, throw `ForbiddenError`. An error the hook throws is thrown on unchanged. With nobody signed in the package throws `AuthError`, which an app's guard sends to sign in, and does not call the hook. |
| `subscriptions` | `() => MetricSubscription[] \| Promise<MetricSubscription[]>` | Every subscription as it is now. |
| `subscriptionChanges` | `() => MetricChange[] \| Promise<MetricChange[]>` | One row for each subscription when it was added, and one each time its status, price or quantity changed. A row describes the subscription from `occurredAt` until the next row of the same subscription. |

An app with no `@elements/billing` writes these rows itself:

```ts
interface MetricSubscription {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  productName: string;
  status: string; // compared with MetricStatus
  amountCents: number; // the price for one, each interval
  interval: string | null; // "month" or "year"
  quantity: number;
  currency: string;
  startedAt: Date;
  trialEndsAt: Date | null;
  currentPeriodEndsAt: Date | null;
  canceledAt: Date | null;
  endedAt: Date | null; // from this day on the subscription adds nothing to MRR
  recurringCents: number; // what the subscription adds per month now
}

interface MetricChange {
  subscriptionId: string;
  occurredAt: Date;
  status: string;
  amountCents: number | null;
  interval: string | null;
  currency: string | null;
  quantity: number;
  recurringCents: number; // what the subscription added per month from occurredAt on
}
```

`productName`, `amountCents`, `interval` and `quantity` are shown as the
customer's plan. No number is computed from them.

## Pages

Each import path starts with `@elements/metrics-saas/pages/`. The folder
exports `load` (default), the data type and the links type, and `/template`
exports the tag. Each `load` checks `MetricsSaasAction.Read`.

| Folder | Tag | Data type | Required links | Accepts `null` |
|---|---|---|---|---|
| `overview` | `<Overview>` | `OverviewData` | | `month`, `movement` |
| `movement` | `<Movement>` | `MovementData` | `overview` | `month` |
| `month` | `<Month>` | `MonthData` | `overview`, `month` | `movement`, `customer` |

`month` is `(month: string) => string`, given a month as `"2026-08"`.
`customer` is `(id: string) => string`, given the `customerId` of a row, for
the app's page of one customer. `overview` and `movement` are a `string`.

`load` of `month` throws a `NotFoundError` when `req.params.month` is not a
month that has a page. The overview page reads the queries `page`, `pastDue`
and `trials`, each a page of 25 rows of one table. The month page reads
`page` and `kind`, one of `new`, `expansion`, `reactivation`, `contraction`
and `churned`.

## Configuration

`configure(opts?: MetricsSaasOptions, hooks?: MetricsSaasHooks): void`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `currency` | `string` | `"USD"` | The currency every amount is written in. A row whose `currency` is another one adds nothing to MRR. |

## Permissions

| `MetricsSaasAction` | Asked for by |
|---|---|
| `Read` | The `load` function of each page. The functions under Exports do not call `authorize`. |

## Enums

| Enum | Members |
|---|---|
| `MetricStatus` | `Trialing = "trialing"`, `Active = "active"`, `PastDue = "pastDue"`. A row with any other status is a subscription that is not running. |
| `MetricsSaasAction` | `Read` |

`MovementKind` is a type: `"new"`, `"expansion"`, `"reactivation"`,
`"contraction"` or `"churned"`.

## Tests

`elements test` runs the package's tests. No test reads a database.
