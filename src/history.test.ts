import { test, equal } from "@elements/app";
import { configure } from "./configure";
import { at, canceled, change, subscription, trialing } from "./fixtures";
import { PAGE_SIZE, historyOf, movementPageOf, mrrMovementsOf, mrrOf, pageOf, totalsOf, trialsOf } from "./metrics";
import { MetricChange, MetricStatus, MetricSubscription } from "./models";
import { loadHistory, mrrByMonth, overview } from "./services";

/**
 * A past month is told from the rows of a subscription's history, and the
 * day the subscriptions were read from the subscription's own row. The
 * recurring revenue of each row is the number the row came with.
 */

const SPRING = ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"];

/** The message of what the call throws, or "" when it throws nothing. */
async function thrown(call: () => unknown): Promise<string> {
  try {
    await call();
  } catch (error) {
    return (error as Error).message;
  }

  return "";
}

test("a change of plan does not change the months before it, and is expansion in its own month", () => {
  // $50 a month from Jan 5, and a plan of $80 a month from Apr 10.
  const moved = subscription("a", { productName: "Business plan", amountCents: 8000, recurringCents: 8000 });

  const changes = [
    change("a", "2026-01-05", 5000, { amountCents: 5000 }),
    change("a", "2026-04-10", 8000, { amountCents: 8000 }),
  ];

  const history = historyOf({ subscriptions: [moved], changes, readAt: at("2026-06-15") });

  equal(SPRING.map((day) => mrrOf(history, day)), [5000, 5000, 5000, 8000, 8000]);

  const april = mrrMovementsOf(history, "2026-04");

  equal([april.startCents, april.expansionCents, april.endCents], [5000, 3000, 8000]);
  equal(april.customers[0].kind, "expansion");

  for (const month of ["2026-02", "2026-03", "2026-05"]) {
    equal(mrrMovementsOf(history, month).expansionCents, 0);
  }

  // The earlier price is written as it was, with no product name, because
  // the name is the one the subscription has now.
  equal(april.customers[0].before, [{ productName: "", amountCents: 5000, interval: "month", quantity: 1 }]);
  equal(april.customers[0].after, [
    { productName: "Business plan", amountCents: 8000, interval: "month", quantity: 1 },
  ]);

  // A second change of plan in June rewrites nothing before June.
  const again = subscription("a", { productName: "Scale plan", amountCents: 20000, recurringCents: 20000 });
  const later = [...changes, change("a", "2026-06-10", 20000, { amountCents: 20000 })];
  const after = historyOf({ subscriptions: [again], changes: later, readAt: at("2026-06-15") });

  equal(SPRING.map((day) => mrrOf(after, day)), [5000, 5000, 5000, 8000, 8000]);
  equal(mrrMovementsOf(after, "2026-04").expansionCents, 3000);
  equal(mrrMovementsOf(after, "2026-06", "2026-06-15").expansionCents, 12000);
  equal(mrrOf(after, "2026-06-15"), 20000);
});

test("the day the subscriptions were read is told from their rows, and a day before from the history", () => {
  // The subscription's row says $70 and the last row of its history $50.
  const history = historyOf({
    subscriptions: [subscription("a", { recurringCents: 7000 })],
    changes: [change("a", "2026-01-05", 5000)],
    readAt: at("2026-06-15"),
  });

  equal(mrrOf(history, "2026-06-14"), 5000);
  equal(mrrOf(history, "2026-06-15"), 7000);
  equal(mrrOf(history, "2026-06-16"), 7000);
});

test("recurring revenue is the number a row came with, and is never worked out from its price", () => {
  // Three seats at $100 would be $300. The rows say $123.45 and $67.89.
  const history = historyOf({
    subscriptions: [subscription("a", { quantity: 3, recurringCents: 6789 })],
    changes: [change("a", "2026-01-05", 12345, { quantity: 3 })],
    readAt: at("2026-06-15"),
  });

  equal(mrrOf(history, "2026-03-31"), 12345);
  equal(mrrOf(history, "2026-06-15"), 6789);
});

test("a subscription with no history adds nothing before the day it was read", () => {
  const history = historyOf({ subscriptions: [subscription("a")], changes: [], readAt: at("2026-06-15") });

  equal(mrrOf(history, "2026-06-14"), 0);
  equal(mrrOf(history, "2026-06-15"), 10000);

  // It is new in the month it was read, not a reactivation.
  equal(mrrMovementsOf(history, "2026-06", "2026-06-15").customers[0].kind, "new");
});

test("the last row of a day is the one in force at the end of it, in whatever order the rows arrive", () => {
  const changes: MetricChange[] = [
    change("a", "2026-03-10", 30000, { occurredAt: new Date("2026-03-10T18:00:00Z"), quantity: 3 }),
    change("a", "2026-01-05", 10000),
    change("a", "2026-03-10", 20000, { occurredAt: new Date("2026-03-10T09:00:00Z"), quantity: 2 }),
  ];

  const history = historyOf({ subscriptions: [subscription("a")], changes });

  equal(mrrOf(history, "2026-03-09"), 10000);
  equal(mrrOf(history, "2026-03-10"), 30000);
});

