# @elements/metrics-saas

The numbers of a subscription business: monthly recurring revenue (MRR), the
movements of MRR in each month, churn, net revenue retention, average revenue
per customer, lifetime value, trials and revenue at risk, with two pages that
show them. The package has no table and imports no other catalog package. The
app passes two hooks that return the subscriptions and their history, each
row with `recurringCents`, the amount the row adds to recurring revenue per
month. The package adds those amounts up and never computes one from a price.

Money is an integer number of cents. A day is a calendar day written
`"2026-12-22"`, a month is written `"2026-12"`, and a rate is a fraction:
`0.05` is 5%.

## Integration

### Install

```bash Terminal
elements install @elements/metrics-saas
```

### Config Keys

No key must be set. The one option, `currency`, has a working default, listed
under "Configuration".

### Setup

```ts setup/packages.ts
import { session } from "@elements/app";
import * as metricsSaas from "@elements/metrics-saas";

metricsSaas.configure({}, {
  authorize: () => session.isLoggedIn(),
  subscriptions: () => [],
  subscriptionChanges: () => [],
});
```

The pages refuse every request without `authorize`, and throw an `Error` that
names the hook without `subscriptions` or `subscriptionChanges`. With
`() => []` every number on the pages is zero. The package stores nothing: it
calls both hooks on each page load and computes every number from their rows.

### Routes

This one page works by itself: the overview page.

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
import "#app/shared/styles/page.css";
import type { OverviewData } from "@elements/metrics-saas/pages/overview";
import { Overview } from "@elements/metrics-saas/pages/overview/template";

<html lang="en" (
  data: OverviewData,
)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <Overview {data} links={{ month: null, movement: null }} />
  </body>
</html>
```

With `month: null` a click on a month of a chart opens nothing and the
movements table has no button to the month. With `movement: null` the MRR
chart has no "View statement" button.

The month page shows the movement of MRR in one month as a statement, from
starting MRR to ending MRR, and lists the customers whose MRR changed in the
month. Its wrapper page has the same two files, with `load` from
`@elements/metrics-saas/pages/month`, the type `MonthData` and the tag
`<Month>`. Its route line and its `links`:

```ts index.ts
import metricsMonth from "#app/pages/metrics/month";

app.route("/metrics/months/:month", metricsMonth);
```

```ehtml app/pages/metrics/month/template.ehtml
<Month
  {data}
  links={{
    overview: "/metrics",
    month: (month: string) => `/metrics/months/${month}`,
    movement: "/metrics/movement",
    customer: null,
  }}
/>
```

The movement page shows the MRR movements of the last twelve months as a
chart, and under it as a statement with a column for each month. Its wrapper
page has the same two files, with `load` from
`@elements/metrics-saas/pages/movement`, the type `MovementData` and the tag
`<Movement>`. Its route line and its `links`:

```ts index.ts
import metricsMovement from "#app/pages/metrics/movement";

app.route("/metrics/movement", metricsMovement);
```

```ehtml app/pages/metrics/movement/template.ehtml
<Movement
  {data}
  links={{
    overview: "/metrics",
    month: (month: string) => `/metrics/months/${month}`,
  }}
