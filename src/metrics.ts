import {
  ActiveTrial,
  CustomerMovement,
  Day,
  FailedPayments,
  MetricChange,
  MetricStatus,
  MetricSubscription,
  Month,
  MonthDetail,
  MovementKind,
  MrrMovements,
  MrrTotals,
  Overview,
  Paged,
  PastDue,
  PlanHeld,
  Records,
  Stat,
  Trials,
  TrialsDecided,
} from "./models";

/**
 * The math of every metric, as pure functions over plain arrays. Nothing
 * here reads a database or the clock: each function is given a History and
 * the day or month to compute, so a test can check it with rows written by
 * hand.
 *
 * Recurring revenue is not defined here. Each subscription and each row of
 * a subscription's history arrives with its recurringCents, what it adds to
 * recurring revenue per month, and the metrics add those numbers up:
 *
 * - From the day the subscriptions were read (Records.readAt) on, a
 *   subscription's MRR is the recurringCents of its row.
 * - On an earlier day it is the recurringCents of the subscription's last
 *   row of history on or before that day, so a past month is told from what
 *   was true in that month. A subscription with no row by that day adds
 *   nothing.
 * - A subscription or a row priced in another currency than the records'
 *   currency adds nothing.
 * - From the day a subscription stopped on, the day of its endedAt, it
 *   adds nothing, whatever its rows say.
 *
 * A pastDue subscription still counts in MRR when its recurringCents says
 * so. failedPaymentsOf lists it as revenue at risk.
 */

/**
 * What each number of the pages is, in a sentence or two, as the functions
 * below work it out. A page shows the sentence behind the info button of
 * the number's card or of its row. A sentence changes with its function.
 *
 * Each sentence can be read alone, because a person opens one at a time:
 * none explains a term with the term itself or with an abbreviation. What
 * a subscription "pays per month" is its recurringCents, and a customer
 * "pays" when their subscriptions pay more than zero per month. A movement
 * says what the customer did first, then what is counted.
 */
export const ABOUT = {
  mrr: "Monthly recurring revenue: what every subscription pays per month today, added up. The change is against the last day of last month.",
  arr: "Annual recurring revenue: what every subscription pays per month today, added up and multiplied by 12.",
  payingCustomers:
    "The customers whose subscriptions pay more than zero per month today. A customer with two subscriptions counts once.",
  arpu: "Average revenue per customer: what every subscription pays per month today, added up and divided by the number of customers who pay.",
  netRevenueRetention:
    "What the customers who paid on the last day of last month pay per month today, divided by what they paid per month on that day. New and reactivated customers are left out.",
  customerChurnRate: "Of the customers who paid on the last day of last month, the share who pay nothing today.",
  trialConversionRate:
    "Of the trials that ended this month, the share whose subscription became active. A trial that is still running is not counted.",
  revenueAtRisk:
    "What the past due subscriptions pay per month, added up. A subscription is past due when its latest payment failed and is being tried again.",
  movements:
    "Each month compares what each customer paid per month on the last day of the month before with what they pay at its end. A customer is in one movement at most.",
  recurringRevenue: "Monthly recurring revenue: what every subscription pays per month, added up.",
  startingMrr: "What every subscription paid per month on the last day of the month before, added up.",
  newMrr:
    "Customers who started paying this month for the first time. What they pay per month at the end of the month is counted.",
  expansionMrr:
    "Customers who paid on the last day of the month before and pay more per month at the end of this month: a higher price, more seats or another subscription. The increase is counted.",
  reactivationMrr:
    "Customers who had paid in an earlier month, paid nothing on the last day of the month before and pay again. What they pay per month at the end of the month is counted.",
  contractionMrr:
    "Customers who paid on the last day of the month before and pay less per month at the end of this month, but still pay: a lower price, fewer seats or one subscription fewer. The decrease is counted.",
  churnedMrr:
    "Customers who paid on the last day of the month before and pay nothing at the end of this month: they canceled or their subscription ended. What they paid per month is counted.",
  netNewMrr:
    "New, expansion and reactivation, less contraction and churned: the change over the month in what every subscription pays per month.",
  endingMrr:
    "What every subscription pays per month on the last day of the month, added up. For the month that is not over, what they pay today.",
  customers: "A customer is counted when their subscriptions pay more than zero per month.",
  startingCustomers: "The customers who paid on the last day of the month before.",
  newCustomers:
    "The number of customers who started paying this month for the first time and pay at the end of the month.",
  reactivatedCustomers:
    "The number of customers who had paid in an earlier month, paid nothing on the last day of the month before and pay again at the end of this month.",
  churnedCustomers:
    "The number of customers who paid on the last day of the month before and pay nothing at the end of this month: they canceled or their subscription ended.",
  endingCustomers:
    "The customers who pay on the last day of the month. For the month that is not over, the customers who pay today.",
};

