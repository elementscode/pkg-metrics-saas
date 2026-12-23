import { test, equal } from "@elements/app";
import {
  arpuOf,
  customerChurnRateOf,
  failedPaymentsOf,
  historyOf,
  ltvOf,
  monthDetailOf,
  mrrByMonthOf,
  mrrMovementsOf,
  mrrOf,
  netRevenueRetentionOf,
  overviewOf,
  payingCustomersOf,
  revenueChurnRateOf,
  trialsDecidedOf,
  trialsOf,
} from "./metrics";
import { MetricPayment, MetricSubscription, Records } from "./models";
import { PaymentState, PriceInterval, SubscriptionStatus, recurringCents } from "@elements/billing/models";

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
    status: SubscriptionStatus.Active,
    amountCents: 10000,
    interval: PriceInterval.Month,
    currentPeriodEndsAt: null,
    canceledAt: null,
    currency: "USD",
    productName: "Team",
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
    state: PaymentState.Succeeded,
  };
}

/* A payment whose refunds add up to all of it, as billing's listPayments() returns it. */
function refundedInFull(subscriptionId: string, day: string): MetricPayment {
  return { ...payment(subscriptionId, day), state: PaymentState.Refunded };
}

const SUBSCRIPTIONS: MetricSubscription[] = [
  subscription("a", "A", { startedAt: at("2026-01-05"), quantity: 3 }),
  subscription("b", "B", { status: SubscriptionStatus.Canceled, canceledAt: at("2026-03-10"), startedAt: at("2026-01-10") }),
  subscription("b2", "B", { startedAt: at("2026-05-12") }),
  subscription("c", "C", { amountCents: 60000, interval: PriceInterval.Year, startedAt: at("2026-02-20") }),
  subscription("d", "D", { startedAt: at("2026-01-15") }),
  subscription("e", "E", { startedAt: at("2026-04-01") }),
  subscription("f", "F", { status: SubscriptionStatus.Canceled, canceledAt: at("2026-04-17"), startedAt: at("2026-04-03") }),
  subscription("g", "G", { status: SubscriptionStatus.Trialing, currentPeriodEndsAt: at("2026-06-03"), startedAt: at("2026-05-20") }),
  subscription("h", "H", { status: SubscriptionStatus.PastDue, startedAt: at("2026-02-01") }),
  subscription("i", "I", { status: SubscriptionStatus.Canceled, canceledAt: at("2026-03-04"), startedAt: at("2026-03-03") }),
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
  refundedInFull("i", "2026-03-03"),
];

const RECORDS: Records = { subscriptions: SUBSCRIPTIONS, payments: PAYMENTS };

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
  const yearly = subscription("y", "Y", { amountCents: 100000, interval: PriceInterval.Year });
  const one = historyOf({ subscriptions: [yearly], payments: [payment("y", "2026-01-01", 100000)] });

  const two = historyOf({
    subscriptions: [{ ...yearly, quantity: 2 }],
    payments: [payment("y", "2026-01-01", 200000)],
  });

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
  equal(customerChurnRateOf(historyOf({ subscriptions: [], payments: [] }), "2026-03"), 0);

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
  equal(april.decided, 2);
  equal(april.converted, 1);
  equal(april.conversionRate, 0.5);

  // Before E's first payment nothing has converted, and neither trial is
  // decided, so there is no rate.
  equal(trialsOf(history, "2026-04", "2026-04-10").converted, 0);
  equal(trialsOf(history, "2026-04", "2026-04-10").decided, 0);
  equal(trialsOf(history, "2026-04", "2026-04-10").conversionRate, null);

  // May: G starts a trial and is still in it, so May has no decided trial
  // and no rate. B's second subscription paid on its first day, so it is
  // not a trial.
  const may = trialsOf(history, "2026-05", "2026-06-30");

  equal(may.started, 1);
  equal(may.decided, 0);
  equal(may.converted, 0);
  equal(may.conversionRate, null);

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
  equal(april.decided, null);
  equal(april.converted, null);
  equal(april.conversionRate, null);
  equal(april.active.map((each) => each.customerId), ["G"]);
});

