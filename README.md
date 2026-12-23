# @elements/metrics-saas

The numbers of a subscription business: monthly recurring revenue (MRR), the
movements of MRR in each month, churn, net revenue retention, average revenue
per customer, lifetime value, trials and revenue at risk. The package comes
with two pages. The overview page draws these numbers as stat cards, charts
and tables. A click on a month of a chart opens the month page, which lists
the customers whose MRR changed in that month.

The package imports no other catalog package. The app passes two hooks: one
returns every subscription as it is now, and one returns every row of the
subscriptions' history. Each row arrives with `recurringCents`, the amount the
row adds to recurring revenue per month. The package adds those amounts up and
never computes one from a price, an interval and a quantity, so recurring
revenue keeps the one definition of the package that stores the subscriptions.

Money is an integer number of cents. A day is a UTC day written
`"2026-12-22"`, and a number "on" a day is the number at the end of that day.
A month is a calendar month written `"2026-12"`. A rate is a fraction: `0.05`
is 5%.

## Integration

Each block below is copied from the `saas` scaffold, where the build
type checks it.

### Install

```bash Terminal
elements install @elements/metrics-saas
```

The package has no table and reads every subscription through two hooks, so
the app also needs a package that stores subscriptions. The `saas` scaffold
installs `@elements/billing`.

### Config Keys

The app's `config.jsoc` needs no section for this package. The package has
one option, `currency`, which is `"USD"` by default, and the `configure` call
below passes billing's currency in its place. The package has no path
option: the app's `index.ts` routes the two pages, and the app's wrapper
templates pass each page its links.

### Setup

The call goes in the app's `setup/packages.ts`, after `billing.configure`.
The web server, the job worker and the tests all run that file.

```ts setup/packages.ts
import * as billing from "@elements/billing";
import * as metricsSaas from "@elements/metrics-saas";
import { authorizeMetricsSaas } from "#app/shared/guard";

metricsSaas.configure(
  { currency: billing.billingOptions().currency },
  {
    authorize: authorizeMetricsSaas,
    subscriptions: () =>
      billing.listSubscriptions().map((row) => ({ ...row, recurringCents: billing.recurringCents(row) })),
    subscriptionChanges: () =>
      billing.listSubscriptionChanges().map((row) => ({ ...row, recurringCents: billing.recurringCents(row) })),
  },
);
```

### Routes

The package has two pages and no router. The app routes both in `index.ts`,
at paths the app chooses. The route of the month page has a `:month`
segment, which the page's `load` reads.

```ts index.ts
import metrics from "#app/pages/metrics";
import metricsMonth from "#app/pages/metrics-month";

app.route("/b/metrics", metrics);
app.route("/b/metrics/months/:month", metricsMonth);
```

Each route is a wrapper page of the app: a folder with two files. `index.ts`
calls the package's `load(req, res)`, and `template.ehtml` holds `<html>`,
the app's layout and the package's template. The month page of the `saas`
app is below. `shellFor`, `Shell`, `SiteLayout`, the favicon and `style.css`
are the app's own files.

The wrapper template passes the package's template its `links`: the address
of each page the package's page links to, written with the paths of the
routes above. `links.overview` is the overview page. `links.month` is given
a month, such as `2026-08`, and returns that month's page. `links.customer`
is given a customer's id and returns the app's page for that customer, which
in this app is the customer page of `@elements/billing`.

```ts app/pages/metrics-month/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/metrics-saas/pages/month";
import { shellFor } from "#app/shared/shell";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({
    shell: shellFor(req),
    data: load(req, res),
  });
}
```

```ehtml app/pages/metrics-month/template.ehtml
import "./style.css";
import favicon from "#app/shared/assets/favicons/favicon.svg";
import type { MonthData } from "@elements/metrics-saas/pages/month";
import { Month } from "@elements/metrics-saas/pages/month/template";
import { Shell } from "#app/shared/site";
import { SiteLayout } from "#app/shared/templates/site-layout";

<html lang="en" class="page-metrics-month" (
  shell: Shell = { sidebarOpen: true, userName: "" },
  data: MonthData,
)>
  <head>
    <title>{data.title}</title>
    <meta name="description" content="What moved recurring revenue in one month, customer by customer.">
    <link rel="icon" type="image/svg+xml" href={favicon} />
  </head>
  <body>
    <SiteLayout {shell} active="metrics">
      <Month
        {data}
        links={{
          overview: "/b/metrics",
          month: (month) => `/b/metrics/months/${month}`,
          customer: (id) => `/b/billing/customers/${id}`,
        }}
      />
    </SiteLayout>
  </body>
</html>
```