/* One row of a subscription's history: from this day on it adds this much,
   for this plan, with this status. */
interface Step {
  day: Day;
  cents: number;
  held: PlanHeld | null;
  status: string;
}

/* What a subscription adds on a day, and the plan it is for. */
interface State {
  cents: number;
  held: PlanHeld | null;
}

/* A subscription as the metrics see it over time. */
interface Timeline {
  id: string;
  customerId: string;

  /* The status, the recurring revenue and the plan the subscription has now. */
  status: string;
  cents: number;
  plan: PlanHeld | null;

  /* The rows of its history, the oldest first. */
  steps: Step[];

  /* The day the subscription stopped, or null while it runs. */
  end: Day | null;
  startedOn: Day;

  /* The day the trial ends or ended, or null with no trial. */
  trialEndsOn: Day | null;
  periodEndsOn: Day | null;
}

interface Person {
  name: string;
  email: string;
}

/** The records, arranged once so each metric is a short pass over them. */
export interface History {
  timelines: Timeline[];

  /* The subscriptions of each customer. */
  byCustomer: Map<string, Timeline[]>;
  people: Map<string, Person>;

  /* The first day any subscription began, or null with none. */
  firstOn: Day | null;

  /* The first day each customer added to MRR with any subscription. */
  firstPaidOn: Map<string, Day>;
  currency: string;

  /* The day the subscriptions were read, or null for records with no readAt. */
  readOn: Day | null;
}

/* Two digits of a month or a day of the month: "03" for 3. */
function two(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * The calendar day of a time on the app server's clock, "2026-12-22". The
 * day is the server's local day, in the time zone its process runs in, so
 * it is the day a page of the app prints for the same moment. A string
 * that is already a day is returned as it is.
 */
export function dayOf(at: Date | string): Day {
  if (typeof at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(at)) {
    return at;
  }

  const time = new Date(at);

  return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;
}

/** The month of a day, "2026-12". */
export function monthOf(day: Day): Month {
  return day.slice(0, 7);
}

/** The month that many months after a month. A negative count goes back. */
export function addMonths(month: Month, count: number): Month {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1 + count;

  return new Date(Date.UTC(year, index, 1)).toISOString().slice(0, 7);
}

/** The last day of a month. */
export function lastDayOf(month: Month): Day {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));

  // Day zero of the next month is the last day of this one.
  return new Date(Date.UTC(year, index, 0)).toISOString().slice(0, 10);
}

function isRunning(status: string): boolean {
  return status === MetricStatus.Trialing || status === MetricStatus.Active || status === MetricStatus.PastDue;
}

/* A price as the pages write a plan, or null for no recurring price. */
function planOf(
  productName: string,
  amountCents: number | null,
  interval: string | null,
  quantity: number,
): PlanHeld | null {
  if (amountCents === null || !interval) {
    return null;
  }

  return { productName, amountCents, interval, quantity };
}

/* A row of history as a step of its subscription. The product's name is
   written when the row has the price the subscription has now. */
function stepOf(change: MetricChange, subscription: MetricSubscription, currency: string): Step {
  const samePrice = change.amountCents === subscription.amountCents && change.interval === subscription.interval;
  const productName = samePrice ? subscription.productName : "";

  return {
    day: dayOf(change.occurredAt),
    cents: change.currency === currency ? change.recurringCents : 0,
    held: planOf(productName, change.amountCents, change.interval, change.quantity),
    status: change.status,
  };
}

