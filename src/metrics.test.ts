import { test, equal } from "@elements/app";
import {
  arpuOf,
  customerChurnRateOf,
  failedPaymentsOf,
  historyOf,
  ltvOf,
  mrrByMonthOf,
  mrrMovementsOf,
  mrrOf,
  netRevenueRetentionOf,
  overviewOf,
  payingCustomersOf,
  revenueChurnRateOf,
  trialsOf,
} from "./metrics";
import { MetricPayment, MetricRefund, MetricSubscription, Records } from "./models";

/*
 * The records every test below reads, written by hand. Two prices: $100 a
 * month (10000) and $600 a year (60000, so 5000 a month).
 *
 * A  monthly. Pays 10000 on Jan 5 and Feb 5, then 20000 (quantity 2) on
 *    Mar 5, Apr 5 and May 5, then 30000 (quantity 3) on Jun 5.
 * B  monthly. Pays Jan 10 and Feb 10, cancels Mar 10. Comes back with a
 *    second subscription that pays May 12.
 * C  yearly. Pays 60000 on Feb 20.
 * D  monthly. Pays 30000 (quantity 3) on Jan 15 and Feb 15, then 10000
 *    from Mar 15.
 * E  monthly. Trial starts Apr 1, first pays Apr 15.
 * F  monthly. Trial starts Apr 3, cancels Apr 17 without paying.
 * G  monthly. Trial starts May 20 and is running, ends Jun 3.
 * H  monthly. Pays 10800 with 800 of tax from Feb 1. Past due now.
 * I  monthly. Pays Mar 3 and is refunded in full, cancels Mar 4.
 *
 * MRR at the end of each month:
 *   Jan  A 10000 + B 10000 + D 30000                        = 50000, 3 customers
 *   Feb  A 10000 + B 10000 + C 5000 + D 30000 + H 10000     = 65000, 5 customers
 *   Mar  A 20000 + C 5000 + D 10000 + H 10000               = 45000, 4 customers
 *   Apr  A 20000 + C 5000 + D 10000 + E 10000 + H 10000     = 55000, 5 customers
 *   May  April's 55000 + B 10000                            = 65000, 6 customers
 *   Jun  A 30000 + B 10000 + C 5000 + D 10000 + E 10000 + H 10000 = 75000, 6 customers
 */

function at(day: string): Date {
  return new Date(`${day}T12:00:00Z`);
}

function subscription(
  id: string,
  customer: string,
  fields: Partial<MetricSubscription> = {},
): MetricSubscription {
  return {
    id,
    customerId: customer,
    status: "active",
    amountCents: 10000,
    interval: "month",
    currentPeriodEnd: null,
    canceledAt: null,
    currency: "usd",
    customerName: `Customer ${customer}`,
    customerEmail: `${customer.toLowerCase()}@example.test`,
    ...fields,
  };
}

let paymentCount = 0;

function payment(subscriptionId: string, day: string, grossCents: number = 10000, taxCents: number = 0): MetricPayment {
  paymentCount += 1;

  return {
    id: `pay-${subscriptionId}-${day}-${paymentCount}`,
    subscriptionId,
    occurredAt: at(day),
    grossCents,
    taxCents,
    status: "succeeded",
  };
}

const refundedPayment = payment("i", "2026-03-03");

const SUBSCRIPTIONS: MetricSubscription[] = [
  subscription("a", "A", { startedAt: at("2026-01-05") }),
  subscription("b", "B", { status: "canceled", canceledAt: at("2026-03-10"), startedAt: at("2026-01-10") }),
  subscription("b2", "B", { startedAt: at("2026-05-12") }),
  subscription("c", "C", { amountCents: 60000, interval: "year", startedAt: at("2026-02-20") }),
  subscription("d", "D", { startedAt: at("2026-01-15") }),
  subscription("e", "E", { startedAt: at("2026-04-01") }),
  subscription("f", "F", { status: "canceled", canceledAt: at("2026-04-17"), startedAt: at("2026-04-03") }),
  subscription("g", "G", { status: "trialing", currentPeriodEnd: at("2026-06-03"), startedAt: at("2026-05-20") }),
  subscription("h", "H", { status: "past_due", startedAt: at("2026-02-01") }),
  subscription("i", "I", { status: "canceled", canceledAt: at("2026-03-04"), startedAt: at("2026-03-03") }),
];

