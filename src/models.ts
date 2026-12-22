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
 * startedAt is the time the subscription began, its trial included. Billing
 * does not export it yet, so it is optional, and the trial numbers that
 * need it are null without it.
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
  startedAt?: Date | null;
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

/** One customer whose MRR changed in a month, with the MRR before and after. */
export interface CustomerMovement {
  customerId: string;
  customerName: string;
  customerEmail: string;
  kind: MovementKind;
  startCents: number;
  endCents: number;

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

/** A trial that is running, with the day it ends. endsOn is null when billing has no period end. */
export interface ActiveTrial {
  subscriptionId: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  endsOn: Day | null;

  /** What the subscription adds to MRR when it converts at quantity one. */
  monthlyCents: number;
}

/**
 * The trials of a month. started, converted and conversionRate are null when
 * no subscription has a startedAt, because a trial cannot be told from a
 * subscription that paid on its first day without it.
 */
export interface Trials {
  month: Month;

  /** Trials that began in the month. */
  started: number | null;

  /** Of those, the trials that have paid by the "as of" day. */
  converted: number | null;

  /** converted divided by started, 0.25 for 25%. Null when started is 0. */
  conversionRate: number | null;

  /** The subscriptions whose status is trialing now, the soonest to end first. */
  active: ActiveTrial[];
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
  overview: Overview;

  /** The last twelve months, the oldest first. */
  months: MrrMovements[];

  /** The movements of the month of the "as of" day. */
  movements: MrrMovements;
  trials: Trials;
  failed: FailedPayments;
}