/* The day a subscription stopped, or null while it runs: the day of
   endedAt. With no endedAt, a subscription whose status is not trialing,
   active or pastDue stopped on the day of canceledAt, or of its last row of
   history with no canceledAt. */
function endOf(subscription: MetricSubscription, steps: Step[]): Day | null {
  if (subscription.endedAt) {
    return dayOf(subscription.endedAt);
  }

  if (isRunning(subscription.status)) {
    return null;
  }

  if (subscription.canceledAt) {
    return dayOf(subscription.canceledAt);
  }

  return steps.length > 0 ? steps[steps.length - 1].day : null;
}

function time(at: Date | string): number {
  return new Date(at).getTime();
}

/* The rows of history of each subscription, the oldest first. */
function changesBySubscription(changes: MetricChange[]): Map<string, MetricChange[]> {
  const bySubscription = new Map<string, MetricChange[]>();
  const sorted = [...changes].sort((a, b) => time(a.occurredAt) - time(b.occurredAt));

  for (const change of sorted) {
    const list = bySubscription.get(change.subscriptionId);

    if (list) {
      list.push(change);
    } else {
      bySubscription.set(change.subscriptionId, [change]);
    }
  }

  return bySubscription;
}

/**
 * Arranges the records for the metric functions. Build it once and pass it
 * to each of them.
 */
export function historyOf(records: Records): History {
  const changes = changesBySubscription(records.changes);

  const history: History = {
    timelines: [],
    byCustomer: new Map(),
    people: new Map(),
    firstOn: null,
    firstPaidOn: new Map(),
    currency: records.currency ?? "USD",
    readOn: records.readAt ? dayOf(records.readAt) : null,
  };

  for (const subscription of records.subscriptions) {
    // A subscription priced in another currency adds nothing to a sum of
    // money in this one. It is still counted as a trial.
    const priced = subscription.currency === history.currency;
    const steps = (changes.get(subscription.id) ?? []).map((each) => stepOf(each, subscription, history.currency));
    const startedOn = dayOf(subscription.startedAt);

    const timeline: Timeline = {
      id: subscription.id,
      customerId: subscription.customerId,
      status: subscription.status,
      cents: priced ? subscription.recurringCents : 0,
      plan: planOf(subscription.productName, subscription.amountCents, subscription.interval, subscription.quantity),
      steps,
      end: endOf(subscription, steps),
      startedOn,
      trialEndsOn: subscription.trialEndsAt ? dayOf(subscription.trialEndsAt) : null,
      periodEndsOn: subscription.currentPeriodEndsAt ? dayOf(subscription.currentPeriodEndsAt) : null,
    };

    history.timelines.push(timeline);

    const others = history.byCustomer.get(subscription.customerId);

    if (others) {
      others.push(timeline);
    } else {
      history.byCustomer.set(subscription.customerId, [timeline]);
    }

    if (history.firstOn === null || startedOn < history.firstOn) {
      history.firstOn = startedOn;
    }

    if (!history.people.has(subscription.customerId)) {
      history.people.set(subscription.customerId, {
        name: subscription.customerName,
        email: subscription.customerEmail,
      });
    }

    // The first day the subscription added to MRR: its first row of history
    // that adds something, or the day it was read with no such row.
    let firstCountedOn = steps.find((step) => step.cents > 0)?.day ?? null;

    if (firstCountedOn === null && timeline.cents > 0) {
      firstCountedOn = history.readOn;
    }

    const known = history.firstPaidOn.get(subscription.customerId);

    if (firstCountedOn && (!known || firstCountedOn < known)) {
      history.firstPaidOn.set(subscription.customerId, firstCountedOn);
    }
  }

  return history;
}

/* What a subscription adds at the end of a day and the plan it is for, or
   null when it adds nothing then. From the day the subscriptions were read
   on, it is the subscription's own row. Before that day it is the last row
   of its history on or before the day. From the day it stopped on it adds
   nothing, whatever its rows say: a subscription canceled at its period's
   end keeps its status until then, and its history has no row for the end. */