const PAYMENTS: MetricPayment[] = [
  payment("a", "2026-01-05"),
  payment("a", "2026-02-05"),
  payment("a", "2026-03-05", 20000),
  payment("a", "2026-04-05", 20000),
  payment("a", "2026-05-05", 20000),
  payment("a", "2026-06-05", 30000),
  payment("b", "2026-01-10"),
  payment("b", "2026-02-10"),
  payment("b2", "2026-05-12"),
  payment("c", "2026-02-20", 60000),
  payment("d", "2026-01-15", 30000),
  payment("d", "2026-02-15", 30000),
  payment("d", "2026-03-15"),
  payment("d", "2026-04-15"),
  payment("d", "2026-05-15"),
  payment("e", "2026-04-15"),
  payment("e", "2026-05-15"),
  payment("h", "2026-02-01", 10800, 800),
  payment("h", "2026-03-01", 10800, 800),
  payment("h", "2026-04-01", 10800, 800),
  payment("h", "2026-05-01", 10800, 800),
  refundedPayment,
];

const REFUNDS: MetricRefund[] = [{ paymentId: refundedPayment.id, amountCents: 10000 }];

const RECORDS: Records = { subscriptions: SUBSCRIPTIONS, payments: PAYMENTS, refunds: REFUNDS };

const history = historyOf(RECORDS);

const MONTHS = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];

test("mrr is price times quantity for each paying subscription at the end of the day", () => {
  equal(mrrOf(history, "2026-01-04"), 0);
  equal(mrrOf(history, "2026-01-31"), 50000);
  equal(mrrOf(history, "2026-02-28"), 65000);

  // Mar 9: A is at quantity 2 since Mar 5, B has not canceled yet, D is
  // still at quantity 3: 20000 + 10000 + 5000 + 30000 + 10000.
  equal(mrrOf(history, "2026-03-09"), 75000);

  // Mar 10: B cancels that day and no longer counts at its end.
  equal(mrrOf(history, "2026-03-10"), 65000);
  equal(mrrOf(history, "2026-03-31"), 45000);
  equal(mrrOf(history, "2026-04-30"), 55000);
  equal(mrrOf(history, "2026-05-31"), 65000);
  equal(mrrOf(history, "2026-06-30"), 75000);
  equal(payingCustomersOf(history, "2026-05-31"), 6);
});

test("a yearly price counts as a twelfth, rounded to a cent", () => {
  // $1,000 a year is 100000 / 12 = 8333.33, so 8333. At quantity 2 it is
  // 200000 / 12 = 16666.67, so 16667.
  const yearly = subscription("y", "Y", { amountCents: 100000, interval: "year" });
  const one = historyOf({ subscriptions: [yearly], payments: [payment("y", "2026-01-01", 100000)], refunds: [] });
  const two = historyOf({ subscriptions: [yearly], payments: [payment("y", "2026-01-01", 200000)], refunds: [] });

  equal(mrrOf(one, "2026-06-30"), 8333);
  equal(mrrOf(two, "2026-06-30"), 16667);

  // C pays $600 a year: 5000 a month from Feb 20.
  equal(mrrOf(historyOf({ ...RECORDS, subscriptions: [SUBSCRIPTIONS[3]] }), "2026-02-28"), 5000);
});

test("a trial that has not paid and a payment refunded in full count nothing", () => {
  const only = (id: string) => historyOf({ ...RECORDS, subscriptions: SUBSCRIPTIONS.filter((each) => each.id === id) });

  equal(mrrOf(only("g"), "2026-06-30"), 0);
  equal(mrrOf(only("f"), "2026-04-10"), 0);
  equal(mrrOf(only("i"), "2026-03-03"), 0);

  // E counts from the day of its first payment, not from the start of its trial.
  equal(mrrOf(only("e"), "2026-04-14"), 0);
  equal(mrrOf(only("e"), "2026-04-15"), 10000);
});