test("trials are counted from the stored startedAt and trialEndsAt", () => {
  /*
   * Seven subscriptions that began in April, each with a trialEndsAt field.
   *
   * T1  trial to Apr 15, pays Apr 15: converted.
   * T2  trial to Apr 16, canceled, never paid: not converted.
   * T3  trial to Apr 17, active, no payment yet: converted by its status.
   * T4  no trial (trialEndsAt null), first pays Apr 10: not a trial, though
   *     it paid after it started.
   * T5  trial to Apr 19, its only payment refunded in full, canceled: not
   *     converted.
   * T6  trial to Apr 20, paid a fee on Apr 6 inside the trial, past due
   *     after it: a trial, and not converted.
   * T7  trial to Jul 1, trialing, quantity 2: started, still running.
   */
  const refunded = refundedInFull("t5", "2026-04-19");

  const stored = historyOf({
    subscriptions: [
      subscription("t1", "T1", { startedAt: at("2026-04-01"), trialEndsAt: at("2026-04-15") }),
      subscription("t2", "T2", {
        status: SubscriptionStatus.Canceled,
        canceledAt: at("2026-04-10"),
        startedAt: at("2026-04-02"),
        trialEndsAt: at("2026-04-16"),
      }),
      subscription("t3", "T3", { startedAt: at("2026-04-03"), trialEndsAt: at("2026-04-17") }),
      subscription("t4", "T4", { startedAt: at("2026-04-04"), trialEndsAt: null }),
      subscription("t5", "T5", {
        status: SubscriptionStatus.Canceled,
        canceledAt: at("2026-04-21"),
        startedAt: at("2026-04-05"),
        trialEndsAt: at("2026-04-19"),
      }),
      subscription("t6", "T6", { status: SubscriptionStatus.PastDue, startedAt: at("2026-04-06"), trialEndsAt: at("2026-04-20") }),
      subscription("t7", "T7", {
        status: SubscriptionStatus.Trialing,
        startedAt: at("2026-04-07"),
        trialEndsAt: at("2026-07-01"),
        currentPeriodEndsAt: at("2026-07-02"),
        quantity: 2,
      }),
    ],
    payments: [
      payment("t1", "2026-04-15"),
      payment("t4", "2026-04-10"),
      refunded,
      payment("t6", "2026-04-06", 2000),
    ],  });

  // Six trials started: every one but T4. T7 is still running, so five are
  // decided. T1 and T3 converted.
  const april = trialsOf(stored, "2026-04", "2026-06-30");

  equal(april.started, 6);
  equal(april.decided, 5);
  equal(april.converted, 2);
  equal(april.conversionRate, 2 / 5);

  // On Apr 16 only T1's trial has ended and been paid. T2 was canceled on
  // Apr 10 and its trial ended Apr 16, so it is decided too. T3's ends Apr 17.
  equal(trialsOf(stored, "2026-04", "2026-04-16").converted, 1);
  equal(trialsOf(stored, "2026-04", "2026-04-16").decided, 2);
  equal(trialsOf(stored, "2026-04", "2026-04-16").conversionRate, 0.5);

  // On Apr 12 T2 is decided because it was canceled, before its trialEndsAt.
  equal(trialsOf(stored, "2026-04", "2026-04-12").decided, 1);
  equal(trialsOf(stored, "2026-04", "2026-04-12").conversionRate, 0);

  // On Apr 5 four trials have started and none is decided: no rate.
  equal(trialsOf(stored, "2026-04", "2026-04-05").started, 4);
  equal(trialsOf(stored, "2026-04", "2026-04-05").decided, 0);
  equal(trialsOf(stored, "2026-04", "2026-04-05").converted, 0);
  equal(trialsOf(stored, "2026-04", "2026-04-05").conversionRate, null);

  // The running trial ends on the day of its trialEndsAt and would add two
  // times the price.
  equal(april.active.map((each) => [each.customerId, each.endsOn, each.monthlyCents]), [["T7", "2026-07-01", 20000]]);
});