function stateOn(history: History, timeline: Timeline, day: Day): State | null {
  if (timeline.end !== null && day >= timeline.end) {
    return null;
  }

  if (history.readOn !== null && day >= history.readOn) {
    return timeline.cents > 0 ? { cents: timeline.cents, held: timeline.plan } : null;
  }

  let state: Step | null = null;

  for (const step of timeline.steps) {
    if (step.day > day) {
      break;
    }

    state = step;
  }

  return state !== null && state.cents > 0 ? state : null;
}

/* A subscription's MRR at the end of a day. */
function centsOn(history: History, timeline: Timeline, day: Day): number {
  return stateOn(history, timeline, day)?.cents ?? 0;
}

/* What a customer pays for at the end of a day: one entry for each of
   their subscriptions that is paying then. */
function heldOn(history: History, customerId: string, day: Day): PlanHeld[] {
  const held: PlanHeld[] = [];

  for (const timeline of history.byCustomer.get(customerId) ?? []) {
    const state = stateOn(history, timeline, day);

    if (state !== null && state.held !== null) {
      held.push(state.held);
    }
  }

  return held;
}

/* Each paying customer's MRR at the end of a day. Customers at zero are left out. */
function customersOn(history: History, day: Day): Map<string, number> {
  const byCustomer = new Map<string, number>();

  for (const timeline of history.timelines) {
    const cents = centsOn(history, timeline, day);

    if (cents > 0) {
      byCustomer.set(timeline.customerId, (byCustomer.get(timeline.customerId) ?? 0) + cents);
    }
  }

  return byCustomer;
}

function sum(values: Iterable<number>): number {
  let total = 0;

  for (const value of values) {
    total += value;
  }

  return total;
}

/**
 * Monthly recurring revenue at the end of a day, in cents. From the day the
 * subscriptions were read on, it is the sum of the recurringCents of the
 * subscriptions. On an earlier day it is the sum of the recurringCents of
 * each subscription's row of history in force on that day.
 */
export function mrrOf(history: History, asOf: Day): number {
  return sum(customersOn(history, asOf).values());
}

/** The customers with MRR above zero at the end of a day. */
export function payingCustomersOf(history: History, asOf: Day): number {
  return customersOn(history, asOf).size;
}

/**
 * How MRR changed in a month, customer by customer. Each customer's MRR on
 * the last day of the month before is compared with their MRR on the last
 * day of the month, or on asOf when that day comes first:
 *
 * - new: zero before, above zero after, and the customer never paid before
 *   this month.
 * - reactivation: zero before, above zero after, and the customer paid in
 *   an earlier month.
 * - churned: above zero before, zero after. The whole amount before counts.
 * - expansion: above zero both times and higher after. The rise counts.
 * - contraction: above zero both times and lower after. The fall counts.
 *
 * Each customer is in one group at most, so
 * end = start + new + expansion + reactivation - contraction - churned.
 * A customer who starts and cancels inside the same month is in neither
 * number and makes no movement.
 */