test("end = start + new + expansion + reactivation - contraction - churned in every month", () => {
  for (const month of MONTHS) {
    const m = mrrMovementsOf(history, month);

    equal(
      m.endCents,
      m.startCents + m.newCents + m.expansionCents + m.reactivationCents - m.contractionCents - m.churnedCents,
    );
  }

  // Each month starts where the month before ended.
  const series = mrrByMonthOf(history, 6, "2026-06-30");

  equal(series.map((each) => each.month), MONTHS);
  equal(series.map((each) => each.endCents), [50000, 65000, 45000, 55000, 65000, 75000]);
  equal(series.map((each) => each.startCents), [0, 50000, 65000, 45000, 55000, 65000]);
  equal(series.map((each) => each.endCustomers), [3, 5, 4, 5, 6, 6]);
});

test("a customer's first paid subscription is new", () => {
  // January: A 10000, B 10000 and D 30000 all pay for the first time.
  const january = mrrMovementsOf(history, "2026-01");

  equal(january.startCents, 0);
  equal(january.newCents, 50000);
  equal(january.newCustomers, 3);
  equal(january.endCents, 50000);

  // February: C 5000 and H 10000.
  equal(mrrMovementsOf(history, "2026-02").newCents, 15000);

  // April: E converts from its trial.
  equal(mrrMovementsOf(history, "2026-04").newCents, 10000);
});

test("an upgrade is expansion, a downgrade is contraction, a cancellation is churn in its month", () => {
  // March: A goes from quantity 1 to 2 (+10000), D from 3 to 1 (-20000),
  // B cancels on Mar 10 (-10000). 65000 + 10000 - 20000 - 10000 = 45000.
  const march = mrrMovementsOf(history, "2026-03");

  equal(march.startCents, 65000);
  equal(march.expansionCents, 10000);
  equal(march.contractionCents, 20000);
  equal(march.churnedCents, 10000);
  equal(march.churnedCustomers, 1);
  equal(march.newCents, 0);
  equal(march.reactivationCents, 0);
  equal(march.endCents, 45000);

  // The cancellation is in March and in no other month.
  equal(mrrMovementsOf(history, "2026-02").churnedCents, 0);
  equal(mrrMovementsOf(history, "2026-04").churnedCents, 0);

  // Customer by customer, the largest change first.
  equal(
    march.customers.map((each) => [each.customerId, each.kind, each.changeCents]),
    [
      ["D", "contraction", -20000],
      ["A", "expansion", 10000],
      ["B", "churned", -10000],
    ],
  );

  equal(march.customers[2].customerName, "Customer B");
});

test("a month that is not over stops at the as of day", () => {
  // By Mar 9 only A's upgrade has happened: 65000 + 10000 = 75000.
  const partial = mrrMovementsOf(history, "2026-03", "2026-03-09");

  equal(partial.expansionCents, 10000);
  equal(partial.churnedCents, 0);
  equal(partial.contractionCents, 0);
  equal(partial.endCents, 75000);
});

test("a customer who comes back is a reactivation, not new", () => {
  // May: B paid in January, canceled in March, and pays again on May 12.
  const may = mrrMovementsOf(history, "2026-05");

  equal(may.reactivationCents, 10000);
  equal(may.reactivatedCustomers, 1);
  equal(may.newCents, 0);
  equal(may.customers.map((each) => [each.customerId, each.kind]), [["B", "reactivation"]]);
});

test("customer churn rate is churned customers over customers at the start", () => {
  // January starts with no customer.
  equal(customerChurnRateOf(history, "2026-01"), 0);
  equal(customerChurnRateOf(historyOf({ subscriptions: [], payments: [], refunds: [] }), "2026-03"), 0);

  // March: B of the 5 customers at the start.
  equal(customerChurnRateOf(history, "2026-03"), 1 / 5);
  equal(customerChurnRateOf(history, "2026-04"), 0);
});

test("gross revenue churn rate is churned plus contraction over MRR at the start", () => {
  // March: (10000 + 20000) / 65000. A's expansion is not taken off.
  equal(revenueChurnRateOf(history, "2026-03"), 30000 / 65000);
  equal(revenueChurnRateOf(history, "2026-01"), 0);
});

test("net revenue retention is below 100% with churn and above it with expansion", () => {
  // March: (65000 + 10000 - 20000 - 10000) / 65000 = 45000 / 65000, about 69.2%.
  equal(netRevenueRetentionOf(history, "2026-03"), 45000 / 65000);

  // June: A goes to quantity 3. (65000 + 10000) / 65000, about 115.4%.
  equal(netRevenueRetentionOf(history, "2026-06"), 75000 / 65000);

  // May: the reactivation is not from a customer paying at the start. 55000 / 55000.
  equal(netRevenueRetentionOf(history, "2026-05"), 1);

  // January: no MRR at the start.
  equal(netRevenueRetentionOf(history, "2026-01"), null);
});

