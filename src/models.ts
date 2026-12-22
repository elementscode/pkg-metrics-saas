/** What a person can do in the metrics. The app's authorize hook is given one. */
export enum SaasMetricsAction {
  /** Open the metrics page and read every number on it. */
  Read,
}

/**
 * A calendar day in UTC, written "2026-12-22". A number "on" a day is the
 * number at the end of that day.
 */
export type Day = string;

/** A calendar month in UTC, written "2026-12". */
export type Month = string;

/**
 * The fields of a billing subscription the metrics read. A row of billing's
 * listSubscriptions() fits. amountCents and interval are those of the
 * subscription's price.
 *
 * startedAt, trialEnd, quantity and endedAt are the four fields billing
 * stores since its second migration. Each one is used when it is set, and
 * the metric falls back to what the payments say when it is not:
 *
 * - startedAt is when the subscription began, its trial included. A row
 *   with none is in no month's trial numbers.
 * - trialEnd is when the trial ends or ended. Null says the subscription
 *   has no trial. Left out, a trial is told from the first payment.
 * - quantity is how many of the price the subscription is for now. Null or
 *   left out, the quantity is told from each payment's amount.
 * - endedAt is when the subscription stopped. Null or left out, a
 *   subscription that is no longer paid stopped on the day of canceledAt.
 */
export interface MetricSubscription {
  id: string;
  customerId: string;
  status: string;
  amountCents: number;
  interval: "month" | "year" | null;
  currentPeriodEnd: Date | null;
  canceledAt: Date | null;
  currency?: string;
  customerName?: string;
  customerEmail?: string;

  /** The name of the price's product, which the month page writes as the plan. */
  productName?: string;
  startedAt?: Date | null;
  trialEnd?: Date | null;
  quantity?: number | null;
  endedAt?: Date | null;
}

/** The fields of a billing payment the metrics read. */
export interface MetricPayment {
  id: string;
  subscriptionId: string | null;
  occurredAt: Date;
  grossCents: number;
  taxCents: number;
  status: string;
}

/** The fields of a billing refund the metrics read. */
export interface MetricRefund {
  paymentId: string;
  amountCents: number;
}

/** Everything the metrics are computed from. */
export interface Records {
  subscriptions: MetricSubscription[];
  payments: MetricPayment[];
  refunds: MetricRefund[];
}

/** How a customer's MRR changed in a month. */
export type MovementKind = "new" | "expansion" | "contraction" | "churned" | "reactivation";

/**
 * One subscription a customer pays for on a day: the product, its price and
 * how many of the price.
 */
export interface PlanHeld {
  productName: string;

  /** The price for one, per interval. */
  amountCents: number;
  interval: "month" | "year";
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

  /** Customers counted in newCents, churnedCents and reactivationCents. */
  newCustomers: number;
  churnedCustomers: number;
  reactivatedCustomers: number;

  /** Every customer whose MRR changed, the largest change first. */
  customers: CustomerMovement[];
}

/**
 * A trial that is running, with the day it ends: the day of trialEnd, or of
 * currentPeriodEnd when the subscription has no trialEnd. endsOn is null
 * when billing has neither.
 */
export interface ActiveTrial {
  subscriptionId: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  endsOn: Day | null;

  /**
   * What the subscription adds to MRR when it converts: the price per month
   * times its quantity, or times one when it has no quantity.
   */
  monthlyCents: number;
}

/**
 * The trials of a month. started, decided, converted and conversionRate are
 * null when no subscription has a startedAt, because a trial cannot be put
 * in a month without one.
 */
export interface Trials {
  month: Month;

  /** Trials that began in the month. */
  started: number | null;

  /**
   * Of those, the trials whose outcome is known on the "as of" day: the day
   * the trial ends has come, the trial converted, or the subscription
   * ended. started minus decided is the trials still running.
   */
  decided: number | null;

  /**
   * Of the decided trials, the ones that converted by the "as of" day: a
   * payment on or after the day the trial ended, or a status of active
   * after that day.
   */
  converted: number | null;

  /**
   * converted divided by decided, 0.25 for 25%. A running trial is not in
   * it. Null when no trial of the month is decided yet.
   */
  conversionRate: number | null;

  /** The subscriptions whose status is trialing now, the soonest to end first. */
  active: ActiveTrial[];
}

/**
 * The trials whose outcome became known in a month. A trial is decided on
 * the day its trial ends, or on the day the subscription ended when that
 * came first.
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

/** Revenue at risk: the subscriptions whose status is past_due and the sum of their MRR. */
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

/** What MrrCard shows: what mrrCard() returns. */
export interface MrrCardData {
  currency: string;
  mrr: Stat;
}

/** The attributes of MetricsView, as metricsPage(req) returns them. */
export interface MetricsViewData {
  /** Where the app mounted the router. */
  path: string;

  /**
   * The month of the first subscription, or null with no subscription. A
   * month from this one on has a month page.
   */
  firstMonth: Month | null;
  overview: Overview;

  /** The last twelve months, the oldest first. */
  months: MrrMovements[];

  /** The movements of the month of the "as of" day. */
  movements: MrrMovements;
  trials: Trials;
  failed: FailedPayments;
}

/** The attributes of MonthView, as monthPage(req) returns them. */
export interface MonthViewData extends MonthDetail {
  /** Where the app mounted the router. */
  path: string;

  /**
   * The customerPath option. A customer's name links to
   * `${customerPath}/${customerId}`, and is plain text when this is "".
   */
  customerPath: string;
}