export function mrrMovementsOf(history: History, month: Month, asOf?: Day): MrrMovements {
  const startDay = lastDayOf(addMonths(month, -1));
  let endDay = lastDayOf(month);

  if (asOf && asOf < endDay) {
    endDay = asOf;
  }

  const before = customersOn(history, startDay);
  const after = customersOn(history, endDay);

  const result: MrrMovements = {
    month,
    startCents: sum(before.values()),
    newCents: 0,
    expansionCents: 0,
    reactivationCents: 0,
    contractionCents: 0,
    churnedCents: 0,
    endCents: sum(after.values()),
    startCustomers: before.size,
    endCustomers: after.size,
    newCustomers: 0,
    expandedCustomers: 0,
    reactivatedCustomers: 0,
    contractedCustomers: 0,
    churnedCustomers: 0,
    customers: [],
  };

  for (const customerId of new Set([...before.keys(), ...after.keys()])) {
    const startCents = before.get(customerId) ?? 0;
    const endCents = after.get(customerId) ?? 0;

    if (startCents === endCents) {
      continue;
    }

    let kind: MovementKind;

    if (startCents === 0) {
      const firstPaidOn = history.firstPaidOn.get(customerId);

      if (firstPaidOn && firstPaidOn <= startDay) {
        kind = "reactivation";
        result.reactivationCents += endCents;
        result.reactivatedCustomers += 1;
      } else {
        kind = "new";
        result.newCents += endCents;
        result.newCustomers += 1;
      }
    } else if (endCents === 0) {
      kind = "churned";
      result.churnedCents += startCents;
      result.churnedCustomers += 1;
    } else if (endCents > startCents) {
      kind = "expansion";
      result.expansionCents += endCents - startCents;
      result.expandedCustomers += 1;
    } else {
      kind = "contraction";
      result.contractionCents += startCents - endCents;
      result.contractedCustomers += 1;
    }

    const person = history.people.get(customerId);

    result.customers.push({
      customerId,
      customerName: person?.name ?? "",
      customerEmail: person?.email ?? "",
      kind,
      startCents,
      endCents,
      before: heldOn(history, customerId, startDay),
      after: heldOn(history, customerId, endDay),
      changeCents: endCents - startCents,
    });
  }

  result.customers.sort(
    (a, b) => Math.abs(b.changeCents) - Math.abs(a.changeCents) || a.customerId.localeCompare(b.customerId),
  );

  return result;
}

/** How many rows one page of a table shows. */
export const PAGE_SIZE = 25;

/**
 * One page of a list that is already in order. page is counted from 1.
 * Anything that is not a whole number above zero is page 1, and a page past
 * the last one is the last one.
 */
export function pageOf<T>(rows: T[], page: number, pageSize: number = PAGE_SIZE): Paged<T> {
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const read = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const from = (read - 1) * pageSize;

  return {
    rows: rows.slice(from, from + pageSize),
    total: rows.length,
    page: read,
    pageSize,
  };
}

const KINDS: MovementKind[] = ["new", "expansion", "reactivation", "contraction", "churned"];

/** The movement a word names, or undefined when it names none. */
export function movementKindOf(value: unknown): MovementKind | undefined {
  return KINDS.find((kind) => kind === value);
}

/**
 * One page of the customers whose MRR changed in a month, the largest
 * change first and customers with the same change in the order of their
 * ids. With a kind, only the customers of that movement.
 */
export function movementPageOf(
  movements: MrrMovements,
  page: number,
  kind?: MovementKind,
): Paged<CustomerMovement> {
  const kept = kind ? movements.customers.filter((each) => each.kind === kind) : movements.customers;

  return pageOf(kept, page);
}

/** The numbers of a month's movements without its list of customers. */
export function totalsOf(movements: MrrMovements): MrrTotals {
  const { customers, ...totals } = movements;

  return totals;
}

/**
 * The movements of each of the last `months` months, the oldest first,
 * ending with the month of asOf. The last month stops at asOf.
 */
export function mrrByMonthOf(history: History, months: number, asOf: Day): MrrMovements[] {
  const last = monthOf(asOf);
  const series: MrrMovements[] = [];

  for (let back = months - 1; back >= 0; back--) {
    series.push(mrrMovementsOf(history, addMonths(last, -back), asOf));
  }

  return series;
}

/** How many months the statement of the month page shows at most. */
export const STATEMENT_MONTHS = 12;

/**
 * The movements of a month and of the months before it, the oldest first,
 * for the statement of the month page: STATEMENT_MONTHS months unless
 * months says otherwise, and no month before the month of the first
 * subscription. The month of asOf stops at asOf. Each month starts from the
 * last day of the month before, so the ending MRR of a month is the
 * starting MRR of the next.
 */
export function statementOf(
  history: History,
  month: Month,
  asOf: Day,
  months: number = STATEMENT_MONTHS,
): MrrTotals[] {
  const first = firstMonthOf(history);
  const series: MrrTotals[] = [];

  for (let back = months - 1; back >= 0; back--) {
    const each = addMonths(month, -back);

    if (first !== null && each >= first) {
      series.push(totalsOf(mrrMovementsOf(history, each, asOf)));
    }
  }

  return series;
}

/**
 * Net new MRR of a month, in cents: new, expansion and reactivation, less
 * contraction and churned. It is the change in MRR over the month.
 */
