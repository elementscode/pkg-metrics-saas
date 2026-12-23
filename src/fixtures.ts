import { MetricChange, MetricStatus, MetricSubscription } from "./models";

/**
 * Invented rows for the package's own tests, in the shapes the app's hooks
 * return. No test reads a database: the package has no table.
 */

/** Noon UTC of a day, "2026-03-10". */
export function at(day: string): Date {
  return new Date(`${day}T12:00:00Z`);
}

/**
 * A subscription as it is now. Left alone it is an active subscription of
 * customer `id` for one "Team plan" at $100 a month that started on
 * 2026-01-05 and adds $100 to recurring revenue.
 */
export function subscription(id: string, fields: Partial<MetricSubscription> = {}): MetricSubscription {
  return {
    id,
    customerId: id,
    customerName: `Customer ${id}`,
    customerEmail: `${id}@example.test`,
    productName: "Team plan",
    status: MetricStatus.Active,
    amountCents: 10000,
    interval: "month",
    quantity: 1,
    currency: "USD",
    startedAt: at("2026-01-05"),
    trialEndsAt: null,
    currentPeriodEndsAt: null,
    canceledAt: null,
    endedAt: null,
    recurringCents: 10000,
    ...fields,
  };
}

/**
 * A row of a subscription's history: from a day on it added recurringCents
 * to recurring revenue. Left alone the row is active, for one at $100 a
 * month.
 */
export function change(
  subscriptionId: string,
  day: string,
  recurringCents: number,
  fields: Partial<MetricChange> = {},
): MetricChange {
  return {
    subscriptionId,
    occurredAt: at(day),
    status: MetricStatus.Active,
    amountCents: 10000,
    interval: "month",
    currency: "USD",
    quantity: 1,
    recurringCents,
    ...fields,
  };
}

/** A row that says the subscription stopped on a day and adds nothing from then on. */
export function canceled(subscriptionId: string, day: string, fields: Partial<MetricChange> = {}): MetricChange {
  return change(subscriptionId, day, 0, { status: "canceled", ...fields });
}

/** A row that says the subscription was in its trial from a day on. */
export function trialing(subscriptionId: string, day: string, fields: Partial<MetricChange> = {}): MetricChange {
  return change(subscriptionId, day, 0, { status: MetricStatus.Trialing, ...fields });
}
