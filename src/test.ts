import { Request, Response, test, equal } from "@elements/app";
import {
  PriceInterval,
  SubscriptionStatus,
  monthlyRecurringRevenue,
  recordPayment,
  upsertCustomer,
  upsertPrice,
  upsertProduct,
  upsertSubscription,
} from "@elements/billing";
import { configure } from "./configure";
import { SaasMetricsAction } from "./models";
import loadMonth from "./pages/month";
import { Month as MonthPage } from "./pages/month/template";
import loadOverview from "./pages/overview";
import { Overview as OverviewPage } from "./pages/overview/template";
import { arpuOf, mrrMovementsOf, mrrOf, trialsOf } from "./metrics";
import { loadHistory, overview, today } from "./services";

/* A page's load function is given a response. The pages do not use it. */
const RES = {} as Response;

/**
 * Writes one customer to billing with a $250 a month subscription that
 * paid on a day, through the functions billing exports.
 */
async function paying(name: string, day: string, status: SubscriptionStatus = SubscriptionStatus.Active): Promise<void> {
  const product = upsertProduct({ name: "Team plan", vendor: "testpay", vendorId: "prod_team" });

  const price = upsertPrice({
    productId: product.id,
    amountCents: 25000,
    interval: PriceInterval.Month,
    vendor: "testpay",
    vendorId: "price_team",
  });

  const customer = upsertCustomer({ name, email: `${name}@example.test`, vendor: "testpay", vendorId: `cus_${name}` });

  const subscription = await upsertSubscription({
    customerId: customer.id,
    priceId: price.id,
    status,
    vendor: "testpay",
    vendorId: `sub_${name}`,
  });

  await recordPayment({
    vendor: "testpay",
    vendorId: `pay_${name}`,
    customerId: customer.id,
    subscriptionId: subscription.id,
    occurredAt: new Date(`${day}T12:00:00Z`),
    grossCents: 25000,
  });
}

/* The tests are nested in one block so they run one after another: they
   share the hooks that configure() sets. */
