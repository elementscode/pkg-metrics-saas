import { Request, test, equal } from "@elements/app";
import { recordPayment, upsertCustomer, upsertPrice, upsertProduct, upsertSubscription } from "@elements/billing";
import { configure } from "./configure";
import { SaasMetricsAction } from "./models";
import { metricsPage } from "./pages";
import MetricsPage from "./pages/metrics/template";
import { arpu, mrr, mrrCard, mrrMovements, overview, trials } from "./services";

/**
 * Writes one customer to billing with a $250 a month subscription that
 * paid on a day, through the functions billing exports.
 */
async function paying(name: string, day: string, status: string = "active"): Promise<void> {
  const product = upsertProduct({ name: "Team plan", kind: "recurring", vendor: "testpay", vendorId: "prod_team" });

  const price = upsertPrice({
    productId: product.id,
    amountCents: 25000,
    interval: "month",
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
  test("metricsPage refuses when the app passed no authorize hook", () => {
    configure();

    let message = "";

    try {
      metricsPage({} as Request);
    } catch (error) {
      message = (error as Error).message;
    }

    equal(message.includes("pass an authorize function"), true);
  });

  test("metricsPage passes SaasMetricsAction.Read and stops when the hook throws", () => {
    const asked: SaasMetricsAction[] = [];

    configure({}, {
      authorize: (action) => {
        asked.push(action);

        throw new Error("refused");
      },
    });

    let message = "";

    try {
      metricsPage({} as Request);
    } catch (error) {
      message = (error as Error).message;
    }

    equal(message, "refused");
    equal(asked, [SaasMetricsAction.Read]);
  });

  test("the functions read billing's records", async () => {
    // Two customers at $250 a month: one paid in 2025, one on 2026-03-10.
    await paying("first", "2025-11-03");
    await paying("second", "2026-03-10", "past_due");

    equal(mrr("2026-02-28"), 25000);
    equal(mrr("2026-03-31"), 50000);
    equal(arpu("2026-03-31"), 25000);

    const march = mrrMovements("2026-03");

    equal(march.startCents, 25000);
    equal(march.newCents, 25000);
    equal(march.endCents, 50000);

    const numbers = overview("2026-03-31");

    equal(numbers.mrr, { value: 50000, previous: 25000, change: 25000 });
    equal(numbers.revenueAtRisk.value, 25000);
    equal(mrrCard("2026-03-31"), { currency: "usd", mrr: { value: 50000, previous: 25000, change: 25000 } });
  });

  test("the functions read the start, trial end, quantity and end billing stores", async () => {
    const product = upsertProduct({ name: "Team plan", kind: "recurring" });
    const price = upsertPrice({ productId: product.id, amountCents: 25000, interval: "month" });
    const customer = upsertCustomer({ name: "third", email: "third@example.test" });

    // A trial from Mar 1 to Mar 15 for two, paid on Mar 15, canceled on
    // Apr 2 at the end of its period, ended Apr 15.
    const subscription = await upsertSubscription({
      customerId: customer.id,
      priceId: price.id,
      status: "canceled",
      startedAt: new Date("2026-03-01T12:00:00Z"),
      trialEnd: new Date("2026-03-15T12:00:00Z"),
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
    equal(mrr("2026-03-31"), 50000);
    equal(mrr("2026-04-14"), 50000);
    equal(mrr("2026-04-15"), 0);
    equal(mrrMovements("2026-04").churnedCents, 50000);

    const march = trials("2026-03");

    equal(march.started, 1);
    equal(march.converted, 1);
    equal(march.conversionRate, 1);
  });

  test("the trial conversion card says in words that a month's only trial is still running", async () => {
    const product = upsertProduct({ name: "Team plan", kind: "recurring" });
    const price = upsertPrice({ productId: product.id, amountCents: 25000, interval: "month" });
    const customer = upsertCustomer({ name: "fourth", email: "fourth@example.test" });
    const now = new Date();

    await upsertSubscription({
      customerId: customer.id,
      priceId: price.id,
      status: "trialing",
      startedAt: now,
      trialEnd: new Date(now.getTime() + 14 * 86400000),
    });

    configure({}, { authorize: () => {} });

    const data = metricsPage({} as Request);

    equal(data.trials.started, 1);
    equal(data.trials.decided, 0);
    equal(data.trials.conversionRate, null);
    equal(data.overview.trialConversionRate.value, null);

    const page = new MetricsPage({ data }).toHtml();

    equal(page.includes("No rate yet"), true);
    equal(page.includes("The 1 trial started this month is still running"), true);
  });

  test("the metrics page renders the numbers of metricsPage", async () => {
    await paying("first", "2025-11-03");
    await paying("second", "2025-12-10", "past_due");

    configure({ path: "/numbers" }, { authorize: () => {} });

    const data = metricsPage({} as Request);

    equal(data.path, "/numbers");
    equal(data.overview.mrr.value, 50000);
    equal(data.months.length, 12);
    equal(data.failed.atRiskCents, 25000);

    const page = new MetricsPage({ data }).toHtml();

    equal(page.includes("<h1>Metrics</h1>"), true);
    equal(page.includes("$500"), true);
    equal(page.includes("$6,000"), true);
    equal(page.includes("Revenue at risk"), true);
    equal(page.includes("Past due"), true);
    equal(page.includes("MRR by month"), true);
  });
});