test("a subscription or a row priced in another currency adds nothing to MRR", () => {
  const euro = subscription("e", {
    currency: "EUR",
    status: MetricStatus.Trialing,
    trialEndsAt: at("2026-07-01"),
    startedAt: at("2026-06-01"),
  });

  const history = historyOf({
    subscriptions: [subscription("a"), euro],
    changes: [
      change("a", "2026-01-05", 10000),
      change("a", "2026-02-05", 99000, { currency: "EUR" }),
      change("a", "2026-03-05", 10000),
      trialing("e", "2026-06-01", { currency: "EUR" }),
    ],
    currency: "USD",
    readAt: at("2026-06-15"),
  });

  equal(mrrOf(history, "2026-01-31"), 10000);
  equal(mrrOf(history, "2026-02-28"), 0);
  equal(mrrOf(history, "2026-06-15"), 10000);

  // It is still a trial that is running.
  equal(trialsOf(history, "2026-06", "2026-06-15").active.map((each) => each.subscriptionId), ["e"]);
});

test("a row for a subscription the records do not hold is left out", () => {
  const history = historyOf({ subscriptions: [subscription("a")], changes: [change("gone", "2026-01-05", 50000)] });

  equal(mrrOf(history, "2026-03-31"), 0);
});

test("a table shows one page of its rows, and a page past the last is the last", () => {
  const rows = Array.from({ length: 60 }, (unused, index) => index);

  equal(PAGE_SIZE, 25);
  equal(pageOf(rows, 1), { rows: rows.slice(0, 25), total: 60, page: 1, pageSize: 25 });
  equal(pageOf(rows, 3).rows, rows.slice(50));
  equal(pageOf(rows, 9).page, 3);
  equal(pageOf(rows, 0).page, 1);
  equal(pageOf(rows, Number.NaN).page, 1);
  equal(pageOf([], 4), { rows: [], total: 0, page: 1, pageSize: 25 });
});

test("a month's customers are read one page at a time, all of them or those of one movement", () => {
  const subscriptions: MetricSubscription[] = [];
  const changes: MetricChange[] = [];

  // Sixty customers who each started in March, and five who left in it.
  for (let index = 0; index < 60; index++) {
    const id = `n${String(index).padStart(2, "0")}`;

    subscriptions.push(subscription(id, { startedAt: at("2026-03-02") }));
    changes.push(change(id, "2026-03-02", 10000));
  }

  for (let index = 0; index < 5; index++) {
    const id = `x${index}`;

    subscriptions.push(subscription(id, { status: "canceled", recurringCents: 0, endedAt: at("2026-03-20") }));
    changes.push(change(id, "2026-01-05", 20000), canceled(id, "2026-03-20"));
  }

  const march = mrrMovementsOf(historyOf({ subscriptions, changes }), "2026-03");
  const first = movementPageOf(march, 1);

  equal([first.total, first.page, first.rows.length], [65, 1, 25]);

  // The largest changes come first: the five who left at $200 each.
  equal(first.rows.slice(0, 6).map((each) => each.customerId), ["x0", "x1", "x2", "x3", "x4", "n00"]);

  const last = movementPageOf(march, 3);

  equal([last.page, last.rows.length], [3, 15]);
  equal(last.rows[last.rows.length - 1].customerId, "n59");

  const left = movementPageOf(march, 1, "churned");

  equal([left.total, left.rows.length], [5, 5]);
  equal(movementPageOf(march, 2, "new").rows[0].customerId, "n25");
  equal(movementPageOf(march, 1, "expansion").total, 0);

  // The totals of a month are its numbers without the customers.
  const totals = totalsOf(march);

  equal("customers" in totals, false);
  equal([totals.newCustomers, totals.churnedCustomers, totals.endCents], [60, 5, 600000]);
});

/* These tests are nested in one block so they run one after another: they
   share the hooks that configure() sets. */
test("the hooks", () => {
  test("the history is read through hooks that answer after a wait", () => {
    const calls: string[] = [];
    const now = new Date();

    configure({ currency: "EUR" }, {
      subscriptions: async () => {
        await Promise.resolve();
        calls.push("subscriptions");

        return [subscription("a", { currency: "EUR", startedAt: now, recurringCents: 4200 })];
      },
      subscriptionChanges: async () => {
        await Promise.resolve();
        calls.push("subscriptionChanges");

        return [change("a", "2026-01-05", 4200, { occurredAt: now, currency: "EUR" })];
      },
    });

    const numbers = overview();

    // Each hook is called once for the read, and the currency is the option.
    equal(calls.sort(), ["subscriptionChanges", "subscriptions"]);
    equal([numbers.mrr.value, numbers.currency], [4200, "EUR"]);

    const months = mrrByMonth(3);

    equal(months.length, 3);
    equal(months[2].endCents, 4200);
  });

  test("a missing hook says which function to pass", async () => {
    configure({}, { subscriptionChanges: () => [] });

    equal(
      await thrown(() => loadHistory()),
      "@elements/metrics-saas: pass a subscriptions function to metricsSaas.configure().",
    );

    configure({}, { subscriptions: () => [] });

    equal(
      await thrown(() => loadHistory()),
      "@elements/metrics-saas: pass a subscriptionChanges function to metricsSaas.configure().",
    );
  });
});