export function netNewMrrOf(totals: MrrTotals): number {
  return (
    totals.newCents +
    totals.expansionCents +
    totals.reactivationCents -
    totals.contractionCents -
    totals.churnedCents
  );
}

/**
 * True when a month's statement adds up: starting MRR plus net new MRR is
 * ending MRR, and the starting customers plus the new and the reactivated,
 * less the churned, are the ending customers.
 */
export function statementSums(totals: MrrTotals): boolean {
  const customers =
    totals.startCustomers + totals.newCustomers + totals.reactivatedCustomers - totals.churnedCustomers;

  return totals.startCents + netNewMrrOf(totals) === totals.endCents && customers === totals.endCustomers;
}

/**
 * Customer churn rate of a month: the customers who paid on the last day
 * of the month before and pay nothing at the end of the month, divided by
 * the customers who paid on the last day of the month before. 0.05 is 5%.
 * It is 0 when no customer paid at the start.
 */
export function customerChurnRateOf(history: History, month: Month, asOf?: Day): number {
  const movements = mrrMovementsOf(history, month, asOf);

  if (movements.startCustomers === 0) {
    return 0;
  }

  return movements.churnedCustomers / movements.startCustomers;
}

/**
 * Gross revenue churn rate of a month: churned MRR plus contraction MRR,
 * divided by MRR at the start of the month. Expansion is not taken off.
 * It is 0 when MRR at the start is 0.
 */
export function revenueChurnRateOf(history: History, month: Month, asOf?: Day): number {
  const movements = mrrMovementsOf(history, month, asOf);

  if (movements.startCents === 0) {
    return 0;
  }

  return (movements.churnedCents + movements.contractionCents) / movements.startCents;
}

/**
 * Net revenue retention of a month: MRR at the end of the month from the
 * customers who paid at the start (start + expansion - contraction -
 * churned), divided by MRR at the start. 1.1 is 110%. New and reactivated
 * customers are not in it. It is null when MRR at the start is 0.
 */
export function netRevenueRetentionOf(history: History, month: Month, asOf?: Day): number | null {
  const movements = mrrMovementsOf(history, month, asOf);

  if (movements.startCents === 0) {
    return null;
  }

  const kept =
    movements.startCents + movements.expansionCents - movements.contractionCents - movements.churnedCents;

  return kept / movements.startCents;
}

/**
 * Average revenue per customer at the end of a day, in cents: MRR divided
 * by the paying customers, rounded to a cent. It is 0 with no paying
 * customer.
 */
export function arpuOf(history: History, asOf: Day): number {
  const customers = customersOn(history, asOf);

  if (customers.size === 0) {
    return 0;
  }

  return Math.round(sum(customers.values()) / customers.size);
}

/**
 * Lifetime value of a customer, in cents: ARPU on asOf divided by the
 * average customer churn rate of the six whole months before the month of
 * asOf, rounded to a cent. It is null when that average is 0, because no
 * churn gives no finite lifetime.
 */
export function ltvOf(history: History, asOf: Day): number | null {
  const month = monthOf(asOf);
  let total = 0;

  for (let back = 1; back <= 6; back++) {
    total += customerChurnRateOf(history, addMonths(month, -back));
  }

  const churn = total / 6;

  if (churn === 0) {
    return null;
  }

  return Math.round(arpuOf(history, asOf) / churn);
}

/* True when a subscription's trial has converted by a day: its trial has
   ended, and its status became active by that day. A row of its history
   says so, or the status it has now from the day it was read on. */
function convertedBy(history: History, timeline: Timeline, asOf: Day): boolean {
  if (timeline.trialEndsOn === null || timeline.trialEndsOn > asOf) {
    return false;
  }

  if (timeline.steps.some((step) => step.status === MetricStatus.Active && step.day <= asOf)) {
    return true;
  }

  const readBy = history.readOn === null || asOf >= history.readOn;

  return readBy && timeline.status === MetricStatus.Active;
}

/* The day a trial's outcome became known, or null when the subscription
   had no trial or its trial is not decided by a day: the day its trial
   ends, or the day the subscription ended when that came first. */