The overview page has the same two files. Its `index.ts` imports `load` from
`@elements/metrics-saas/pages/overview`, and its template imports `Overview`
and the data type `OverviewData`. `<Overview>` takes one link:

```ehtml app/pages/metrics/template.ehtml
<Overview
  {data}
  links={{
    month: (month) => `/b/metrics/months/${month}`,
  }}
/>
```

### Menu

The overview page has one menu entry, in the list of the app's menu file,
`app/shared/templates/site-layout/index.ehtml`. The month page has no entry,
because the overview page links to each month.

```ts app/shared/templates/site-layout/index.ehtml
{ page: "metrics", label: "Metrics", href: "/b/metrics", icon: "trending-up" },
```

### Hooks

The package has three hooks, and the `configure` call above passes all
three.

`subscriptions` and `subscriptionChanges` connect the package to
`@elements/billing`. `subscriptions` returns every subscription as it is
now, and `subscriptionChanges` returns every row of the subscriptions'
history. Each hook returns billing's rows with one field added,
`recurringCents`: the amount the row adds to recurring revenue per month.
`billing.recurringCents(row)` computes the amount from the row's status,
price, interval and quantity, so recurring revenue has one definition, which
is billing's. Without the two hooks the pages throw an `Error` that names
the hook to pass.

`authorize` connects the package to the package that signs people in. The
package passes the hook a `MetricsSaasAction` and allows the action only
when the hook returns `true`. The `saas` scaffold keeps one row for each action
in `app/shared/guard.ts`, and `@elements/auth` checks the signed-in user's
roles. `FINANCE` is the app's list of role names, `["employee", "finance"]`.

```ts app/shared/guard.ts
import * as auth from "@elements/auth";
import { MetricsSaasAction } from "@elements/metrics-saas/models";
import { FINANCE } from "./access";

const SAAS_METRICS: Record<MetricsSaasAction, string[]> = {
  [MetricsSaasAction.Read]: FINANCE,
};

/** @server */
export function authorizeMetricsSaas(action: MetricsSaasAction): boolean {
  auth.requireRoles(SAAS_METRICS[action]);

  return true;
}
```

## Tables

The package has no table, no migration and no Postgres enum. It writes no
rows.

## Enums

`MetricStatus` holds the three statuses the metrics compare a row's `status`
with: `Trialing = "trialing"`, `Active = "active"` and
`PastDue = "pastDue"`. A row with any other status is a subscription that is
not running. `MetricsSaasAction` is the enum of actions, below.

## Definitions

MRR is monthly recurring revenue. The package computes the MRR of a day
from the rows the two hooks return.

- From the day the subscriptions were read on, the MRR of a subscription is
  the `recurringCents` of its row from the `subscriptions` hook.
  `loadHistory()` reads the rows at the moment it is called, so today's MRR is
  the sum of those amounts.
- On an earlier day, the MRR of a subscription is the `recurringCents` of its
  last row of history on or before that day. A change of price or quantity is
  an expansion or a contraction in the month of the row that records it, and
  the months before that row keep their numbers.
- A subscription with no row of history by a day adds nothing on that day.
- A row whose `currency` is not the `currency` option adds nothing.
- A `pastDue` subscription counts in MRR when its `recurringCents` is above
  zero, and is listed as revenue at risk.

## Configuration

"Integration" above has the `configure` call as an app writes it, the routes
and the config keys. The types of the call are below.

```ts
function configure(opts?: MetricsSaasOptions, hooks?: MetricsSaasHooks): void;
function metricsSaasOptions(): Required<MetricsSaasOptions>;

interface MetricsSaasOptions {
  currency?: string; // the currency of every amount, "USD" by default
}

interface MetricsSaasHooks {
  authorize?: (action: MetricsSaasAction) => boolean | Promise<boolean>;
  subscriptions?: () => MetricSubscription[] | Promise<MetricSubscription[]>;
  subscriptionChanges?: () => MetricChange[] | Promise<MetricChange[]>;
}

enum MetricsSaasAction {
  Read,
}
```

