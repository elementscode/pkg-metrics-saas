/** What a person can do in the metrics. The app's authorize hook is given one. */
export enum MetricsSaasAction {
  /** Open the metrics page and read every number on it. */
  Read,
}

/**
 * A calendar day, written "2026-12-22". A number "on" a day is the
 * number at the end of that day.
 */
export type Day = string;

/** A calendar month, written "2026-12". */
export type Month = string;

/**
 * The statuses of a subscription the metrics tell apart. A subscription
 * with any other status is not running: it is not yet a subscription, or it
 * stopped.
 */
export enum MetricStatus {
  /** It is in its trial and pays nothing yet. */
  Trialing = "trialing",

  /** It is paid. */
  Active = "active",

  /** Its latest payment failed and it is being tried again. */
  PastDue = "pastDue",
}

/**
 * One subscription as it is now, as the app's `subscriptions` hook returns
 * it.
 *
 * - recurringCents is what the subscription adds to recurring revenue per
 *   month now, in whole cents. The app passes the number from the package
 *   that defines recurring revenue. The metrics add it up and never work it
 *   out from the price.
 * - status is compared with MetricStatus.
 * - amountCents, interval ("month" or "year") and quantity are the price
 *   for one, how often it is charged and how many. The pages write them as
 *   the customer's plan. No number is computed from them.
 * - currency is the currency of the price. A subscription in another
 *   currency than the currency option adds nothing to a sum of money.
 * - startedAt is when the subscription began, its trial included.
 *   trialEndsAt is when the trial ends or ended, and null with no trial.
 * - endedAt is when the subscription stopped, and null while it runs. From
 *   the day of endedAt on, the subscription adds nothing to MRR. A
 *   subscription canceled at the end of its period has its endedAt on
 *   that day and churns then, with no row of history for it.
 */
export interface MetricSubscription {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;

  /** The name of the price's product, which the pages write as the plan. */
  productName: string;
  status: string;
  amountCents: number;
  interval: string | null;
  quantity: number;
  currency: string;
  startedAt: Date;
  trialEndsAt: Date | null;
  currentPeriodEndsAt: Date | null;
  canceledAt: Date | null;
  endedAt: Date | null;
  recurringCents: number;
}

/**
 * One row of a subscription's history, as the app's `subscriptionChanges`
 * hook returns it: what the subscription's status, price and quantity were
 * from occurredAt until the next row of the same subscription. The first
 * row of a subscription is at the moment it was added.
 *
 * recurringCents is what the subscription added to recurring revenue per
 * month from occurredAt on, by the same definition as
 * MetricSubscription.recurringCents. amountCents, interval and currency are
 * null for a row with no price.
 */
export interface MetricChange {
  subscriptionId: string;
  occurredAt: Date;
  status: string;
  amountCents: number | null;
  interval: string | null;
  currency: string | null;
  quantity: number;
  recurringCents: number;
}

/** Everything the metrics are computed from. */
export interface Records {
  subscriptions: MetricSubscription[];
  changes: MetricChange[];

  /**
   * The currency every amount is in: the currency option. A subscription
   * or a row of history in another currency adds nothing to MRR. Left out,
   * it is "USD".
   */
  currency?: string;

  /**
   * When the subscriptions were read. From the day of this moment on, a
   * subscription's MRR is the recurringCents of its row. An earlier day is
   * told from the rows of history. Left out, every day is told from the
   * rows of history.
   */
  readAt?: Date;
}

/** How a customer's MRR changed in a month. */
export type MovementKind = "new" | "expansion" | "contraction" | "churned" | "reactivation";

/**
 * One subscription a customer pays for on a day: the product, its price and
 * how many of the price. On a past day the price and the quantity are those
 * of the row of history in force then. productName is the name of the
 * product the subscription has now when the price was the same then, and ""
 * when it was another price.
 */
export interface PlanHeld {
  productName: string;

  /** The price for one, per interval. */
  amountCents: number;

  /** "month" or "year". */
  interval: string;
  quantity: number;
}

/** One customer whose MRR changed in a month, with the MRR before and after. */
export interface CustomerMovement {
  customerId: string;
  customerName: string;
  customerEmail: string;
  kind: MovementKind;
  startCents: number;
  endCents: number;

  /**
   * What the customer paid for at the start of the month and at its end.
   * Each is empty when the customer paid nothing then.
   */
  before: PlanHeld[];
  after: PlanHeld[];

  /** endCents less startCents: above zero for new, expansion and reactivation. */
  changeCents: number;
}

/**
 * How MRR changed in a month. startCents is MRR on the last day of the month
 * before. endCents is MRR on the last day of the month, or on the "as of"
 * day when that comes first. Each of the five movements is zero or more, and
 *
 *   endCents = startCents + newCents + expansionCents + reactivationCents
 *              - contractionCents - churnedCents
 *
 * holds exactly.
 */
