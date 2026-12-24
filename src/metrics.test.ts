import { test, equal } from "@elements/app";
import { at, canceled, change, subscription, trialing } from "./fixtures";
import {
  arpuOf,
  customerChurnRateOf,
  dayOf,
  failedPaymentsOf,
  firstMonthOf,
  historyOf,
  ltvOf,
  monthDetailOf,
  mrrByMonthOf,
  mrrMovementsOf,
  mrrOf,
  netNewMrrOf,
  netRevenueRetentionOf,
  overviewOf,
  payingCustomersOf,
  revenueChurnRateOf,
  statementOf,
  statementSums,
  trialsDecidedOf,
  trialsOf,
} from "./metrics";
import { MetricChange, MetricStatus, MetricSubscription, MrrTotals } from "./models";

/**
 * Eleven subscriptions of ten customers over the first six months of 2026.
 * Each subscription's row is what it is in the middle of July, and each
 * change is a row of its history with what it added to recurring revenue
 * from that day on.
 *
 *   a   $100 a month from Jan 5, never changed
 *   b   $100 from Jan 10, three seats ($300) from Mar 12, two ($200) from May 20
 *   c   $50 from Feb 3, canceled Apr 15
 *   d   $120 a year ($10 a month) from Jan 20, canceled Feb 10,
 *       and a second subscription of the same customer at $100 from May 5
 *   e   a trial from Mar 1 that ended Mar 15 and paid $100 from then
 *   f   $80 from Apr 2, past due from Jun 10
 *   g   $40 from Feb 5, canceled Feb 20
 *   h   a trial from Mar 5 to Mar 19, canceled Mar 10
 *   i   a trial from Jun 20 that ends Jul 4, still running
 *   j   a trial from May 25 that ended Jun 8 and paid $60 from then
 *
 * MRR at the end of each month: Jan $210, Feb $250, Mar $550, Apr $580,
 * May $580, Jun $640.
 */
const SUBSCRIPTIONS: MetricSubscription[] = [
  subscription("a"),
  subscription("b", { startedAt: at("2026-01-10"), quantity: 2, recurringCents: 20000 }),
  subscription("c", {
    status: "canceled",
    amountCents: 5000,
    startedAt: at("2026-02-03"),
    canceledAt: at("2026-04-15"),
    endedAt: at("2026-04-15"),
    recurringCents: 0,
  }),
  subscription("d", {
    status: "canceled",
    amountCents: 12000,
    interval: "year",
    startedAt: at("2026-01-20"),
    canceledAt: at("2026-02-10"),
    endedAt: at("2026-02-10"),
    recurringCents: 0,
  }),
  subscription("d2", { customerId: "d", startedAt: at("2026-05-05") }),
  subscription("e", { startedAt: at("2026-03-01"), trialEndsAt: at("2026-03-15") }),
  subscription("f", {
    status: MetricStatus.PastDue,
    amountCents: 8000,
    startedAt: at("2026-04-02"),
    recurringCents: 8000,
  }),
  subscription("g", {
    status: "canceled",
    amountCents: 4000,
    startedAt: at("2026-02-05"),
    canceledAt: at("2026-02-20"),
    endedAt: at("2026-02-20"),
    recurringCents: 0,
  }),
  subscription("h", {
    status: "canceled",
    startedAt: at("2026-03-05"),
    trialEndsAt: at("2026-03-19"),
    canceledAt: at("2026-03-10"),
    endedAt: at("2026-03-10"),
    recurringCents: 0,
  }),
  subscription("i", {
    status: MetricStatus.Trialing,
    amountCents: 9000,
    startedAt: at("2026-06-20"),
    trialEndsAt: at("2026-07-04"),
    recurringCents: 0,
  }),
  subscription("j", {
    amountCents: 6000,
    startedAt: at("2026-05-25"),
    trialEndsAt: at("2026-06-08"),
    recurringCents: 6000,
  }),
];