test("saas-metrics", () => {
  test("the overview page's load refuses when the app passed no authorize hook", () => {
    configure();

    let message = "";

    try {
      loadOverview({} as Request, RES);
    } catch (error) {
      message = (error as Error).message;
    }

    equal(message.includes("pass an authorize function"), true);
  });

  test("the overview page's load passes SaasMetricsAction.Read and stops when the hook throws", () => {
    const asked: SaasMetricsAction[] = [];

    configure({}, {
      authorize: (action) => {
        asked.push(action);

        throw new Error("refused");
      },
    });

    let message = "";

    try {
      loadOverview({} as Request, RES);
    } catch (error) {
      message = (error as Error).message;
    }

    equal(message, "refused");
    equal(asked, [SaasMetricsAction.Read]);
  });

  test("MRR today and billing's monthlyRecurringRevenue() are the same number for paying subscriptions", async () => {
    const product = upsertProduct({ name: "Team plan" });
    const yearly = upsertPrice({ productId: product.id, amountCents: 10000, interval: PriceInterval.Year });
    const now = new Date();

    for (const quantity of [1, 2]) {
      const customer = upsertCustomer({ name: `yearly ${quantity}` });

      const subscription = await upsertSubscription({
        customerId: customer.id,
        priceId: yearly.id,
        status: SubscriptionStatus.Active,
        quantity,
        startedAt: now,
      });

      await recordPayment({
        vendor: "testpay",
        vendorId: `pay_yearly_${quantity}`,
        subscriptionId: subscription.id,
        occurredAt: now,
        grossCents: 10000 * quantity,
      });
    }

    equal(monthlyRecurringRevenue().monthlyCents, 2500);
    equal(mrrOf(loadHistory(), today()), 2500);
  });

  test("the functions read billing's records", async () => {
    // Two customers at $250 a month: one paid in 2025, one on 2026-03-10.
    await paying("first", "2025-11-03");
    await paying("second", "2026-03-10", SubscriptionStatus.PastDue);

    const history = loadHistory();

    equal(mrrOf(history, "2026-02-28"), 25000);
    equal(mrrOf(history, "2026-03-31"), 50000);
    equal(arpuOf(history, "2026-03-31"), 25000);

    const march = mrrMovementsOf(history, "2026-03", today());

    equal(march.startCents, 25000);
    equal(march.newCents, 25000);
    equal(march.endCents, 50000);

    const numbers = overview("2026-03-31");

    equal(numbers.mrr, { value: 50000, previous: 25000, change: 25000 });
    equal(numbers.revenueAtRisk.value, 25000);
    equal(numbers.currency, "USD");
  });

  test("the functions read the start, trial end, quantity and end billing stores", async () => {
    const product = upsertProduct({ name: "Team plan" });
    const price = upsertPrice({ productId: product.id, amountCents: 25000, interval: PriceInterval.Month });
    const customer = upsertCustomer({ name: "third", email: "third@example.test" });

    // A trial from Mar 1 to Mar 15 for two, paid on Mar 15, canceled on
    // Apr 2 at the end of its period, ended Apr 15.
    const subscription = await upsertSubscription({
      customerId: customer.id,
      priceId: price.id,
      status: SubscriptionStatus.Canceled,
      startedAt: new Date("2026-03-01T12:00:00Z"),
      trialEndsAt: new Date("2026-03-15T12:00:00Z"),
      quantity: 2,
      canceledAt: new Date("2026-04-02T12:00:00Z"),
      endedAt: new Date("2026-04-15T12:00:00Z"),
    });

    await recordPayment({
      vendor: "testpay",
      vendorId: "pay_third",
      customerId: customer.id,
      subscriptionId: subscription.id,
      occurredAt: new Date("2026-03-15T12:00:00Z"),
      grossCents: 40000,
    });

    // Two times $250, though the payment was $400.
    const history = loadHistory();

    equal(mrrOf(history, "2026-03-31"), 50000);
    equal(mrrOf(history, "2026-04-14"), 50000);
    equal(mrrOf(history, "2026-04-15"), 0);
    equal(mrrMovementsOf(history, "2026-04", today()).churnedCents, 50000);

    const march = trialsOf(history, "2026-03", today());

    equal(march.started, 1);
    equal(march.converted, 1);
    equal(march.conversionRate, 1);
  });

  test("the trial conversion card says in words that no trial has ended in the month", async () => {
    const product = upsertProduct({ name: "Team plan" });
    const price = upsertPrice({ productId: product.id, amountCents: 25000, interval: PriceInterval.Month });
    const customer = upsertCustomer({ name: "fourth", email: "fourth@example.test" });
    const now = new Date();

    await upsertSubscription({
      customerId: customer.id,
      priceId: price.id,
      status: SubscriptionStatus.Trialing,
      startedAt: now,
      trialEndsAt: new Date(now.getTime() + 14 * 86400000),
    });

    configure({}, { authorize: () => true });

    const data = loadOverview({} as Request, RES);

    equal(data.trials.started, 1);
    equal(data.trials.decided, 0);
    equal(data.trials.conversionRate, null);
    equal(data.overview.trialConversionRate.value, null);

    const page = new OverviewPage({ data }).toHtml();

    equal(page.includes("No rate yet"), true);
    equal(page.includes("No trial has ended this month"), true);
  });

  test("the overview page renders the numbers of its load", async () => {
    await paying("first", "2025-11-03");
    await paying("second", "2025-12-10", SubscriptionStatus.PastDue);

    configure({ path: "/numbers" }, { authorize: () => true });

    const data = loadOverview({} as Request, RES);

    equal(data.path, "/numbers");
    equal(data.overview.mrr.value, 50000);
    equal(data.months.length, 12);
    equal(data.failed.atRiskCents, 25000);

    const page = new OverviewPage({ data }).toHtml();

    equal(page.includes("<h1>Metrics</h1>"), true);
    equal(page.includes("$500"), true);
    equal(page.includes("$6,000"), true);
    equal(page.includes("Revenue at risk"), true);
    equal(page.includes("Past due"), true);
    equal(page.includes("MRR by month"), true);
  });

  test("the month page's load asks for SaasMetricsAction.Read before it reads the month", () => {
    const asked: SaasMetricsAction[] = [];

    configure({}, {
      authorize: (action) => {
        asked.push(action);

        throw new Error("refused");
      },
    });

    let message = "";

    try {
      loadMonth({ params: { month: "not a month" } } as unknown as Request, RES);
    } catch (error) {
      message = (error as Error).message;
    }

    equal(message, "refused");
    equal(asked, [SaasMetricsAction.Read]);
  });

  test("the month page's load is not found for a month that has no page", async () => {
    await paying("first", "2025-11-03");

    configure({}, { authorize: () => true });

    const nextYear = `${new Date().getUTCFullYear() + 1}-01`;

    // Not a month, a month to come, and a month before the first payment
    // of 2025-11-03.
    for (const month of ["2026-13", "august", nextYear, "2025-10"]) {
      let name = "";

      try {
        loadMonth({ params: { month } } as unknown as Request, RES);
      } catch (error) {
        name = (error as Error).name;
      }

      equal(name, "NotFoundError");
    }

    // The month of the first payment has a page, and nothing comes before it.
    const first = loadMonth({ params: { month: "2025-11" } } as unknown as Request, RES);

    equal(first.previousMonth, null);
    equal(first.nextMonth, "2025-12");
    equal(first.movements.newCents, 25000);
  });

  test("the month page says the month's name and links back to the metrics", async () => {
    // "first" pays from 2025. In March 2026 "second" pays $250 for the
    // first time on Mar 10, and "third" pays for two on Mar 15.
    await paying("first", "2025-11-03");
    await paying("second", "2026-03-10");

    const product = upsertProduct({ name: "Team plan", vendor: "testpay", vendorId: "prod_team" });

    const price = upsertPrice({
      productId: product.id,
      amountCents: 25000,
      interval: PriceInterval.Month,
      vendor: "testpay",
      vendorId: "price_team",
    });

    const customer = upsertCustomer({ name: "third", email: "third@example.test" });

    const subscription = await upsertSubscription({
      customerId: customer.id,
      priceId: price.id,
      status: SubscriptionStatus.Active,
      startedAt: new Date("2026-03-15T12:00:00Z"),
      quantity: 2,
    });

    await recordPayment({
      vendor: "testpay",
      vendorId: "pay_third",
      customerId: customer.id,
      subscriptionId: subscription.id,
      occurredAt: new Date("2026-03-15T12:00:00Z"),
      grossCents: 50000,
    });

    configure({ path: "/numbers", customerPath: "/people" }, { authorize: () => true });

    const data = loadMonth({ params: { month: "2026-03" } } as unknown as Request, RES);
    const m = data.movements;

    equal(data.month, "2026-03");
    equal(data.path, "/numbers");
    equal(data.customerPath, "/people");
    equal(data.previousMonth, "2026-02");
    equal(data.nextMonth, "2026-04");
    equal(m.endCents, m.startCents + m.newCents + m.expansionCents + m.reactivationCents - m.contractionCents - m.churnedCents);
    equal([m.startCents, m.newCents, m.endCents], [25000, 75000, 100000]);
    equal(m.customers.map((each) => each.customerName), ["third", "second"]);

    const third = m.customers.find((each) => each.customerName === "third")!;

    equal(third.kind, "new");
    equal(third.after, [{ productName: "Team plan", amountCents: 25000, interval: PriceInterval.Month, quantity: 2 }]);

    const page = new MonthPage({ data }).toHtml();

    equal(page.includes("<h1>March 2026</h1>"), true);
    equal(page.includes("What moved recurring revenue this month."), true);
    equal(page.includes("href='/numbers'"), true);
    equal(page.includes("\u2190 Metrics"), true);
    equal(page.includes("href='/numbers/months/2026-02'"), true);
    equal(page.includes("href='/numbers/months/2026-04'"), true);
    equal(page.includes("New customers"), true);
    equal(page.includes(`href='/people/${third.customerId}'`), true);
    equal(page.includes("Team plan, $250 a month \u00d7 2"), true);

    // With no customerPath the name is plain text.
    configure({ path: "/numbers" }, { authorize: () => true });

    const plain = new MonthPage({ data: loadMonth({ params: { month: "2026-03" } } as unknown as Request, RES) }).toHtml();

    equal(plain.includes("/people/"), false);
    equal(plain.includes("third"), true);
  });

  test("the overview page's load sends a request with ?month= on to that month's page", () => {
    configure({ path: "/numbers" }, { authorize: () => true });

    // A test has no browser to send anywhere, so redirect throws and its
    // message holds the address the page asked for.
    let message = "";

    try {
      loadOverview({ query: { month: "2026-08" } } as unknown as Request, RES);
    } catch (error) {
      message = (error as Error).message;
    }

    equal(message.includes("/numbers/months/2026-08"), true);
  });
});