export interface MrrMovements {
  month: Month;
  startCents: number;
  newCents: number;
  expansionCents: number;
  reactivationCents: number;
  contractionCents: number;
  churnedCents: number;
  endCents: number;

  /** Customers with MRR above zero at the start and at the end. */
  startCustomers: number;
  endCustomers: number;

  /** Customers counted in each of the five movements. */
  newCustomers: number;
  expandedCustomers: number;
  reactivatedCustomers: number;
  contractedCustomers: number;
  churnedCustomers: number;

  /** Every customer whose MRR changed, the largest change first. */
  customers: CustomerMovement[];
}

/**
 * The numbers of a month's movements without the list of customers: what a
 * chart and a stat card read. A MrrMovements fits.
 */
export type MrrTotals = Omit<MrrMovements, "customers">;

/**
 * One page of a list. total is the count of every row of the list, page is
 * the page that was read, counted from 1 (the last page when a later one
 * was asked for), and pageSize is the most rows on one page.
 */
export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * A trial that is running, with the day it ends: the day of trialEndsAt, or
 * of currentPeriodEndsAt when the subscription has no trialEndsAt. endsOn is
 * null when the subscription has neither.
 */
export interface ActiveTrial {
  subscriptionId: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  endsOn: Day | null;

  /** What the subscription is for, or null when it has no recurring price. */
  plan: PlanHeld | null;
}

/**
 * The trials of a month. A trial counts toward decided, converted and
 * conversionRate in the month its trial ended, which is the rule of
 * TrialsDecided.
 */
export interface Trials {
  month: Month;

  /**
   * Trials that began in the month. It is a count of its own: the rate does
   * not divide by it, because a trial that began in the month can end in
   * the next one.
   */
  started: number;

  /**
   * The trials whose outcome became known in the month, up to the "as of"
   * day: the day the trial ends is in the month, or the subscription ended
   * in the month before its trial did.
   */
  decided: number;

  /**
   * Of the decided trials, the ones that converted by the "as of" day: the
   * subscription's status became active.
   */
  converted: number;

  /**
   * converted divided by decided, 0.25 for 25%. A running trial is not in
   * it. Null when no trial was decided in the month.
   */
  conversionRate: number | null;

  /** The subscriptions whose status is trialing now, the soonest to end first. */
  active: ActiveTrial[];
}

/**
 * The trials whose outcome became known in a month. A trial is decided on
 * the day its trial ends, or on the day the subscription ended when that
 * came first. The overview page and the month page both count a trial this
 * way, so the two show the same rate for a month.
 */
export interface TrialsDecided {
  month: Month;

  /** Trials decided in the month, up to the "as of" day. */
  decided: number;

  /** Of those, the trials that converted to a paid subscription. */
  converted: number;

  /** converted divided by decided. Null when no trial was decided in the month. */
  conversionRate: number | null;
}

/**
 * One month in detail: what moved MRR, customer by customer, the trials
 * decided in the month and the month's rates.
 */
export interface MonthDetail {
  month: Month;
  currency: string;

  /** The month before, or null when this is the month of the first subscription. */
  previousMonth: Month | null;

  /** The month after, or null when this is the month of the "as of" day. */
  nextMonth: Month | null;

  /** The last day of the month before: the day the month starts from. */
  startDay: Day;

  /** The last day of the month, or the "as of" day when that comes first. */
  endDay: Day;

  /** True when the month is not over on the "as of" day. */
  current: boolean;
  movements: MrrMovements;
  trials: TrialsDecided;

  /** The month's rates, as customerChurnRateOf and the two beside it define them. */
  customerChurnRate: number;
  revenueChurnRate: number;
  netRevenueRetention: number | null;
}

/** A subscription whose last payment failed, with the MRR it carries. */
export interface PastDue {
  subscriptionId: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  monthlyCents: number;
}

/** Revenue at risk: the subscriptions whose status is pastDue and the sum of their MRR. */
export interface FailedPayments {
  asOf: Day;
  atRiskCents: number;
  subscriptions: PastDue[];
}

/**
 * One headline number. value is the number on the "as of" day or for its
 * month. previous is the same number for the month before. change is value
 * less previous. Each is null when the number cannot be computed.
 */
export interface Stat {
  value: number | null;
  previous: number | null;
  change: number | null;
}

/**
 * The headline numbers. A money or count Stat is taken on the "as of" day
 * and compared with the last day of the month before. A rate Stat is the
 * month of the "as of" day so far, compared with the whole month before.
 * Rates are fractions: 0.05 is 5%.
 */
export interface Overview {
  asOf: Day;
  month: Month;
  currency: string;
  mrr: Stat;
  arr: Stat;
  payingCustomers: Stat;
  arpu: Stat;
  ltv: Stat;
  netRevenueRetention: Stat;
  customerChurnRate: Stat;
  revenueChurnRate: Stat;
  trialConversionRate: Stat;
  revenueAtRisk: Stat;
}