const CHANGES: MetricChange[] = [
  change("a", "2026-01-05", 10000),
  change("b", "2026-01-10", 10000),
  change("b", "2026-03-12", 30000, { quantity: 3 }),
  change("b", "2026-05-20", 20000, { quantity: 2 }),
  change("c", "2026-02-03", 5000, { amountCents: 5000 }),
  canceled("c", "2026-04-15", { amountCents: 5000 }),
  change("d", "2026-01-20", 1000, { amountCents: 12000, interval: "year" }),
  canceled("d", "2026-02-10", { amountCents: 12000, interval: "year" }),
  change("d2", "2026-05-05", 10000),
  trialing("e", "2026-03-01"),
  change("e", "2026-03-15", 10000),
  change("f", "2026-04-02", 8000, { amountCents: 8000 }),
  change("f", "2026-06-10", 8000, { amountCents: 8000, status: MetricStatus.PastDue }),
  change("g", "2026-02-05", 4000, { amountCents: 4000 }),
  canceled("g", "2026-02-20", { amountCents: 4000 }),
  trialing("h", "2026-03-05"),
  canceled("h", "2026-03-10"),
  trialing("i", "2026-06-20", { amountCents: 9000 }),
  trialing("j", "2026-05-25", { amountCents: 6000 }),
  change("j", "2026-06-08", 6000, { amountCents: 6000 }),
];

const history = historyOf({ subscriptions: SUBSCRIPTIONS, changes: CHANGES });

const MONTHS = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];

const MONTH_ENDS = ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31", "2026-06-30"];

test("the day of a time is the day on the server's clock", () => {
  // Half past eleven at night on the server's clock is still that day,
  // in whatever time zone the server runs.
  equal(dayOf(new Date(2026, 11, 23, 23, 30)), "2026-12-23");
  equal(dayOf(new Date(2026, 11, 24, 0, 30)), "2026-12-24");
  equal(dayOf("2026-12-23"), "2026-12-23");
});

test("mrr at the end of a day is the sum of what each subscription's row in force adds", () => {
  equal(MONTH_ENDS.map((day) => mrrOf(history, day)), [21000, 25000, 55000, 58000, 58000, 64000]);

  // Before the first subscription there is none.
  equal(mrrOf(history, "2026-01-04"), 0);

  // A change counts from its own day: b has three seats from Mar 12.
  equal(mrrOf(history, "2026-03-11"), 25000);
  equal(mrrOf(history, "2026-03-12"), 45000);
});

test("paying customers are the customers who add something, each counted once", () => {
  equal(MONTH_ENDS.map((day) => payingCustomersOf(history, day)), [3, 3, 4, 4, 5, 6]);
});

test("a trial adds nothing until it pays, and a past due subscription still counts", () => {
  // e is in its trial until Mar 15.
  equal(mrrOf(history, "2026-03-14"), 45000);
  equal(mrrOf(history, "2026-03-15"), 55000);

  // f is past due from Jun 10 and is still in MRR.
  equal(mrrOf(history, "2026-06-09"), 64000);
  equal(mrrOf(history, "2026-06-10"), 64000);
});

test("end = start + new + expansion + reactivation - contraction - churned in every month", () => {
  let previousEnd = 0;

  for (const month of MONTHS) {
    const m = mrrMovementsOf(history, month);

    equal(m.startCents, previousEnd);
    equal(
      m.endCents,
      m.startCents + m.newCents + m.expansionCents + m.reactivationCents - m.contractionCents - m.churnedCents,
    );

    previousEnd = m.endCents;
  }

  equal(previousEnd, 64000);
});

test("a customer's first paid subscription is new", () => {
  const january = mrrMovementsOf(history, "2026-01");

  equal([january.newCents, january.newCustomers, january.endCustomers], [21000, 3, 3]);
  equal(january.customers.map((each) => [each.customerId, each.kind]), [
    ["a", "new"],
    ["b", "new"],
    ["d", "new"],
  ]);
});

test("more seats is expansion, fewer is contraction, and a cancellation is churn, each in its month", () => {
  const march = mrrMovementsOf(history, "2026-03");

  equal([march.expansionCents, march.expandedCustomers], [20000, 1]);
  equal([march.newCents, march.newCustomers], [10000, 1]);

  const april = mrrMovementsOf(history, "2026-04");

  equal([april.churnedCents, april.churnedCustomers], [5000, 1]);
  equal([april.newCents, april.expansionCents, april.contractionCents], [8000, 0, 0]);

  const may = mrrMovementsOf(history, "2026-05");

  equal([may.contractionCents, may.contractedCustomers], [10000, 1]);
  equal(may.expansionCents, 0);
});

