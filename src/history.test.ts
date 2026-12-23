import { test, equal } from "@elements/app";
import {
  PaymentState,
  PriceInterval,
  SubscriptionStatus,
  listSubscriptions,
  monthlyRecurringRevenue,
  recordPayment,
  recurringCents,
  upsertCustomer,
  upsertPrice,
  upsertProduct,
  upsertSubscription,
} from "@elements/billing";
import { historyOf, mrrMovementsOf, mrrOf } from "./metrics";
import { MetricPayment, MetricSubscription } from "./models";
import { loadHistory, today } from "./services";

/*
 * Two rules are tested here.
 *
 * MRR on the day billing was read is the sum of billing's recurringCents
 * over the subscriptions, whatever the payments say.
 *
 * A past day is told from what was paid then. The price and quantity a
 * subscription has now count from the first payment of the latest run of
 * payments that paid the same amount, and a payment before that run counts
 * as the amount it paid.
 */

function at(day: string): Date {
  return new Date(`${day}T12:00:00Z`);
}

function subscription(id: string, fields: Partial<MetricSubscription> = {}): MetricSubscription {
  return {
    id,
    customerId: id.toUpperCase(),
    status: SubscriptionStatus.Active,
    amountCents: 10000,
    interval: PriceInterval.Month,
    currentPeriodEndsAt: null,
    canceledAt: null,
    currency: "USD",
    productName: "Team",
    quantity: 1,
    ...fields,
  };
}

function payment(subscriptionId: string, day: string, grossCents: number): MetricPayment {
  return {
    id: `pay-${subscriptionId}-${day}`,
    subscriptionId,
    occurredAt: at(day),
    grossCents,
    taxCents: 0,
    state: PaymentState.Succeeded,
  };
}

test("a change of price does not change the months before it", () => {
  // P paid $100 in January and February. In March the plan's price became
  // $250, which is the price billing stores now, and P paid $250.
  const history = historyOf({
    subscriptions: [subscription("p", { amountCents: 25000 })],
    payments: [
      payment("p", "2026-01-05", 10000),
      payment("p", "2026-02-05", 10000),
      payment("p", "2026-03-05", 25000),
      payment("p", "2026-04-05", 25000),
    ],
  });

  equal(mrrOf(history, "2026-01-31"), 10000);
  equal(mrrOf(history, "2026-02-28"), 10000);
  equal(mrrOf(history, "2026-03-31"), 25000);
  equal(mrrOf(history, "2026-04-30"), 25000);

  const march = mrrMovementsOf(history, "2026-03");

  equal(march.startCents, 10000);
  equal(march.expansionCents, 15000);
  equal(march.customers.map((each) => [each.customerId, each.kind, each.changeCents]), [["P", "expansion", 15000]]);

  // Before the change P held what it paid, and after it the plan billing stores.
  equal(march.customers[0].before, [{ productName: "", amountCents: 10000, interval: PriceInterval.Month, quantity: 1 }]);
  equal(march.customers[0].after, [{ productName: "Team", amountCents: 25000, interval: PriceInterval.Month, quantity: 1 }]);
});

test("an earlier payment counts as the amount it paid, with no quantity worked out from the price now", () => {
  // S paid $150 in January and February, then $100 from March. The price
  // now is $100. $150 is 1.5 times the price, which is not two seats.
  const history = historyOf({
    subscriptions: [subscription("s")],
    payments: [
      payment("s", "2026-01-05", 15000),
      payment("s", "2026-02-05", 15000),
      payment("s", "2026-03-05", 10000),
    ],
  });

  equal(mrrOf(history, "2026-02-28"), 15000);
  equal(mrrOf(history, "2026-03-31"), 10000);
  equal(mrrMovementsOf(history, "2026-03").contractionCents, 5000);

  // Y paid $1,200 for a year, then the yearly price became $1,800.
  const yearly = historyOf({
    subscriptions: [subscription("y", { amountCents: 180000, interval: PriceInterval.Year })],
    payments: [payment("y", "2025-02-01", 120000), payment("y", "2026-02-01", 180000)],
  });

  equal(mrrOf(yearly, "2025-12-31"), 10000);
  equal(mrrOf(yearly, "2026-02-28"), 15000);
});

test("MRR on the day billing was read is the sum of billing's recurringCents", () => {
  const readAt = at("2026-06-20");

  const subscriptions = [
    // Active and paid: both rules count it.
    subscription("a"),

    // Active with no payment recorded: billing counts it.
    subscription("b", { quantity: 3, startedAt: at("2026-06-18") }),

    // Unpaid, with a payment and a period that has not ended: billing does not count it.
    subscription("c", { status: SubscriptionStatus.Unpaid, currentPeriodEndsAt: at("2026-07-05") }),

    // Trialing with a payment: billing does not count it.
    subscription("d", { status: SubscriptionStatus.Trialing }),

    // Past due and yearly: billing counts a twelfth.
    subscription("e", { status: SubscriptionStatus.PastDue, amountCents: 100000, interval: PriceInterval.Year }),

    // Active, and it ended yesterday: billing does not count it.
    subscription("f", { endedAt: at("2026-06-19") }),
  ];

  const history = historyOf({
    subscriptions,
    payments: [
      payment("a", "2026-06-05", 10000),
      payment("c", "2026-05-05", 10000),
      payment("d", "2026-06-10", 10000),
      payment("e", "2026-01-05", 100000),
      payment("f", "2026-05-19", 10000),
    ],
    readAt,
  });

  let billing = 0;

  for (const each of subscriptions) {
    billing += recurringCents({ ...each, quantity: each.quantity ?? 1 }, readAt);
  }

  // a 10000 + b 30000 + e 8333.
  equal(billing, 48333);
  equal(mrrOf(history, "2026-06-20"), billing);
});