/>
```

The same `month` function replaces the `null` of the overview page, and
`"/metrics/movement"` replaces its `movement: null`. An app that does not
route the movement page passes `movement: null` to the month page too. `month`
is given a month as `"2026-08"`. `customer` is the app's page for one
customer and is given the customer's id, a UUID with `@elements/billing`.
With `null` a customer's name is text with no link. An app that routes
billing's customer page at `/billing/customers/:id` passes
``customer: (id: string) => `/billing/customers/${id}` ``.

### Menu

- Path: `/metrics`
- Label: "Metrics"
- Icon: `trending-up`

- Path: `/metrics/movement`
- Label: "MRR Movement"
- Icon: `list-ordered`

### Hooks

`subscriptions` and `subscriptionChanges` are the two hooks the package
cannot work without. An app with no package that stores subscriptions returns
`[]` from both, as in "Setup". An app with `@elements/billing` returns
billing's rows, and passes the two functions below in place of the two
`() => []`. `billing.recurringCents(row)` computes the amount from the row's
status, price, interval and quantity, so recurring revenue has billing's
definition.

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

`elements scaffold show saas` describes the saas scaffold, which uses this
package in `setup/packages.ts` and `app/pages/metrics-month/template.ehtml`.

## Exports

Each function is exported from `@elements/metrics-saas`, and each type and
enum also from `@elements/metrics-saas/models`. The first five functions
have the `@server` build tag and call the hooks. A day left out is today.

| Function | Returns |
|---|---|
| `loadHistory()` | `History`. Calls each of the two hooks once and arranges the rows for the functions that take a `History`. |
| `mrrByMonth(months = 12, asOf?)` | `MrrMovements[]`: the movements of each of the last months, the oldest first. |
| `failedPayments(asOf?)` | `FailedPayments` (`{ asOf, atRiskCents, subscriptions }`): the subscriptions whose status is `pastDue` now, each `{ subscriptionId, customerId, customerName, customerEmail, monthlyCents }`, and `atRiskCents`, the sum. The package reads no payment, so a payment that failed is known only from the `pastDue` status of its subscription. |
| `overview(asOf?)` | `Overview`: one `Stat` (`{ value, previous, change }`) for each of `mrr`, `arr`, `payingCustomers`, `arpu`, `ltv`, `netRevenueRetention`, `customerChurnRate`, `revenueChurnRate`, `trialConversionRate` and `revenueAtRisk`. A money or count `Stat` is taken on `asOf` and compared with the last day of the month before. A rate `Stat` is the month of `asOf` up to `asOf`, compared with the month before. |
| `today()` | Today on the app server's clock, as its local day. |

The functions below read no hook and no clock. Each takes a `History`, which
`historyOf({ subscriptions, changes, currency?, readAt? })` builds from rows.

| Function | Returns |
|---|---|
| `mrrOf(history, asOf)` | MRR when the day ends. From the day of `readAt` on, the MRR of a subscription is the `recurringCents` of its row from `subscriptions`. On an earlier day it is the `recurringCents` of the subscription's last row of history on or before that day. A `pastDue` subscription counts. |
| `payingCustomersOf(history, asOf)` | The count of customers whose MRR is above zero on the day. |
| `mrrMovementsOf(history, month, asOf?)` | `MrrMovements`: the change of MRR in the month, in five groups. Each customer's MRR on the last day of the month before is compared with the customer's MRR on the last day of the month, or on `asOf` when that day comes first. `new`: zero before, and the customer never paid before the month. `reactivation`: zero before, and the customer paid in an earlier month. `churned`: zero after. `expansion` and `contraction`: above zero both times, higher or lower after. `endCents = startCents + newCents + expansionCents + reactivationCents - contractionCents - churnedCents`. The other members are `month`, a count of customers for each amount (`startCustomers`, `endCustomers`, `newCustomers`, `expandedCustomers`, `reactivatedCustomers`, `contractedCustomers`, `churnedCustomers`) and `customers`: every customer whose MRR changed, the largest change first, each a `CustomerMovement` (`{ customerId, customerName, customerEmail, kind, startCents, endCents, changeCents, before, after }`), where `before` and `after` are the plans the customer paid for, each `{ productName, amountCents, interval, quantity }`. |
| `mrrByMonthOf(history, months, asOf)` | `MrrMovements[]`, the oldest month first. |
| `totalsOf(movements)` | `MrrTotals`: the numbers of a month's movements without `customers`, for a chart. |
| `movementPageOf(movements, page, kind?)` | `Paged<CustomerMovement>` (`{ rows, total, page, pageSize }`): one page of 25 of a month's `customers`, all of them or those of one `MovementKind`. A page past the last page is the last page. |
| `movementKindOf(value)` | The `MovementKind` a query value names, or undefined. |
| `pageOf(rows, page, pageSize?)` | `Paged<T>`: one page of a list that is already in order. |
| `customerChurnRateOf(history, month, asOf?)` | The customers who paid at the start of the month and pay nothing at the end, divided by the customers who paid at the start. 0 when no customer paid at the start. |
| `revenueChurnRateOf(history, month, asOf?)` | Churned MRR plus contraction MRR, divided by MRR at the start of the month. 0 when MRR at the start is 0. |
| `netRevenueRetentionOf(history, month, asOf?)` | `(start + expansion - contraction - churned) / start`. Null when MRR at the start is 0. |
| `arpuOf(history, asOf)` | MRR divided by the paying customers on the day, rounded to a cent. 0 with no paying customer. |
| `ltvOf(history, asOf)` | `arpuOf` on `asOf` divided by the average `customerChurnRateOf` of the six calendar months before the month of `asOf`. Null when that average is 0. |
| `trialsOf(history, month, asOf)` | `Trials`. A subscription had a trial when its `trialEndsAt` is set. `started`: the trials whose `startedAt` is in the month. `decided`, `converted` and `conversionRate`: the result of `trialsDecidedOf`. `active`: the subscriptions whose status is `trialing` now. |
| `trialsDecidedOf(history, month, asOf)` | `TrialsDecided`: the trials whose outcome became known in the month, up to `asOf`. A trial is decided on the day of `trialEndsAt`, or on the day the subscription ended when that came first. A decided trial converted when a row of its history has the status `active` on or before `asOf`, or the subscription has that status now. `conversionRate` is `converted / decided`, and null when no trial was decided. |
| `monthDetailOf(history, month, asOf)` | `MonthDetail`: the month's `MrrMovements`, its `TrialsDecided`, its three rates, `previousMonth` and `nextMonth`. Null for text that is not a month, a month after the month of `asOf`, and a month before the first subscription. |
| `firstMonthOf(history)` | The month of the first subscription, or null. |
| `failedPaymentsOf(history, asOf)`, `overviewOf(history, asOf)` | What `failedPayments` and `overview` return, from a `History`. |
| `dayOf(at)`, `monthOf(day)`, `addMonths(month, count)`, `lastDayOf(month)` | Calendar arithmetic on days and months. `dayOf` gives the day of a time on the app server's clock. |
| `statementOf(history, month, asOf, months = 12)` | `MrrTotals[]`: the movements of the month and of the months before it, the oldest first, with no month before the first subscription. The ending MRR of a month is the starting MRR of the next. `STATEMENT_MONTHS` is the 12. |
| `netNewMrrOf(totals)` | `newCents + expansionCents + reactivationCents - contractionCents - churnedCents`: the change of MRR over the month. |
| `statementSums(totals)` | True when `startCents` plus `netNewMrrOf(totals)` is `endCents`, and `startCustomers + newCustomers + reactivatedCustomers - churnedCustomers` is `endCustomers`. |

`ABOUT` holds one or two sentences on each number of the two pages, such as
`ABOUT.mrr` and `ABOUT.churnedMrr`. The pages show each sentence behind the
info button of the number's card or row, and an app's own page passes one to
the `info` attribute of a `StatCard` of `@elements/ui`.

| Template | Import | Attributes |
|---|---|---|
| `<MovementStatement>` | `@elements/metrics-saas/templates/movement-statement` | `months`, `currency?`, `monthLink?`, `label?` |
| `<MonthStatement>` | `@elements/metrics-saas/templates/month-statement` | `totals`, `block?`, `currency?`, `label?` |
| `<MrrChart>` | `@elements/metrics-saas/templates/mrr-chart` | `months`, `currency?`, `onMonth?` |
| `<MovementsChart>` | `@elements/metrics-saas/templates/movements-chart` | `months`, `currency?`, `onMonth?` |
| `<CustomersChart>` | `@elements/metrics-saas/templates/customers-chart` | `months`, `onMonth?` |

`months` is `MrrTotals[]`, which `mrrByMonth().map(totalsOf)` returns.
`onMonth: (month: string) => unknown` is called with the month a person
clicks. `<MovementStatement>` takes the same `months`, or the result of
`statementOf`. `monthLink: (month: string) => string` returns the address of
the app's month page, and with it each month's name and each movement's
figure is a link. `<MonthStatement>` takes one month of `months` as `totals`
and draws one block of that month alone: `block="mrr"`, from starting MRR to
ending MRR, or `block="customers"`, from starting customers to ending
customers. The figure of each movement is the query link
`?kind=new`, which the month page reads.

## Hooks

The package waits for each hook, so a hook can be `async`.

| Hook | Type | Returns |
|---|---|---|
| `authorize` | `(action: MetricsSaasAction) => boolean \| Promise<boolean>` | `true` to allow the action. Any other value refuses with a `ForbiddenError`, and so does no hook. An error the hook throws, such as an `AuthError`, is thrown on unchanged. |
| `subscriptions` | `() => MetricSubscription[] \| Promise<MetricSubscription[]>` | Every subscription as it is now. |
| `subscriptionChanges` | `() => MetricChange[] \| Promise<MetricChange[]>` | Every row of the subscriptions' history: one row for each subscription when it was added, and one each time its status, price or quantity changed. A row describes the subscription from `occurredAt` until the next row of the same subscription. |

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

The pages write `productName`, `amountCents`, `interval` and `quantity` as
the customer's plan, such as "Team plan, $99 a month × 3". No number is
computed from them.

## Pages

| Folder | Tag | Data type | Links type | `load` checks |
|---|---|---|---|---|
| `pages/overview` | `<Overview>` | `OverviewData` | `OverviewLinks` | `MetricsSaasAction.Read` |
| `pages/movement` | `<Movement>` | `MovementData` | `MovementLinks` | `MetricsSaasAction.Read` |
| `pages/month` | `<Month>` | `MonthData` | `MonthLinks` | `MetricsSaasAction.Read`, then throws a `NotFoundError` when `req.params.month` is not a month that has a page |

```ts
interface OverviewLinks {
  month: ((month: string) => string) | null;
  movement: string | null;
}