test("a subscription canceled at its period's end churns in the month the period ends", () => {
  // The customer cancels in February, and the period that is paid for ends
  // on March 5. The subscription keeps the status active and its history
  // has no row for the end: endedAt alone says when it stopped.
  const rows = [change("p", "2026-01-05", 10000)];

  const ending = subscription("p", {
    canceledAt: at("2026-02-20"),
    currentPeriodEndsAt: at("2026-03-05"),
    endedAt: at("2026-03-05"),
  });

  // Read before the period ends, the subscription still pays.
  const running = historyOf({ subscriptions: [ending], changes: rows, readAt: at("2026-02-25") });

  equal(mrrOf(running, "2026-02-25"), 10000);
  equal(mrrMovementsOf(running, "2026-02", "2026-02-25").churnedCents, 0);

  // Read in May, after the period ended, it adds nothing now.
  const ended = historyOf({
    subscriptions: [{ ...ending, recurringCents: 0 }],
    changes: rows,
    readAt: at("2026-05-10"),
  });

  equal(mrrOf(ended, "2026-02-28"), 10000);
  equal(mrrOf(ended, "2026-03-04"), 10000);
  equal(mrrOf(ended, "2026-03-05"), 0);
  equal(mrrOf(ended, "2026-03-31"), 0);

  const march = mrrMovementsOf(ended, "2026-03");

  equal([march.churnedCents, march.churnedCustomers], [10000, 1]);
  equal(march.customers.map((each) => [each.customerId, each.kind]), [["p", "churned"]]);

  // The churn is counted once, in March, and in no later month.
  equal(mrrMovementsOf(ended, "2026-04").churnedCents, 0);
  equal(mrrMovementsOf(ended, "2026-05", "2026-05-10").churnedCents, 0);
  equal(customerChurnRateOf(ended, "2026-03"), 1);
});

test("a customer who comes back is a reactivation, not new", () => {
  const may = mrrMovementsOf(history, "2026-05");

  equal([may.reactivationCents, may.reactivatedCustomers, may.newCustomers], [10000, 1, 0]);
  equal(may.customers.find((each) => each.customerId === "d")?.kind, "reactivation");
});

test("a customer who starts and cancels inside one month makes no movement", () => {
  const february = mrrMovementsOf(history, "2026-02");

  equal(february.customers.map((each) => [each.customerId, each.kind]), [
    ["c", "new"],
    ["d", "churned"],
  ]);
});

test("a month that is not over stops at the as of day", () => {
  const march = mrrMovementsOf(history, "2026-03", "2026-03-12");

  // b's three seats count and e's trial has not ended.
  equal([march.startCents, march.expansionCents, march.newCents, march.endCents], [25000, 20000, 0, 45000]);
});

test("the customers of a month are in order of the size of their change, then of their ids", () => {
  const january = mrrMovementsOf(history, "2026-01");

  equal(january.customers.map((each) => each.changeCents), [10000, 10000, 1000]);

  const may = mrrMovementsOf(history, "2026-05");

  equal(may.customers.map((each) => [each.customerId, each.changeCents]), [
    ["b", -10000],
    ["d", 10000],
  ]);
});

test("a customer's movement says the plan and quantity before and after", () => {
  const march = mrrMovementsOf(history, "2026-03");
  const b = march.customers.find((each) => each.customerId === "b")!;

  equal(b.before, [{ productName: "Team plan", amountCents: 10000, interval: "month", quantity: 1 }]);
  equal(b.after, [{ productName: "Team plan", amountCents: 10000, interval: "month", quantity: 3 }]);
  equal([b.startCents, b.endCents, b.changeCents], [10000, 30000, 20000]);

  const e = march.customers.find((each) => each.customerId === "e")!;

  equal(e.before, []);
  equal(e.after.length, 1);
});