function decidedOn(timeline: Timeline, asOf: Day): Day | null {
  let day = timeline.trialEndsOn;

  if (day === null) {
    return null;
  }

  if (timeline.end !== null && timeline.end < day) {
    day = timeline.end;
  }

  return day <= asOf ? day : null;
}

/**
 * The trials whose outcome became known in a month, up to asOf. This is the
 * one rule for which month a trial counts in, and trialsOf, overviewOf and
 * monthDetailOf all use it: a trial counts in the month its trial ended.
 *
 * - A subscription had a trial when its trialEndsAt is set.
 * - A trial is decided on the day of its trialEndsAt, or on the day the
 *   subscription ended when that came first. A trial that is still running
 *   on asOf is decided in no month.
 * - It converted when its trial ended by asOf and its status became active
 *   by asOf: a row of its history has the status active, or the
 *   subscription has it now.
 * - conversionRate is converted divided by decided, and null when no trial
 *   was decided in the month.
 */
export function trialsDecidedOf(history: History, month: Month, asOf: Day): TrialsDecided {
  let decided = 0;
  let converted = 0;

  for (const timeline of history.timelines) {
    const day = decidedOn(timeline, asOf);

    if (day === null || monthOf(day) !== month) {
      continue;
    }

    decided += 1;

    if (convertedBy(history, timeline, asOf)) {
      converted += 1;
    }
  }

  return { month, decided, converted, conversionRate: decided === 0 ? null : converted / decided };
}

/**
 * The trials of a month: the ones that started in it, the ones decided in
 * it, and the ones running now.
 *
 * - started: the trials whose startedAt is in the month, up to asOf. It is
 *   a count of its own and is not what the rate divides by.
 * - decided, converted and conversionRate: what trialsDecidedOf returns for
 *   the month. A trial counts in the month its trial ended, so a trial that
 *   started in May and ended in June is in June's rate. A running trial is
 *   in neither number, so it does not count as a trial that failed to
 *   convert.
 * - active: the subscriptions whose status is trialing now, each with the
 *   day its trialEndsAt falls on, or its currentPeriodEndsAt with no
 *   trialEndsAt, the soonest first.
 */
export function trialsOf(history: History, month: Month, asOf: Day): Trials {
  const active: ActiveTrial[] = [];
  let started = 0;

  for (const timeline of history.timelines) {
    if (timeline.status === MetricStatus.Trialing) {
      const person = history.people.get(timeline.customerId);

      active.push({
        subscriptionId: timeline.id,
        customerId: timeline.customerId,
        customerName: person?.name ?? "",
        customerEmail: person?.email ?? "",
        endsOn: timeline.trialEndsOn ?? timeline.periodEndsOn,
        plan: timeline.plan,
      });
    }

    if (monthOf(timeline.startedOn) !== month || timeline.startedOn > asOf) {
      continue;
    }

    if (timeline.trialEndsOn !== null) {
      started += 1;
    }
  }

  active.sort(
    (a, b) => (a.endsOn ?? "9999").localeCompare(b.endsOn ?? "9999") || a.subscriptionId.localeCompare(b.subscriptionId),
  );

  const ended = trialsDecidedOf(history, month, asOf);

  return {
    month,
    started,
    decided: ended.decided,
    converted: ended.converted,
    conversionRate: ended.conversionRate,
    active,
  };
}

/** The month of the first subscription, or null with no subscription. */
export function firstMonthOf(history: History): Month | null {
  return history.firstOn === null ? null : monthOf(history.firstOn);
}

/* A month as "2026-08": four digits, a dash and 01 to 12. */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * One month in detail, for the month page: its movements customer by
 * customer, the trials decided in it and its rates, with the months before
 * and after it. The month of asOf stops at asOf.
 *
 * It is null for a month that has no page: text that is not a month, a
 * month after the month of asOf, and a month before the first subscription.
 */