test("a running trial is left out of the conversion rate: 4 converted of 7 decided", () => {
  /*
   * Ten trials started in June, seen on Jun 25.
   *
   * R1 to R4   trial to Jun 15, paid on Jun 15: converted.
   * R5 to R7   trial to Jun 16, canceled when it ended, never paid: decided
   *            and not converted.
   * R8 to R10  trial to Jul 5, trialing: still running.
   *
   * One trial started in May, to May 15, paid on May 15: May is 1 of 1.
   */
  const subscriptions: MetricSubscription[] = [
    subscription("m1", "M1", { startedAt: at("2026-05-01"), trialEndsAt: at("2026-05-15") }),
  ];

  const payments: MetricPayment[] = [payment("m1", "2026-05-15"), payment("m1", "2026-06-15")];

  for (let index = 1; index <= 10; index++) {
    const id = `r${index}`;
    const started = at(index < 10 ? `2026-06-0${index}` : "2026-06-10");

    if (index <= 4) {
      subscriptions.push(subscription(id, id.toUpperCase(), { startedAt: started, trialEndsAt: at("2026-06-15") }));
      payments.push(payment(id, "2026-06-15"));
    } else if (index <= 7) {
      subscriptions.push(subscription(id, id.toUpperCase(), {
        status: SubscriptionStatus.Canceled,
        canceledAt: at("2026-06-16"),
        startedAt: started,
        trialEndsAt: at("2026-06-16"),
      }));
    } else {
      subscriptions.push(subscription(id, id.toUpperCase(), {
        status: SubscriptionStatus.Trialing,
        startedAt: started,
        trialEndsAt: at("2026-07-05"),
      }));
    }
  }

  const running = historyOf({ subscriptions, payments });
  const june = trialsOf(running, "2026-06", "2026-06-25");

  equal(june.started, 10);
  equal(june.decided, 7);
  equal(june.converted, 4);
  equal(june.conversionRate, 4 / 7);
  equal(`${((june.conversionRate ?? 0) * 100).toFixed(1)}%`, "57.1%");
  equal(june.active.length, 3);

  // The overview compares the trials that ended in each month: 4 of 7 against 1 of 1.
  const overview = overviewOf(running, "2026-06-25");

  equal(overview.trialConversionRate.value, 4 / 7);
  equal(overview.trialConversionRate.previous, 1);

  // On Jun 12 no trial of June is decided, so the rate is null and not 0.
  const early = trialsOf(running, "2026-06", "2026-06-12");

  equal(early.started, 10);
  equal(early.decided, 0);
  equal(early.conversionRate, null);
  equal(overviewOf(running, "2026-06-12").trialConversionRate, { value: null, previous: 1, change: null });
});

test("a trial counts in the month its trial ended, on the overview and on the month page alike", () => {
  /*
   * Read on Jun 25.
   *
   * S1  trial May 20 to Jun 3, paid on Jun 3: started in May, converted in June.
   * S2  trial May 25 to Jun 8, canceled when it ended, never paid: started
   *     in May, decided in June and not converted.
   * S3  trial May 2 to May 16, paid on May 16: started and converted in May.
   * S4  trial Jun 10 to Jun 24, paid on Jun 24: started and converted in June.
   * S5  trial Jun 20 to Jul 4, trialing: started in June, still running.
   * S6  trial May 28 to Jun 11, canceled on May 30: decided in May, the
   *     month the subscription ended, and not converted.
   *
   * By the month a trial ended: May is S3 and S6, 1 of 2. June is S1, S2
   * and S4, 2 of 3. By the month a trial started, June would be S4 alone.
   */
  const ends = historyOf({
    subscriptions: [
      subscription("s1", "S1", { startedAt: at("2026-05-20"), trialEndsAt: at("2026-06-03") }),
      subscription("s2", "S2", {
        status: SubscriptionStatus.Canceled,
        canceledAt: at("2026-06-08"),
        startedAt: at("2026-05-25"),
        trialEndsAt: at("2026-06-08"),
      }),
      subscription("s3", "S3", { startedAt: at("2026-05-02"), trialEndsAt: at("2026-05-16") }),
      subscription("s4", "S4", { startedAt: at("2026-06-10"), trialEndsAt: at("2026-06-24") }),
      subscription("s5", "S5", { status: SubscriptionStatus.Trialing, startedAt: at("2026-06-20"), trialEndsAt: at("2026-07-04") }),
      subscription("s6", "S6", {
        status: SubscriptionStatus.Canceled,
        canceledAt: at("2026-05-30"),
        startedAt: at("2026-05-28"),
        trialEndsAt: at("2026-06-11"),
      }),
    ],
    payments: [payment("s1", "2026-06-03"), payment("s3", "2026-05-16"), payment("s4", "2026-06-24")],  });

  const june = trialsOf(ends, "2026-06", "2026-06-25");

  equal(june.started, 2);
  equal(june.decided, 3);
  equal(june.converted, 2);
  equal(june.conversionRate, 2 / 3);

  const may = trialsOf(ends, "2026-05", "2026-06-25");

  equal(may.started, 4);
  equal(may.decided, 2);
  equal(may.converted, 1);
  equal(may.conversionRate, 0.5);

  // The overview's number, the month page's number and trialsDecidedOf are
  // one number for a month.
  const overview = overviewOf(ends, "2026-06-25");
  const junePage = monthDetailOf(ends, "2026-06", "2026-06-25");
  const mayPage = monthDetailOf(ends, "2026-05", "2026-06-25");

  equal(overview.trialConversionRate.value, 2 / 3);
  equal(overview.trialConversionRate.previous, 0.5);
  equal(junePage?.trials.conversionRate, overview.trialConversionRate.value);
  equal(mayPage?.trials.conversionRate, overview.trialConversionRate.previous);
  equal(trialsDecidedOf(ends, "2026-06", "2026-06-25"), { month: "2026-06", decided: 3, converted: 2, conversionRate: 2 / 3 });

  // On Jun 5 only S1 of June's trials has ended.
  equal(trialsOf(ends, "2026-06", "2026-06-05").decided, 1);
  equal(overviewOf(ends, "2026-06-05").trialConversionRate.value, 1);
});