test("customer churn rate is churned customers over customers at the start", () => {
  equal(customerChurnRateOf(history, "2026-01"), 0);
  equal(customerChurnRateOf(history, "2026-02"), 1 / 3);
  equal(customerChurnRateOf(history, "2026-03"), 0);
  equal(customerChurnRateOf(history, "2026-04"), 1 / 4);
});

test("gross revenue churn rate is churned plus contraction over MRR at the start", () => {
  equal(revenueChurnRateOf(history, "2026-01"), 0);
  equal(revenueChurnRateOf(history, "2026-02"), 1000 / 21000);
  equal(revenueChurnRateOf(history, "2026-05"), 10000 / 58000);
});

test("net revenue retention is below 100% with churn and above it with expansion", () => {
  equal(netRevenueRetentionOf(history, "2026-01"), null);
  equal(netRevenueRetentionOf(history, "2026-03"), 45000 / 25000);
  equal(netRevenueRetentionOf(history, "2026-04"), 50000 / 55000);
});

test("arpu is MRR over paying customers, rounded to a cent", () => {
  equal(arpuOf(history, "2026-01-31"), 7000);
  equal(arpuOf(history, "2026-06-30"), 10667);
  equal(arpuOf(history, "2026-01-01"), 0);
});

test("ltv is arpu over the average churn of the six months before", () => {
  // The six months before July: churn of 1/3 in February and 1/4 in April.
  const churn = (1 / 3 + 1 / 4) / 6;

  equal(ltvOf(history, "2026-07-15"), Math.round(10667 / churn));

  // No churn in the six months before gives no finite lifetime.
  equal(ltvOf(history, "2026-02-15"), null);
});

test("a trial that becomes active is converted and one that is canceled is not", () => {
  const march = trialsOf(history, "2026-03", "2026-06-30");

  equal([march.started, march.decided, march.converted, march.conversionRate], [2, 2, 1, 0.5]);
});

test("a trial counts in the month its trial ended, not the month it started", () => {
  const may = trialsOf(history, "2026-05", "2026-06-30");

  equal([may.started, may.decided, may.converted, may.conversionRate], [1, 0, 0, null]);

  const june = trialsDecidedOf(history, "2026-06", "2026-06-30");

  equal([june.decided, june.converted, june.conversionRate], [1, 1, 1]);
});

test("a trial is decided on the day it was canceled when that came before its end", () => {
  // On Mar 12, h was canceled two days ago and e's trial has three days left.
  const march = trialsDecidedOf(history, "2026-03", "2026-03-12");

  equal([march.decided, march.converted, march.conversionRate], [1, 0, 0]);
});

test("a running trial is in no rate and is listed with the day it ends and its plan", () => {
  const june = trialsOf(history, "2026-06", "2026-06-30");

  equal([june.started, june.decided], [1, 1]);
  equal(june.active, [
    {
      subscriptionId: "i",
      customerId: "i",
      customerName: "Customer i",
      customerEmail: "i@example.test",
      endsOn: "2026-07-04",
      plan: { productName: "Team plan", amountCents: 9000, interval: "month", quantity: 1 },
    },
  ]);

  // Before j's trial ended on Jun 8, no trial of June is decided.
  equal(trialsDecidedOf(history, "2026-06", "2026-06-05").decided, 0);
});

test("revenue at risk is the MRR of the past due subscriptions", () => {
  const failed = failedPaymentsOf(history, "2026-06-30");

  equal(failed.atRiskCents, 8000);
  equal(failed.subscriptions.map((each) => [each.subscriptionId, each.monthlyCents]), [["f", 8000]]);
});

test("overview has each headline number and the same number for the month before", () => {
  const o = overviewOf(history, "2026-06-30");

  equal([o.asOf, o.month, o.currency], ["2026-06-30", "2026-06", "USD"]);
  equal(o.mrr, { value: 64000, previous: 58000, change: 6000 });
  equal(o.arr, { value: 768000, previous: 696000, change: 72000 });
  equal(o.payingCustomers, { value: 6, previous: 5, change: 1 });
  equal(o.arpu, { value: 10667, previous: 11600, change: -933 });
  equal(o.customerChurnRate, { value: 0, previous: 0, change: 0 });
  equal(o.revenueChurnRate.previous, 10000 / 58000);
  equal(o.netRevenueRetention.value, 1);

  // No trial ended in May, so June's rate has nothing to compare with.
  equal(o.trialConversionRate, { value: 1, previous: null, change: null });
  equal(o.revenueAtRisk, { value: 8000, previous: null, change: null });
});