`currency` is the currency every amount is written in. A subscription or a row
of history whose `currency` is another one adds nothing to MRR, so no sum
mixes two currencies.

## Hooks

The package waits for each hook, so a hook can query the database.

`authorize` is given a `MetricsSaasAction` and must return `true` to allow the
current session. "Hooks" in "Integration" has the function the `saas` scaffold
passes.

When the hook returns nothing, `false` or any other value, and when the app
passes no `authorize`, the `load` function of each page throws a
`ForbiddenError` before a data hook is called. An error the hook throws, such
as an `AuthError` for a signed-out person, passes through unchanged.

`subscriptions` returns every subscription as it is now:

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
  endedAt: Date | null;
  recurringCents: number; // what the subscription adds per month now
}
```

`subscriptionChanges` returns every row of the subscriptions' history: one row
for each subscription at the moment it was added, and one row each time its
status, price or quantity changed. A row describes the subscription from
`occurredAt` until the next row of the same subscription.

```ts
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

The pages write `productName`, `amountCents`, `interval` and `quantity` as the
customer's plan, such as "Team plan, $99 a month × 3". No number is computed
from them. `loadHistory()` throws an `Error` that names the function to pass
when the app passed no `subscriptions` or no `subscriptionChanges`.

## Permissions

| Action | Allows | Functions that pass it |
|---|---|---|
| `MetricsSaasAction.Read` | Open the overview page and the month page and read every number on them. | The `load` function of each page: `overview`, `month` |

The functions under "Exports" do not call `authorize`. They take
plain arguments and return numbers, and the app decides who calls them.

## Exports

### Services

Every function has the `@server` build tag. A day or month left out is
today's.

| Function | Result |
|---|---|
| `loadHistory(): History` | Calls the `subscriptions` hook and the `subscriptionChanges` hook once each and arranges the rows for the functions under "Calculations", with the `currency` option and the moment of the read. A page or a function that needs several numbers calls it once and passes the result on. |
| `mrrByMonth(months = 12, asOf?: Day): MrrMovements[]` | The movements of each of the last months, the oldest first, ending with the month of `asOf`. |
| `failedPayments(asOf?: Day): FailedPayments` | The subscriptions whose status is `pastDue` now, each with its MRR, and `atRiskCents`, the sum. |
| `overview(asOf?: Day): Overview` | One `Stat` (`{ value, previous, change }`) for each of `mrr`, `arr`, `payingCustomers`, `arpu`, `ltv`, `netRevenueRetention`, `customerChurnRate`, `revenueChurnRate`, `trialConversionRate` and `revenueAtRisk`. A money or count `Stat` is taken on `asOf` and compared with the last day of the month before. A rate `Stat` is the month of `asOf` up to `asOf`, compared with the month before. `trialConversionRate.value` is null while no trial has ended in the month of `asOf`. `revenueAtRisk.previous` is null, because revenue at risk is computed from the status a subscription has now. |
| `today(): Day` | Today as a UTC day. |

### Calculations

These functions read no database, no hook and no clock, so a test passes
arrays written in the test file. `historyOf` takes
`{ subscriptions, changes, currency?, readAt? }`. `readAt` is the moment the
subscriptions were read: from the day of `readAt` on, MRR is the
`recurringCents` of each subscription's row. With no `readAt`, every day is
computed from the rows of history.