test("a day before billing was read is told from the payments, and the day it was read from billing's row", () => {
  // U paid on May 5 and is unpaid now. Its vendor's period runs to Jul 5,
  // and the period its last payment paid for ended on Jun 5.
  const history = historyOf({
    subscriptions: [subscription("u", { status: SubscriptionStatus.Unpaid, currentPeriodEndsAt: at("2026-07-05") })],
    payments: [payment("u", "2026-05-05", 10000)],
    readAt: at("2026-06-20"),
  });

  equal(mrrOf(history, "2026-06-04"), 10000);
  equal(mrrOf(history, "2026-06-05"), 0);
  equal(mrrOf(history, "2026-06-20"), 0);

  // It churned in June once, on the day its paid period ended.
  equal(mrrMovementsOf(history, "2026-06", "2026-06-20").churnedCents, 10000);

  // N is active for two with no payment recorded. It counts from the day
  // its trial ended, at the price and quantity billing stores.
  const unbilled = historyOf({
    subscriptions: [
      subscription("n", { quantity: 2, startedAt: at("2026-05-01"), trialEndsAt: at("2026-05-15") }),
    ],
    payments: [],
    readAt: at("2026-06-20"),
  });

  equal(mrrOf(unbilled, "2026-05-14"), 0);
  equal(mrrOf(unbilled, "2026-05-31"), 20000);
  equal(mrrOf(unbilled, "2026-06-20"), 20000);
  equal(mrrMovementsOf(unbilled, "2026-06", "2026-06-20").customers, []);
});

test("a period paid for on the 31st ends on the last day of a shorter month", () => {
  // J paid on Jan 31 and stopped. Billing has no day it ended, so it stops
  // counting when the month it paid for is over: Feb 28, not Mar 3.
  const history = historyOf({
    subscriptions: [subscription("j", { status: SubscriptionStatus.Unpaid })],
    payments: [payment("j", "2026-01-31", 10000)],
  });

  equal(mrrOf(history, "2026-02-27"), 10000);
  equal(mrrOf(history, "2026-02-28"), 0);
  equal(mrrMovementsOf(history, "2026-02").churnedCents, 10000);
  equal(mrrMovementsOf(history, "2026-03").churnedCents, 0);
});

test("a subscription priced in another currency adds nothing to MRR", () => {
  const readAt = at("2026-06-20");

  const history = historyOf({
    subscriptions: [subscription("usd"), subscription("eur", { currency: "EUR", amountCents: 9000 })],
    payments: [payment("usd", "2026-05-05", 10000), payment("eur", "2026-05-05", 9000)],
    currency: "USD",
    readAt,
  });

  equal(history.currency, "USD");
  equal(mrrOf(history, "2026-05-31"), 10000);
  equal(mrrOf(history, "2026-06-20"), 10000);
});

test("MRR today, read from billing's tables, is billing's monthlyRecurringRevenue to the cent", async () => {
  const product = upsertProduct({ name: "Team plan" });
  const monthly = upsertPrice({ productId: product.id, amountCents: 25000, interval: PriceInterval.Month });
  const now = new Date();

  // One subscription for each state: active with a payment, active for two
  // with no payment, unpaid with a payment and a period that has not ended, and
  // trialing.
  const states: [string, SubscriptionStatus, boolean][] = [
    ["paid", SubscriptionStatus.Active, true],
    ["unbilled", SubscriptionStatus.Active, false],
    ["unpaid", SubscriptionStatus.Unpaid, true],
    ["trial", SubscriptionStatus.Trialing, false],
  ];

  for (const [name, status, pays] of states) {
    const customer = upsertCustomer({ name });

    const subscription = await upsertSubscription({
      customerId: customer.id,
      priceId: monthly.id,
      status,
      quantity: name === "unbilled" ? 2 : 1,
      startedAt: new Date(now.getTime() - 40 * 86400000),
      currentPeriodEndsAt: new Date(now.getTime() + 10 * 86400000),
    });

    if (pays) {
      await recordPayment({
        vendor: "testpay",
        vendorId: `pay_${name}`,
        customerId: customer.id,
        subscriptionId: subscription.id,
        occurredAt: new Date(now.getTime() - 20 * 86400000),
        grossCents: 25000,
      });
    }
  }

  let summed = 0;

  for (const each of listSubscriptions()) {
    summed += recurringCents(each);
  }

  // The two active subscriptions: one for one and one for two.
  equal(summed, 75000);
  equal(monthlyRecurringRevenue().monthlyCents, summed);
  equal(mrrOf(loadHistory(), today()), summed);
});