test("with no startedAt on any subscription no trial is counted in a month", () => {
  const bare = historyOf({
    subscriptions: [subscription("n1", "N1")],
    payments: [payment("n1", "2026-04-15")],  });

  equal(trialsDecidedOf(bare, "2026-04", "2026-06-30"), {
    month: "2026-04",
    decided: 0,
    converted: 0,
    conversionRate: null,
  });
  equal(trialsOf(bare, "2026-04", "2026-06-30").conversionRate, null);
});

test("a stored quantity of 2 is expansion in the month the payments changed", () => {
  // Q pays 10000 on Jan 5 and Feb 5, then 14000 on Mar 5: a second seat
  // charged for part of a period. Billing stores quantity 2.
  const payments = [
    payment("q", "2026-01-05"),
    payment("q", "2026-02-05"),
    payment("q", "2026-03-05", 14000),
  ];

  const stored = historyOf({ subscriptions: [subscription("q", "Q", { quantity: 2 })], payments });

  equal(mrrOf(stored, "2026-02-28"), 10000);
  equal(mrrOf(stored, "2026-03-31"), 20000);

  const march = mrrMovementsOf(stored, "2026-03");

  equal(march.expansionCents, 10000);
  equal(march.customers.map((each) => [each.customerId, each.kind, each.changeCents]), [["Q", "expansion", 10000]]);

  // A row with no quantity is for one, so the 14000 payment starts a run
  // at the stored price for one and nothing moves.
  const derived = historyOf({ subscriptions: [subscription("q", "Q")], payments });

  equal(mrrOf(derived, "2026-03-31"), 10000);
  equal(mrrMovementsOf(derived, "2026-03").expansionCents, 0);

  // R has paid 14000 every month for two seats at a lower rate. Its
  // quantity is the stored 2 from its first payment, with no movement after.
  const steady = historyOf({
    subscriptions: [subscription("r", "R", { quantity: 2 })],
    payments: [payment("r", "2026-01-05", 14000), payment("r", "2026-02-05", 14000)],  });

  equal(mrrOf(steady, "2026-01-31"), 20000);
  equal(mrrMovementsOf(steady, "2026-02").expansionCents, 0);
});

test("a subscription canceled at the end of its period churns in the month of endedAt", () => {
  // S pays Oct 15 and Nov 15, asks to cancel on Nov 20, and ends Dec 15.
  const payments = [payment("s", "2026-10-15"), payment("s", "2026-11-15")];
  const asked = { canceledAt: at("2026-11-20"), currentPeriodEndsAt: at("2026-12-15") };

  const ended = historyOf({
    subscriptions: [subscription("s", "S", { ...asked, status: SubscriptionStatus.Canceled, endedAt: at("2026-12-15") })],
    payments,  });

  equal(mrrOf(ended, "2026-11-30"), 10000);
  equal(mrrOf(ended, "2026-12-14"), 10000);
  equal(mrrOf(ended, "2026-12-15"), 0);
  equal(mrrMovementsOf(ended, "2026-11").churnedCents, 0);
  equal(mrrMovementsOf(ended, "2026-12").churnedCents, 10000);
  equal(mrrMovementsOf(ended, "2026-12").churnedCustomers, 1);
  equal(customerChurnRateOf(ended, "2026-12"), 1);

  // Before it ends it is still active and still counts.
  const waiting = historyOf({ subscriptions: [subscription("s", "S", asked)], payments });

  equal(mrrOf(waiting, "2026-12-31"), 10000);

  // A row with no endedAt churns on the day of canceledAt, as before.
  const old = historyOf({
    subscriptions: [subscription("s", "S", { ...asked, status: SubscriptionStatus.Canceled, endedAt: null })],
    payments,  });

  equal(mrrMovementsOf(old, "2026-11").churnedCents, 10000);
  equal(mrrMovementsOf(old, "2026-12").churnedCents, 0);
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
  equal(overview.currency, "USD");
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

  // No trial ended in June or in May: the one that started in May is
  // still running.
  equal(overview.trialConversionRate, { value: null, previous: null, change: null });
  equal(overview.revenueAtRisk, { value: 10000, previous: null, change: null });
});