test("the movements by month end with the month of the as of day", () => {
  const months = mrrByMonthOf(history, 6, "2026-06-30");

  equal(months.map((each) => each.month), MONTHS);
  equal(months.map((each) => each.endCents), [21000, 25000, 55000, 58000, 58000, 64000]);
});

test("a month's detail holds the equation, the rates and the months beside it", () => {
  const march = monthDetailOf(history, "2026-03", "2026-06-30")!;

  equal([march.previousMonth, march.nextMonth], ["2026-02", "2026-04"]);
  equal([march.startDay, march.endDay, march.current], ["2026-02-28", "2026-03-31", false]);
  equal([march.movements.startCents, march.movements.endCents], [25000, 55000]);
  equal(march.movements.customers.map((each) => each.customerId), ["b", "e"]);
  equal(march.trials, { month: "2026-03", decided: 2, converted: 1, conversionRate: 0.5 });
  equal(march.customerChurnRate, 0);
  equal(march.netRevenueRetention, 45000 / 25000);

  // The first month has no month before it.
  equal(firstMonthOf(history), "2026-01");
  equal(monthDetailOf(history, "2026-01", "2026-06-30")!.previousMonth, null);

  // The month of the as of day stops there and has no month after it.
  const june = monthDetailOf(history, "2026-06", "2026-06-12")!;

  equal([june.endDay, june.current, june.nextMonth], ["2026-06-12", true, null]);
});

test("there is no detail for text that is not a month, a month to come, or one before the first subscription", () => {
  equal(monthDetailOf(history, "junk", "2026-06-30"), null);
  equal(monthDetailOf(history, "2026-13", "2026-06-30"), null);
  equal(monthDetailOf(history, "2026-07", "2026-06-30"), null);
  equal(monthDetailOf(history, "2025-12", "2026-06-30"), null);
  equal(monthDetailOf(historyOf({ subscriptions: [], changes: [] }), "2026-03", "2026-06-30"), null);
});

test("every month of the statement adds up, and a month starts where the month before it ended", () => {
  const statement = statementOf(history, "2026-06", "2026-06-30");

  // Twelve months are asked for and none is before the first subscription.
  equal(statement.map((each) => each.month), MONTHS);

  let previous: MrrTotals | null = null;

  for (const each of statement) {
    // Starting MRR plus net new MRR is ending MRR.
    equal(each.startCents + netNewMrrOf(each), each.endCents);

    // The starting customers plus the new and the reactivated, less the churned, are the ending customers.
    equal(
      each.startCustomers + each.newCustomers + each.reactivatedCustomers - each.churnedCustomers,
      each.endCustomers,
    );
    equal(statementSums(each), true);

    if (previous !== null) {
      equal(each.startCents, previous.endCents);
      equal(each.startCustomers, previous.endCustomers);
    }

    previous = each;
  }

  equal(statement.map(netNewMrrOf), [21000, 4000, 30000, 3000, 0, 6000]);
  equal(statement.map((each) => each.endCents), [21000, 25000, 55000, 58000, 58000, 64000]);
  equal(statement.map((each) => each.endCustomers), [3, 3, 4, 4, 5, 6]);
});

test("the statement ends with the month asked for, which stops at the as of day", () => {
  // The three months up to April, read in the middle of April: c canceled on Apr 15.
  const statement = statementOf(history, "2026-04", "2026-04-14", 3);

  equal(statement.map((each) => each.month), ["2026-02", "2026-03", "2026-04"]);
  equal(statement.map((each) => each.endCents), [25000, 55000, 63000]);
  equal(statement.every(statementSums), true);
});

test("a statement whose numbers do not add up is told apart", () => {
  const june = statementOf(history, "2026-06", "2026-06-30", 1)[0];

  equal(statementSums({ ...june, endCents: june.endCents + 1 }), false);
  equal(statementSums({ ...june, endCustomers: june.endCustomers + 1 }), false);
});