test("arpu is MRR over paying customers", () => {
  // May 31: 65000 / 6 = 10833.33. Jun 30: 75000 / 6.
  equal(arpuOf(history, "2026-05-31"), 10833);
  equal(arpuOf(history, "2026-06-30"), 12500);
  equal(arpuOf(history, "2026-01-01"), 0);
});

test("ltv is arpu over the average churn of the six months before", () => {
  // Jul 15: churn in Jan to Jun is 0, 0, 0.2, 0, 0, 0, so 0.2 / 6 on
  // average. ARPU is 12500. 12500 / (0.2 / 6) = 375000.
  equal(ltvOf(history, "2026-07-15"), 375000);

  // Feb 15: no customer churned in the six months before.
  equal(ltvOf(history, "2026-02-15"), null);
});

test("a trial that pays is converted and one that cancels is not", () => {
  // April: E and F start trials. E pays on Apr 15, F cancels unpaid.
  const april = trialsOf(history, "2026-04", "2026-06-30");

  equal(april.started, 2);
  equal(april.converted, 1);
  equal(april.conversionRate, 0.5);

  // Before E's first payment nothing has converted.
  equal(trialsOf(history, "2026-04", "2026-04-10").converted, 0);

  // May: G starts a trial and is still in it. B's second subscription paid
  // on its first day, so it is not a trial.
  const may = trialsOf(history, "2026-05", "2026-06-30");

  equal(may.started, 1);
  equal(may.converted, 0);
  equal(may.conversionRate, 0);

  // January: A, B and D paid on their first day.
  equal(trialsOf(history, "2026-01", "2026-06-30").started, 0);
  equal(trialsOf(history, "2026-01", "2026-06-30").conversionRate, null);

  equal(may.active.map((each) => [each.customerId, each.endsOn, each.monthlyCents]), [["G", "2026-06-03", 10000]]);
});

test("without a start date the trial counts are null and the running trials are still listed", () => {
  const bare = historyOf({
    ...RECORDS,
    subscriptions: SUBSCRIPTIONS.map(({ startedAt, ...rest }) => rest),
  });

  const april = trialsOf(bare, "2026-04", "2026-06-30");

  equal(april.started, null);
  equal(april.converted, null);
  equal(april.conversionRate, null);
  equal(april.active.map((each) => each.customerId), ["G"]);
});

test("revenue at risk is the MRR of the past due subscriptions", () => {
  const failed = failedPaymentsOf(history, "2026-06-30");

  // H pays 10800 with 800 of tax: quantity 1 of the 10000 price.
  equal(failed.atRiskCents, 10000);
  equal(failed.subscriptions.map((each) => [each.customerId, each.monthlyCents]), [["H", 10000]]);
});

test("overview has each headline number and the same number for the month before", () => {
  const overview = overviewOf(history, "2026-06-30");

  equal(overview.month, "2026-06");
  equal(overview.currency, "usd");
  equal(overview.mrr, { value: 75000, previous: 65000, change: 10000 });
  equal(overview.arr, { value: 900000, previous: 780000, change: 120000 });
  equal(overview.payingCustomers, { value: 6, previous: 6, change: 0 });
  equal(overview.arpu, { value: 12500, previous: 10833, change: 1667 });

  // LTV on Jun 30 uses Dec to May (0.2 / 6): 12500 / (0.2 / 6) = 375000.
  // On May 31 it uses Nov to Apr, the same average: 10833 / (0.2 / 6) = 324990.
  equal(overview.ltv, { value: 375000, previous: 324990, change: 50010 });
  equal(overview.netRevenueRetention.value, 75000 / 65000);
  equal(overview.netRevenueRetention.previous, 1);
  equal(overview.customerChurnRate, { value: 0, previous: 0, change: 0 });
  equal(overview.revenueChurnRate, { value: 0, previous: 0, change: 0 });

  // No trial started in June. One started in May and has not paid.
  equal(overview.trialConversionRate, { value: null, previous: 0, change: null });
  equal(overview.revenueAtRisk, { value: 10000, previous: null, change: null });
});