test("a month's detail holds the equation and puts each customer in the table of their movement", () => {
  // March, read on Jun 20: A goes from quantity 1 to 2, D from 3 to 1, and
  // B cancels. 65000 + 0 + 10000 + 0 - 20000 - 10000 = 45000.
  const march = monthDetailOf(history, "2026-03", "2026-06-20")!;
  const m = march.movements;

  equal(m.endCents, m.startCents + m.newCents + m.expansionCents + m.reactivationCents - m.contractionCents - m.churnedCents);
  equal([m.startCents, m.newCents, m.expansionCents, m.reactivationCents], [65000, 0, 10000, 0]);
  equal([m.contractionCents, m.churnedCents, m.endCents], [20000, 10000, 45000]);

  const of = (kind: string) => m.customers.filter((each) => each.kind === kind).map((each) => each.customerId);

  equal(of("new"), []);
  equal(of("expansion"), ["A"]);
  equal(of("reactivation"), []);
  equal(of("contraction"), ["D"]);
  equal(of("churned"), ["B"]);

  // The largest change is first: D 20000, then A and B at 10000 by id.
  equal(m.customers.map((each) => each.customerId), ["D", "A", "B"]);

  equal(march.startDay, "2026-02-28");
  equal(march.endDay, "2026-03-31");
  equal(march.current, false);
  equal(march.currency, "USD");

  // 1 of the 5 customers paying on Feb 28 canceled. 30000 of 65000 was
  // lost, and the 5 pay 45000 at the end.
  equal(march.customerChurnRate, 1 / 5);
  equal(march.revenueChurnRate, 30000 / 65000);
  equal(march.netRevenueRetention, 45000 / 65000);

  // May: B comes back, and nobody else moves.
  const may = monthDetailOf(history, "2026-05", "2026-06-20")!.movements;

  equal(may.customers.map((each) => [each.customerId, each.kind]), [["B", "reactivation"]]);

  // April: E pays for the first time.
  const april = monthDetailOf(history, "2026-04", "2026-06-20")!.movements;

  equal(april.customers.map((each) => [each.customerId, each.kind]), [["E", "new"]]);
});

test("a customer's movement says the plan and quantity before and after", () => {
  const march = mrrMovementsOf(history, "2026-03");
  const one = (customer: string) => march.customers.find((each) => each.customerId === customer)!;
  const team = (quantity: number) => ({ productName: "Team", amountCents: 10000, interval: PriceInterval.Month, quantity });
  const paid = (amountCents: number) => ({ productName: "", amountCents, interval: PriceInterval.Month, quantity: 1 });

  // A paid 10000 and then 20000 before the run of payments it is on now,
  // so both are the amount paid, with no product and no quantity worked out.
  equal(one("A").before, [paid(10000)]);
  equal(one("A").after, [paid(20000)]);

  // D paid 30000, then 10000 from March on: the plan billing stores.
  equal(one("D").before, [paid(30000)]);
  equal(one("D").after, [team(1)]);
  equal(one("B").before, [team(1)]);
  equal(one("B").after, []);

  // In June A is on the plan billing stores, for three.
  const june = mrrMovementsOf(history, "2026-06").customers.find((each) => each.customerId === "A")!;

  equal(june.before, [paid(20000)]);
  equal(june.after, [team(3)]);

  // C is new in February on the yearly price.
  const c = mrrMovementsOf(history, "2026-02").customers.find((each) => each.customerId === "C")!;

  equal(c.before, []);
  equal(c.after, [{ productName: "Team", amountCents: 60000, interval: PriceInterval.Year, quantity: 1 }]);
});

test("a month's detail names the months before and after it", () => {
  // The first subscription began on Jan 5, and the day read is Jun 20.
  const january = monthDetailOf(history, "2026-01", "2026-06-20")!;

  equal(january.previousMonth, null);
  equal(january.nextMonth, "2026-02");

  const march = monthDetailOf(history, "2026-03", "2026-06-20")!;

  equal(march.previousMonth, "2026-02");
  equal(march.nextMonth, "2026-04");

  // June is not over: it stops on the day read and has no next month.
  const june = monthDetailOf(history, "2026-06", "2026-06-20")!;

  equal(june.previousMonth, "2026-05");
  equal(june.nextMonth, null);
  equal(june.current, true);
  equal(june.endDay, "2026-06-20");
  equal(june.movements.endCents, 75000);
});