```ts
historyOf(records: Records): History;
mrrOf(history: History, asOf: Day): number;
payingCustomersOf(history: History, asOf: Day): number;
mrrMovementsOf(history: History, month: Month, asOf?: Day): MrrMovements;
mrrByMonthOf(history: History, months: number, asOf: Day): MrrMovements[];
totalsOf(movements: MrrMovements): MrrTotals;
movementPageOf(movements: MrrMovements, page: number, kind?: MovementKind): Paged<CustomerMovement>;
movementKindOf(value: unknown): MovementKind | undefined;
pageOf<T>(rows: T[], page: number, pageSize?: number): Paged<T>;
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

| Function | Result |
|---|---|
| `mrrOf` | MRR when the day `asOf` ends, as "Definitions" says. |
| `mrrMovementsOf` | The change of MRR in the month, in five groups. Each customer's MRR on the last day of the month before is compared with the customer's MRR on the last day of the month, or on `asOf` when that day comes first. `new`: zero before, and the customer never paid before the month. `reactivation`: zero before, and the customer paid in an earlier month. `churned`: zero after. `expansion` and `contraction`: above zero both times, higher or lower after. `endCents = startCents + newCents + expansionCents + reactivationCents - contractionCents - churnedCents` exactly. `customers` lists every customer whose MRR changed, the largest change first, and customers with the same change in the order of their ids. |
| `totalsOf` | The numbers of a month's movements without `customers`: what a chart reads. |
| `movementPageOf` | One page of 25 of a month's `customers`, all of them or those of one movement. A page past the last page is the last page. `pageOf` does the same for any list that is already in order. |
| `customerChurnRateOf` | The customers who paid at the start of the month and pay nothing at the end, divided by the customers who paid at the start. 0 when no customer paid at the start. |
| `revenueChurnRateOf` | Churned MRR plus contraction MRR, divided by MRR at the start of the month. Expansion is not subtracted. 0 when MRR at the start is 0. |
| `netRevenueRetentionOf` | `(start + expansion - contraction - churned) / start`: MRR at the end of the month from the customers who paid at the start, divided by MRR at the start. Null when MRR at the start is 0. |
| `arpuOf` | MRR divided by the paying customers on the day, rounded to a cent. 0 with no paying customer. |
| `ltvOf` | `arpuOf` on `asOf` divided by the average `customerChurnRateOf` of the six calendar months before the month of `asOf`. Null when that average is 0. |
| `trialsOf` | A subscription had a trial when its `trialEndsAt` is set. `started`: the trials whose `startedAt` is in the month. `decided`, `converted` and `conversionRate`: the result of `trialsDecidedOf`. `active`: the subscriptions whose status is `trialing` now, each with the day `trialEndsAt` falls on and its plan. |
| `trialsDecidedOf` | The trials whose outcome became known in the month, up to `asOf`. A trial is decided on the day of `trialEndsAt`, or on the day the subscription ended when that came first, so a trial counts in the month its trial ended. A trial that is still running is decided in no month. A decided trial converted when a row of its history has the status `active` on or before `asOf`, or the subscription has that status now. `conversionRate` is `converted / decided`, and null when no trial was decided in the month. |

`trialsOf`, `overviewOf` and `monthDetailOf` all take `decided`, `converted`
and the rate from `trialsDecidedOf`, so the overview page and the month page
show the same trial conversion for a month. Example: a trial that started on
May 20 and ended on June 3 with the status `active` is one of June's converted
trials, and of May's numbers it is only in `started`.

`monthDetailOf` returns the month's `MrrMovements`, its `TrialsDecided`, its
three rates, `previousMonth` and `nextMonth`. It is null for text that is not
a month such as `"2026-08"`, for a month after the month of `asOf`, and for a
month before the first subscription. `firstMonthOf` is the month of the first
subscription.

Each `CustomerMovement` has `before` and `after`: the plans the customer paid
for on the last day of the month before and at the end of the month. Each is
a list of `PlanHeld` (`{ productName, amountCents, interval, quantity }`), one
for each subscription that was paying, and is empty when the customer paid
nothing. On a past day, `amountCents`, `interval` and `quantity` come from the
row of history in force on that day. A row of history has no product name, so
`productName` is the subscription's `productName` when the row has the price
the subscription has now, and `""` for another price. The month page writes a
plan with no name as the amount alone, such as "$100 a month".

The types `Records`, `MetricSubscription`, `MetricChange`, `MetricStatus`,
`MrrMovements`, `MrrTotals`, `CustomerMovement`, `MovementKind`, `PlanHeld`,
`Paged`, `Trials`, `TrialsDecided`, `ActiveTrial`, `FailedPayments`,
`PastDue`, `Stat`, `Overview` and `MonthDetail` are exported from
`@elements/metrics-saas` and from `@elements/metrics-saas/models`.
`OverviewData` and `MonthData` are exported from their pages,
`@elements/metrics-saas/pages/overview` and
`@elements/metrics-saas/pages/month`.

## Pages

The package has no router and no `<html>` page. Each page is one folder under
`src/pages` with two files. `index.ts` exports the page's data type and a
default `load(req, res)` function, which calls `authorize`, calls
`loadHistory()` once and returns the data. `template.ehtml` exports one
template that takes the data in its `data` attribute and the page's links in
its `links` attribute, and holds the content of the page. Both attributes are
required. `index.ts` also exports the type of `links`:

```ts
// @elements/metrics-saas/pages/overview
interface OverviewLinks {
  month: (month: string) => string;
}

