import {
  ActiveTrial,
  CustomerMovement,
  Day,
  FailedPayments,
  MetricPayment,
  MetricSubscription,
  Month,
  MonthDetail,
  MovementKind,
  MrrMovements,
  Overview,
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
 * How a subscription's MRR is known for a day in the past. Billing keeps
 * the state a subscription has now and every payment it made. A field
 * billing stores is used when it is set, and the past is read from the
 * payments:
 *
 * - A payment counts when it belongs to the subscription, paid more than
 *   its tax, and was not refunded in full.
 * - A subscription starts paying on the day of its first counted payment.
 * - Its quantity is the quantity billing stores. Billing stores the
 *   quantity the subscription has now and not the day it changed, so the
 *   stored quantity counts from the first payment of the latest run of
 *   payments that paid the same amount before tax. A payment before that
 *   run has its own quantity: its amount before tax divided by the price,
 *   rounded, and at least 1. A subscription with no stored quantity has
 *   that quantity for every payment.
 * - Its MRR is the price times the quantity for a monthly price, and a
 *   twelfth of that, rounded to a cent, for a yearly price.
 * - It stops paying on the day of endedAt, the day billing says it stopped
 *   being a subscription. A subscription canceled at the end of its period
 *   keeps paying until then. With no endedAt, a subscription whose status
 *   is not active, trialing or past_due stopped on the day of canceledAt.
 *   Without a canceledAt that is the day of currentPeriodEnd, and without
 *   that the end of the period its last payment paid for.
 *
 * A past_due subscription still counts in MRR. failedPaymentsOf lists it as
 * revenue at risk.
 */

/* One change of a subscription's MRR: from this day on it is this much. */
interface Step {
  day: Day;
  cents: number;
  quantity: number;
}

/* A subscription as the metrics see it over time. */
interface Timeline {
  id: string;
  customerId: string;
  status: string;

  /* The product and the price, as the month page writes a plan. */
  productName: string;
  amountCents: number;
  interval: "month" | "year" | null;

  /* The price per month at the quantity billing stores, or at quantity
     one when the row has none. */
  priceCents: number;
  steps: Step[];

  /* The first day the subscription no longer pays, or null while it does. */
  end: Day | null;
  startedOn: Day | null;

  /* The day the trial ends or ended. Null says there is no trial, and
     undefined says the row does not tell. */
  trialEndsOn: Day | null | undefined;
  firstPaidOn: Day | null;

  /* The day of each counted payment, the oldest first. */
  paidOn: Day[];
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

  /* The first day any subscription began or paid, or null with none. */
  firstOn: Day | null;

  /* The first day each customer paid for any subscription. */
  firstPaidOn: Map<string, Day>;

  /* True when at least one subscription came with a startedAt. */
  hasStartDates: boolean;
  currency: string;
}

/** The UTC day of a time, "2026-12-22". */
export function dayOf(at: Date | string): Day {
  return new Date(at).toISOString().slice(0, 10);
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

/* The day a period that began on a day ends: one month or one year later. */
function periodEnd(day: Day, interval: "month" | "year"): Day {
  const at = new Date(`${day}T00:00:00Z`);

  if (interval === "year") {
    at.setUTCFullYear(at.getUTCFullYear() + 1);
  } else {
    at.setUTCMonth(at.getUTCMonth() + 1);
  }

  return dayOf(at);
}

function isLive(status: string): boolean {
  return status === "active" || status === "trialing" || status === "past_due";
}

/* The price per month in whole cents: a yearly price counts as a twelfth. */
function monthly(amountCents: number, interval: "month" | "year" | null): number {
  if (interval === "year") {
    return Math.round(amountCents / 12);
  }

  if (interval === "month") {
    return amountCents;
  }

  return 0;
}

/* What a payment paid for the subscription itself. */
function beforeTax(payment: MetricPayment): number {
  return payment.grossCents - payment.taxCents;
}

/* The day a subscription's trial ends: null for no trial, and undefined
   when the row was given no trialEnd at all. */
function trialEndOf(subscription: MetricSubscription): Day | null | undefined {
  if (subscription.trialEnd === undefined) {
    return undefined;
  }

  return subscription.trialEnd ? dayOf(subscription.trialEnd) : null;
}

/**
 * Arranges the records for the metric functions. Build it once and pass it
 * to each of them.
 */
export function historyOf(records: Records): History {
  const refunded = new Map<string, number>();

  for (const refund of records.refunds) {
    refunded.set(refund.paymentId, (refunded.get(refund.paymentId) ?? 0) + refund.amountCents);
  }

  const paid = new Map<string, MetricPayment[]>();

  for (const payment of records.payments) {
    if (!payment.subscriptionId || payment.status === "refunded") {
      continue;
    }

    if (payment.grossCents - payment.taxCents <= 0) {
      continue;
    }

    if ((refunded.get(payment.id) ?? 0) >= payment.grossCents) {
      continue;
    }

    const list = paid.get(payment.subscriptionId);

    if (list) {
      list.push(payment);
    } else {
      paid.set(payment.subscriptionId, [payment]);
    }
  }

  const history: History = {
    timelines: [],
    byCustomer: new Map(),
    people: new Map(),
    firstOn: null,
    firstPaidOn: new Map(),
    hasStartDates: false,
    currency: "usd",
  };

  for (const subscription of records.subscriptions) {
    const payments = (paid.get(subscription.id) ?? []).sort(
      (a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime(),
    );

    const steps: Step[] = [];
    const stored = subscription.quantity ?? null;

    // The first payment the stored quantity counts from: the start of the
    // latest run of payments that paid the same amount before tax.
    let storedFrom = payments.length;

    if (stored !== null && payments.length > 0) {
      storedFrom = payments.length - 1;

      while (storedFrom > 0 && beforeTax(payments[storedFrom - 1]) === beforeTax(payments[storedFrom])) {
        storedFrom -= 1;
      }
    }

    if (subscription.interval) {
      for (let index = 0; index < payments.length; index++) {
        const payment = payments[index];
        let quantity = 1;

        if (stored !== null && index >= storedFrom) {
          quantity = stored;
        } else if (subscription.amountCents > 0) {
          quantity = Math.max(1, Math.round(beforeTax(payment) / subscription.amountCents));
        }

        const cents = monthly(subscription.amountCents * quantity, subscription.interval);
        const last = steps[steps.length - 1];

        if (!last || last.cents !== cents) {
          steps.push({ day: dayOf(payment.occurredAt), cents, quantity });
        }
      }
    }

    let end: Day | null = null;

    if (subscription.endedAt) {
      end = dayOf(subscription.endedAt);
    } else if (!isLive(subscription.status)) {
      if (subscription.canceledAt) {
        end = dayOf(subscription.canceledAt);
      } else if (subscription.currentPeriodEnd) {
        end = dayOf(subscription.currentPeriodEnd);
      } else if (payments.length > 0 && subscription.interval) {
        end = periodEnd(dayOf(payments[payments.length - 1].occurredAt), subscription.interval);
      }
    }

    const firstPaidOn = steps.length > 0 ? steps[0].day : null;

    const startedOn = subscription.startedAt ? dayOf(subscription.startedAt) : null;

    const timeline: Timeline = {
      id: subscription.id,
      customerId: subscription.customerId,
      status: subscription.status,
      productName: subscription.productName ?? "",
      amountCents: subscription.amountCents,
      interval: subscription.interval,
      priceCents: monthly(subscription.amountCents * (stored ?? 1), subscription.interval),
      steps,
      end,
      startedOn,
      trialEndsOn: trialEndOf(subscription),
      firstPaidOn,
      paidOn: payments.map((payment) => dayOf(payment.occurredAt)),
      periodEndsOn: subscription.currentPeriodEnd ? dayOf(subscription.currentPeriodEnd) : null,
    };

    history.timelines.push(timeline);

    const others = history.byCustomer.get(subscription.customerId);

    if (others) {
      others.push(timeline);
    } else {
      history.byCustomer.set(subscription.customerId, [timeline]);
    }

    for (const day of [startedOn, firstPaidOn]) {
      if (day && (history.firstOn === null || day < history.firstOn)) {
        history.firstOn = day;
      }
    }

    if (subscription.startedAt) {
      history.hasStartDates = true;
    }

    if (subscription.currency) {
      history.currency = subscription.currency;
    }

    if (!history.people.has(subscription.customerId)) {
      history.people.set(subscription.customerId, {
        name: subscription.customerName ?? "",
        email: subscription.customerEmail ?? "",
      });
    }

    const known = history.firstPaidOn.get(subscription.customerId);

    if (firstPaidOn && (!known || firstPaidOn < known)) {
      history.firstPaidOn.set(subscription.customerId, firstPaidOn);
    }
  }

  return history;
}

/* A subscription's MRR at the end of a day. */
function centsOn(timeline: Timeline, day: Day): number {
  if (timeline.end !== null && timeline.end <= day) {
    return 0;
  }

  let cents = 0;

  for (const step of timeline.steps) {
    if (step.day > day) {
      break;
    }

    cents = step.cents;
  }

  return cents;
}

/* What a customer pays for at the end of a day: one entry for each of
   their subscriptions that is paying then. */
function heldOn(history: History, customerId: string, day: Day): PlanHeld[] {
  const held: PlanHeld[] = [];

  for (const timeline of history.byCustomer.get(customerId) ?? []) {
    if (!timeline.interval || (timeline.end !== null && timeline.end <= day)) {
      continue;
    }

    let quantity = 0;

    for (const step of timeline.steps) {
      if (step.day > day) {
        break;
      }

      quantity = step.quantity;
    }

    if (quantity > 0 && centsOn(timeline, day) > 0) {
      held.push({
        productName: timeline.productName,
        amountCents: timeline.amountCents,
        interval: timeline.interval,
        quantity,
      });
    }
  }

  return held;
}

/* Each paying customer's MRR at the end of a day. Customers at zero are left out. */
function customersOn(history: History, day: Day): Map<string, number> {
  const byCustomer = new Map<string, number>();

  for (const timeline of history.timelines) {
    const cents = centsOn(timeline, day);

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
 * Monthly recurring revenue at the end of a day, in cents: the sum, over
 * the subscriptions that are paying on that day, of the price per month
 * times the quantity. A yearly price counts as a twelfth. A trial that has
 * not paid and a canceled subscription count nothing.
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
    churnedCustomers: 0,
    reactivatedCustomers: 0,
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
    } else {
      kind = "contraction";
      result.contractionCents += startCents - endCents;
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

/* True when a subscription began with a trial. */
function hadTrial(timeline: Timeline): boolean {
  if (timeline.trialEndsOn !== undefined) {
    return timeline.trialEndsOn !== null;
  }

  return timeline.firstPaidOn === null || timeline.startedOn === null || timeline.firstPaidOn > timeline.startedOn;
}

/* True when a subscription's trial has converted by a day. */
function convertedBy(timeline: Timeline, asOf: Day): boolean {
  const trialEndsOn = timeline.trialEndsOn;

  if (!trialEndsOn) {
    return timeline.firstPaidOn !== null && timeline.firstPaidOn <= asOf;
  }

  if (trialEndsOn > asOf) {
    return false;
  }

  if (timeline.paidOn.some((day) => day >= trialEndsOn && day <= asOf)) {
    return true;
  }

  return timeline.status === "active";
}

/* True when a trial is decided by a day: it converted, the day its trial
   ends has come, or the subscription ended before that. A trial that is
   not decided is still running, and nobody knows yet how it turns out. */
function decidedBy(timeline: Timeline, asOf: Day): boolean {
  if (convertedBy(timeline, asOf)) {
    return true;
  }

  if (timeline.trialEndsOn && timeline.trialEndsOn <= asOf) {
    return true;
  }

  return timeline.end !== null && timeline.end <= asOf;
}

/**
 * The trials of a month, from the startedAt and trialEnd billing stores.
 *
 * - A subscription had a trial when its trialEnd is set.
 * - started: the trials whose startedAt is in the month, up to asOf.
 * - decided: of those, the trials whose outcome is known on asOf. A trial
 *   is decided when the day of its trialEnd is on or before asOf, when it
 *   has converted, or when the subscription ended on or before asOf. A
 *   trial that is still running is not decided.
 * - converted: of the decided trials, the ones that ended by asOf and
 *   either have a counted payment from the day of trialEnd to asOf, or have
 *   the status active. The status is the one the subscription has now.
 * - conversionRate: converted divided by decided. A running trial is in
 *   neither number, so it does not count as a trial that failed to
 *   convert. The rate is null when no trial of the month is decided yet,
 *   which includes a month in which none started.
 * - active: the subscriptions whose status is trialing now, each with the
 *   day its trialEnd falls on, or its currentPeriodEnd with no trialEnd,
 *   the soonest first.
 *
 * A subscription whose row was given no trialEnd field at all had a trial
 * when its startedAt day is before the day of its first counted payment or
 * it has never paid, converted when that payment is on or before asOf, and
 * is decided when it converted or ended.
 *
 * A subscription with no startedAt is in no month. started, decided,
 * converted and conversionRate are null when no subscription has a
 * startedAt.
 */
export function trialsOf(history: History, month: Month, asOf: Day): Trials {
  const active: ActiveTrial[] = [];
  let started = 0;
  let decided = 0;
  let converted = 0;

  for (const timeline of history.timelines) {
    if (timeline.status === "trialing") {
      const person = history.people.get(timeline.customerId);

      active.push({
        subscriptionId: timeline.id,
        customerId: timeline.customerId,
        customerName: person?.name ?? "",
        customerEmail: person?.email ?? "",
        endsOn: timeline.trialEndsOn ?? timeline.periodEndsOn,
        monthlyCents: timeline.priceCents,
      });
    }

    if (!timeline.startedOn || monthOf(timeline.startedOn) !== month || timeline.startedOn > asOf) {
      continue;
    }

    if (!hadTrial(timeline)) {
      continue;
    }

    started += 1;

    if (decidedBy(timeline, asOf)) {
      decided += 1;
    }

    if (convertedBy(timeline, asOf)) {
      converted += 1;
    }
  }

  active.sort(
    (a, b) => (a.endsOn ?? "9999").localeCompare(b.endsOn ?? "9999") || a.subscriptionId.localeCompare(b.subscriptionId),
  );

  if (!history.hasStartDates) {
    return { month, started: null, decided: null, converted: null, conversionRate: null, active };
  }

  return {
    month,
    started,
    decided,
    converted,
    conversionRate: decided === 0 ? null : converted / decided,
    active,
  };
}

/* The day a trial's outcome became known, or null when the subscription
   had no trial or its trial is not decided by a day: the day its trial
   ends, or the day the subscription ended when that came first. A row
   that was given no trialEnd is decided on the day of its first payment,
   or on the day it ended without one. */
function decidedOn(timeline: Timeline, asOf: Day): Day | null {
  if (!hadTrial(timeline)) {
    return null;
  }

  let day: Day | null;

  if (timeline.trialEndsOn) {
    day = timeline.trialEndsOn;

    if (timeline.end !== null && timeline.end < day) {
      day = timeline.end;
    }
  } else {
    day = timeline.firstPaidOn ?? timeline.end;
  }

  return day !== null && day <= asOf ? day : null;
}

/**
 * The trials whose outcome became known in a month, up to asOf. A trial is
 * decided on the day of its trialEnd, or on the day the subscription ended
 * when that came first. It converted when convertedBy says so on asOf: a
 * counted payment from the day of trialEnd on, or the status active. The
 * rate is converted divided by decided, and null when none was decided.
 *
 * This counts by the month a trial ended in. trialsOf counts by the month a
 * trial started in, so the two give different numbers for one month.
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

    if (convertedBy(timeline, asOf)) {
      converted += 1;
    }
  }

  return { month, decided, converted, conversionRate: decided === 0 ? null : converted / decided };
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
 * Revenue at risk: the subscriptions whose status is past_due now, each
 * with its MRR on asOf, and the sum. Billing keeps the status a
 * subscription has now, so this is right for today and not for a day in
 * the past.
 */
export function failedPaymentsOf(history: History, asOf: Day): FailedPayments {
  const subscriptions: PastDue[] = [];

  for (const timeline of history.timelines) {
    if (timeline.status !== "past_due") {
      continue;
    }

    const person = history.people.get(timeline.customerId);

    subscriptions.push({
      subscriptionId: timeline.id,
      customerId: timeline.customerId,
      customerName: person?.name ?? "",
      customerEmail: person?.email ?? "",
      monthlyCents: centsOn(timeline, asOf),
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
 * trials started in the month of asOf that are decided on asOf, compared
 * with the trials started in the month before that are decided on asOf.
 * It is null for a month whose trials are all still running. Revenue at
 * risk has no earlier number, because billing keeps no past statuses.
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