test("there is no detail for text that is not a month, a month to come, or one before the first subscription", () => {
  equal(monthDetailOf(history, "2026-13", "2026-06-20"), null);
  equal(monthDetailOf(history, "2026-00", "2026-06-20"), null);
  equal(monthDetailOf(history, "2026-8", "2026-06-20"), null);
  equal(monthDetailOf(history, "august", "2026-06-20"), null);
  equal(monthDetailOf(history, "", "2026-06-20"), null);
  equal(monthDetailOf(history, "2026-03-01", "2026-06-20"), null);
  equal(monthDetailOf(history, "2026-07", "2026-06-20"), null);
  equal(monthDetailOf(history, "2025-12", "2026-06-20"), null);

  // With no subscription at all, no month has a page.
  const empty = historyOf({ subscriptions: [], payments: [] });

  equal(monthDetailOf(empty, "2026-06", "2026-06-20"), null);
});

test("trials are counted in the month their outcome became known", () => {
  // April: E's trial converts on Apr 15, and F cancels on Apr 17 without paying.
  equal(trialsDecidedOf(history, "2026-04", "2026-06-20"), {
    month: "2026-04",
    decided: 2,
    converted: 1,
    conversionRate: 0.5,
  });

  // March: I's only payment was refunded in full, and I canceled on Mar 4.
  equal(trialsDecidedOf(history, "2026-03", "2026-06-20"), {
    month: "2026-03",
    decided: 1,
    converted: 0,
    conversionRate: 0,
  });

  // May: G's trial started on May 20 and is still running, so it is in no month.
  equal(trialsDecidedOf(history, "2026-05", "2026-06-20").decided, 0);
  equal(trialsDecidedOf(history, "2026-05", "2026-06-20").conversionRate, null);

  // A trial with a trialEndsAt is decided on that day, and on the day the
  // subscription ended when that came first.
  const dated = historyOf({
    subscriptions: [
      subscription("t1", "T1", { startedAt: at("2026-03-20"), trialEndsAt: at("2026-04-03") }),
      subscription("t2", "T2", {
        status: SubscriptionStatus.Canceled,
        startedAt: at("2026-03-25"),
        trialEndsAt: at("2026-04-08"),
        endedAt: at("2026-03-30"),
      }),
    ],
    payments: [payment("t1", "2026-04-03")],  });

  equal(trialsDecidedOf(dated, "2026-03", "2026-06-20"), { month: "2026-03", decided: 1, converted: 0, conversionRate: 0 });
  equal(trialsDecidedOf(dated, "2026-04", "2026-06-20"), { month: "2026-04", decided: 1, converted: 1, conversionRate: 1 });

  // Read on Apr 1, t1's trial has not ended yet.
  equal(trialsDecidedOf(dated, "2026-04", "2026-04-01").decided, 0);
});

test("MRR of a paying subscription is billing's recurringCents, to the cent", () => {
  // $100 a year for two is 20000 / 12 = 1666.67, which both write as 1667.
  // $100 a year for one is 833. Rounded apart and added, they are 2500.
  const two = subscription("y2", "Y2", { amountCents: 10000, interval: PriceInterval.Year, quantity: 2 });
  const one = subscription("y1", "Y1", { amountCents: 10000, interval: PriceInterval.Year, quantity: 1 });
  const monthly = subscription("m3", "M3", { quantity: 3 });

  const history = historyOf({
    subscriptions: [two, one, monthly],
    payments: [
      payment("y2", "2026-02-01", 20000),
      payment("y1", "2026-02-01", 10000),
      payment("m3", "2026-02-01", 30000),
    ],  });

  const terms = (each: MetricSubscription) => ({
    status: each.status,
    amountCents: each.amountCents,
    interval: each.interval,
    quantity: each.quantity ?? 1,
  });

  equal(recurringCents(terms(two)), 1667);
  equal(recurringCents(terms(one)), 833);
  equal(recurringCents(terms(monthly)), 30000);
  equal(mrrOf(history, "2026-02-28"), recurringCents(terms(two)) + recurringCents(terms(one)) + recurringCents(terms(monthly)));
});