// @elements/metrics-saas/pages/month
interface MonthLinks {
  overview: string;
  month: (month: string) => string;
  customer: (id: string) => string;
}
```

| Page folder | Tag | Data type | Links type | Route in the app | What `load` checks |
|---|---|---|---|---|---|
| `overview` | `<Overview>` | `OverviewData` | `OverviewLinks` | A path the app chooses, such as `/metrics` | `authorize(MetricsSaasAction.Read)` |
| `month` | `<Month>` | `MonthData` | `MonthLinks` | A path the app chooses with a `:month` segment, such as `/metrics/months/:month` | `authorize(MetricsSaasAction.Read)`, then throws a `NotFoundError` when `req.params.month` is not a month that has a page |

Every data type has `title`, for the app's `<title>` and the page's `<h1>`:
`"Metrics"` on the overview page and the month in words, such as
`"August 2026"`, on the month page.

The package has no SQL, so each table is paged from the list `load` computed
for the request: `load` returns 25 rows of the list and the count of all of
them, and the page number is in the query string.

**The overview page.** A click on a month of one of its three charts opens
that month's page, at the address `links.month` returns, and so does the
button at the end of the movements table's heading. The page has three
tables: the customers whose MRR changed this month (`?page=`), the
subscriptions that are past due (`?pastDue=`) and the trials that are
running (`?trials=`). A link to a page of a table is the query alone, such
as `?page=2`, so the browser keeps the path it is at.

**The month page.** `:month` is written `"2026-08"`. From top to bottom the
page has a link back to the overview page (`links.overview`), the month in
words with buttons for the month before and the month after (`links.month`),
the movement of MRR as an equation
(start of month, plus new, expansion and reactivation, minus contraction and
churned, equals end of month) with the count of customers under each amount,
one table of the customers whose MRR changed, each name a link to
`links.customer` of the customer's id, and a table of the month's
trial conversion, customer churn, revenue churn and net revenue retention,
each with a sentence that works the rate out with the month's numbers. The
table of customers shows one page (`?page=`) and has a filter by movement
(`?kind=`, one of `new`, `expansion`, `reactivation`, `contraction` and
`churned`). The amounts of the equation are written with cents when one of
them has cents. The current month has no button for a next month and ends
today.

"Routes" in "Integration" has the two files of an app page.

## Templates

`<Overview>` is built from smaller templates. An app places one on its own
page and passes the result of the function named in the table:

| Template | Import | Attributes |
|---|---|---|
| `<MrrChart>` | `@elements/metrics-saas/templates/mrr-chart` | `months`: `mrrByMonth()`, `currency?`, `onMonth?` |
| `<MovementsChart>` | `@elements/metrics-saas/templates/movements-chart` | `months`: `mrrByMonth()`, `currency?`, `onMonth?` |
| `<CustomersChart>` | `@elements/metrics-saas/templates/customers-chart` | `months`: `mrrByMonth()`, `onMonth?` |

`months` is typed `MrrTotals[]`. An app page that sends the months to the
browser passes `mrrByMonth().map(totalsOf)`, which leaves each month's list of
customers on the server.

The stat cards of both pages are `<StatCard>` from `@elements/ui/stat-card`.

`onMonth: (month: string) => unknown` is called with the month, `"2026-08"`,
when a person clicks it in the chart. `<Overview>` passes a function that
opens the month page.

## Tests

`src/metrics.test.ts` checks each function over arrays written in the file,
against numbers worked out in its comments. `src/history.test.ts` checks that
a change of plan leaves the months before the change as they were, that the
amounts are the `recurringCents` the rows arrived with, the paging, and that
the hooks are awaited. `src/test.ts` and `src/authorize-async.test.ts` check
the `authorize` hook and the two pages. `src/fixtures.ts` holds the invented
rows. No test reads a database.