export function monthDetailOf(history: History, month: string, asOf: Day): MonthDetail | null {
  const first = firstMonthOf(history);
  const last = monthOf(asOf);

  if (!MONTH.test(month) || first === null || month < first || month > last) {
    return null;
  }

  const movements = mrrMovementsOf(history, month, asOf);
  const monthEnd = lastDayOf(month);

  return {
    month,
    currency: history.currency,
    previousMonth: month > first ? addMonths(month, -1) : null,
    nextMonth: month < last ? addMonths(month, 1) : null,
    startDay: lastDayOf(addMonths(month, -1)),
    endDay: asOf < monthEnd ? asOf : monthEnd,
    current: asOf < monthEnd,
    movements,
    trials: trialsDecidedOf(history, month, asOf),
    customerChurnRate: customerChurnRateOf(history, month, asOf),
    revenueChurnRate: revenueChurnRateOf(history, month, asOf),
    netRevenueRetention: netRevenueRetentionOf(history, month, asOf),
  };
}

/**
 * Revenue at risk: the subscriptions whose status is pastDue now, each
 * with its MRR on asOf, and the sum. The status is the one a subscription
 * has now, so this is right for today and not for a day in the past.
 */
export function failedPaymentsOf(history: History, asOf: Day): FailedPayments {
  const subscriptions: PastDue[] = [];

  for (const timeline of history.timelines) {
    if (timeline.status !== MetricStatus.PastDue) {
      continue;
    }

    const person = history.people.get(timeline.customerId);

    subscriptions.push({
      subscriptionId: timeline.id,
      customerId: timeline.customerId,
      customerName: person?.name ?? "",
      customerEmail: person?.email ?? "",
      monthlyCents: centsOn(history, timeline, asOf),
    });
  }

  subscriptions.sort(
    (a, b) => b.monthlyCents - a.monthlyCents || a.subscriptionId.localeCompare(b.subscriptionId),
  );

  return {
    asOf,
    atRiskCents: sum(subscriptions.map((each) => each.monthlyCents)),
    subscriptions,
  };
}

function stat(value: number | null, previous: number | null): Stat {
  return {
    value,
    previous,
    change: value === null || previous === null ? null : value - previous,
  };
}

/**
 * The headline numbers for a dashboard's stat cards, each with the same
 * number for the month before.
 *
 * MRR, ARR (MRR times 12), paying customers, ARPU and LTV are taken on
 * asOf and compared with the last day of the month before. Net revenue
 * retention, customer churn and revenue churn are the month of asOf so
 * far, compared with the whole month before. Trial conversion is the
 * trials whose trial ended in the month of asOf, up to asOf, compared with
 * the trials whose trial ended in the month before: the rule of
 * trialsDecidedOf, which the month page uses too. It is null for a month
 * in which no trial has ended. Revenue at risk has no earlier number,
 * because it is told from the status a subscription has now.
 */
export function overviewOf(history: History, asOf: Day): Overview {
  const month = monthOf(asOf);
  const lastMonth = addMonths(month, -1);
  const before = lastDayOf(lastMonth);
  const mrr = mrrOf(history, asOf);
  const mrrBefore = mrrOf(history, before);

  return {
    asOf,
    month,
    currency: history.currency,
    mrr: stat(mrr, mrrBefore),
    arr: stat(mrr * 12, mrrBefore * 12),
    payingCustomers: stat(payingCustomersOf(history, asOf), payingCustomersOf(history, before)),
    arpu: stat(arpuOf(history, asOf), arpuOf(history, before)),
    ltv: stat(ltvOf(history, asOf), ltvOf(history, before)),
    netRevenueRetention: stat(
      netRevenueRetentionOf(history, month, asOf),
      netRevenueRetentionOf(history, lastMonth),
    ),
    customerChurnRate: stat(
      customerChurnRateOf(history, month, asOf),
      customerChurnRateOf(history, lastMonth),
    ),
    revenueChurnRate: stat(
      revenueChurnRateOf(history, month, asOf),
      revenueChurnRateOf(history, lastMonth),
    ),
    trialConversionRate: stat(
      trialsOf(history, month, asOf).conversionRate,
      trialsOf(history, lastMonth, asOf).conversionRate,
    ),
    revenueAtRisk: stat(failedPaymentsOf(history, asOf).atRiskCents, null),
  };
}