interface MovementLinks {
  overview: string;
  month: ((month: string) => string) | null;
}

interface MonthLinks {
  overview: string;
  month: (month: string) => string;
  movement: string | null;
  customer: ((id: string) => string) | null;
}
```

Every data type has `title`, which the page writes as its `<h1>`: `"Metrics"`
on the overview page and the month in words, such as `"August 2026"`, on the
month page.

The overview page has three tables, each one page of 25 rows: the customers
whose MRR changed this month (`?page=`), the subscriptions that are past due
(`?pastDue=`) and the trials that are running (`?trials=`). The month page
has one table of the customers whose MRR changed (`?page=`), with a filter by
movement (`?kind=`, one of `new`, `expansion`, `reactivation`, `contraction`
and `churned`), and a table that works out the month's trial conversion,
customer churn, revenue churn and net revenue retention.

## Configuration

`configure(opts?: MetricsSaasOptions, hooks?: MetricsSaasHooks): void`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `currency` | `string` | `"USD"` | The currency every amount is written in. A row whose `currency` is another one adds nothing to MRR. |

## Permissions

| `MetricsSaasAction` | Functions that pass it |
|---|---|
| `Read` | The `load` function of each page. The functions under "Exports" do not call `authorize`. |

## Enums

| Enum | Members |
|---|---|
| `MetricStatus` | `Trialing = "trialing"`, `Active = "active"`, `PastDue = "pastDue"`. The statuses the package compares a row's `status` with. A row with any other status is a subscription that is not running. |
| `MetricsSaasAction` | `Read` |

## Tests

`src/metrics.test.ts` checks each function over arrays written in the file.
`src/history.test.ts` checks that a change of plan leaves the months before
the change as they were, and the paging. `src/test.ts` and
`src/authorize-async.test.ts` check the `authorize` hook and the two pages.
`src/fixtures.ts` holds the invented rows. No test reads a database.
