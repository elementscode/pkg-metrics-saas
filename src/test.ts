import { Request, Response, test, equal } from "@elements/app";
import { configure } from "./configure";
import { at, change, subscription, trialing } from "./fixtures";
import { MetricChange, MetricStatus, MetricSubscription, MetricsSaasAction } from "./models";
import loadMonth from "./pages/month";
import { Month as MonthPage } from "./pages/month/template";
import loadOverview from "./pages/overview";
import { Overview as OverviewPage } from "./pages/overview/template";

/* A page's load function is given a response. The pages do not use it. */
const RES = {} as Response;

function request(query: Record<string, string> = {}, params: Record<string, string> = {}): Request {
  return { query, params } as unknown as Request;
}

/* The rows the app's hooks return in a test. */
interface Rows {
  subscriptions: MetricSubscription[];
  changes: MetricChange[];
}

/* Sets the package up as an app would, with hooks that return the rows. */
function serve(rows: Rows, options: { path?: string; customerPath?: string } = {}): void {
  configure(options, {
    authorize: () => true,
    subscriptions: () => rows.subscriptions,
    subscriptionChanges: () => rows.changes,
  });
}

/* One customer with a $250 a month subscription that has paid from a day. */
function paying(rows: Rows, name: string, day: string, fields: Partial<MetricSubscription> = {}): void {
  const quantity = fields.quantity ?? 1;

  rows.subscriptions.push(
    subscription(name, {
      customerName: name,
      amountCents: 25000,
      startedAt: at(day),
      recurringCents: 25000 * quantity,
      ...fields,
    }),
  );

  rows.changes.push(change(name, day, 25000 * quantity, { amountCents: 25000, quantity }));
}

/* What the call throws, or null when it throws nothing. */
async function thrown(call: () => unknown): Promise<Error | null> {
  try {
    await call();
  } catch (error) {
    return error as Error;
  }

  return null;
}

/* The tests are nested in one block so they run one after another: they
   share the hooks that configure() sets. */
test("metrics-saas", () => {
  test("the overview page's load passes MetricsSaasAction.Read and stops when the hook throws", async () => {
    const asked: MetricsSaasAction[] = [];

    configure({}, {
      authorize: (action) => {
        asked.push(action);

        throw new Error("refused");
      },
    });

    equal((await thrown(() => loadOverview(request(), RES)))?.message, "refused");
    equal(asked, [MetricsSaasAction.Read]);
  });

  test("the month page's load asks for MetricsSaasAction.Read before it reads the month", async () => {
    const asked: MetricsSaasAction[] = [];

    configure({}, {
      authorize: (action) => {
        asked.push(action);

        throw new Error("refused");
      },
    });

    equal((await thrown(() => loadMonth(request({}, { month: "not a month" }), RES)))?.message, "refused");
    equal(asked, [MetricsSaasAction.Read]);
  });

  test("the overview page renders the numbers of its load", () => {
    const rows: Rows = { subscriptions: [], changes: [] };

    paying(rows, "first", "2025-11-03");
    paying(rows, "second", "2025-12-10", { status: MetricStatus.PastDue });
    serve(rows, { path: "/numbers" });

    const data = loadOverview(request(), RES);

    equal([data.title, data.path], ["Metrics", "/numbers"]);
    equal(data.overview.mrr.value, 50000);
    equal(data.overview.revenueAtRisk.value, 25000);
    equal(data.months.length, 12);
    equal(data.firstMonth, "2025-11");
    equal([data.pastDue.total, data.pastDue.rows[0].customerName], [1, "second"]);

    // The months are numbers for the charts, without each month's customers.
    equal("customers" in data.months[0], false);
    equal("customers" in data.movements, false);

    const page = new OverviewPage({ data }).toHtml();

    equal(page.includes("Metrics</h1>"), true);
    equal(page.includes("$500"), true);
    equal(page.includes("$6,000"), true);
    equal(page.includes("Revenue at risk"), true);
    equal(page.includes("1 past due"), true);
    equal(page.includes("MRR by month"), true);
    equal(page.includes("No movements this month."), true);
    equal(page.includes("Trials running"), false);
  });

  test("the trial conversion card says in words that no trial has ended in the month", () => {
    const now = new Date();

    const trial = subscription("fourth", {
      status: MetricStatus.Trialing,
      startedAt: now,
      trialEndsAt: new Date(now.getTime() + 14 * 86400000),
      recurringCents: 0,
    });

    serve({ subscriptions: [trial], changes: [trialing("fourth", "2026-01-01", { occurredAt: now })] });

    const data = loadOverview(request(), RES);

    equal([data.trials.decided, data.trials.conversionRate], [0, null]);
    equal(data.overview.trialConversionRate.value, null);
    equal([data.running.total, data.running.rows[0].subscriptionId], [1, "fourth"]);

    const page = new OverviewPage({ data }).toHtml();

    equal(page.includes("No rate yet"), true);
    equal(page.includes("No trial has ended this month"), true);
    equal(page.includes("Trials running"), true);
    equal(page.includes("Team plan, $100 a month"), true);
  });

  test("each table of the overview shows one page, and the address names the page of each", () => {
    const rows: Rows = { subscriptions: [], changes: [] };
    const now = new Date();

    // Thirty customers who started paying today, each past due.
    for (let index = 0; index < 30; index++) {
      const name = `c${String(index).padStart(2, "0")}`;

      rows.subscriptions.push(subscription(name, { status: MetricStatus.PastDue, startedAt: now }));
      rows.changes.push(change(name, "2026-01-01", 10000, { occurredAt: now, status: MetricStatus.PastDue }));
    }

    serve(rows, { path: "/numbers" });

    const first = loadOverview(request(), RES);

    equal([first.moved.total, first.moved.page, first.moved.rows.length], [30, 1, 25]);
    equal([first.pastDue.total, first.pastDue.rows.length], [30, 25]);
    equal(first.moved.rows[0].customerId, "c00");

    const second = loadOverview(request({ page: "2", pastDue: "2" }), RES);

    equal([second.moved.page, second.moved.rows.length], [2, 5]);
    equal(second.moved.rows[0].customerId, "c25");
    equal([second.pastDue.page, second.pastDue.rows.length], [2, 5]);

    // A page past the last one is the last one.
    equal(loadOverview(request({ page: "40" }), RES).moved.page, 2);

    const page = new OverviewPage({ data: second }).toHtml();

    // A link of one table keeps the page of the other.
    equal(page.includes("/numbers?pastDue=2"), true);
    equal(page.includes("/numbers?page=2"), true);
    equal(page.includes("Showing 26 to 30 of 30"), true);
  });

  test("the overview page's load sends a request with ?month= on to that month's page", async () => {
    serve({ subscriptions: [], changes: [] }, { path: "/numbers" });

    // A test has no browser to send anywhere, so redirect throws and its
    // message holds the address the page asked for.
    const sent = await thrown(() => loadOverview(request({ month: "2026-08" }), RES));

    equal(sent?.message.includes("/numbers/months/2026-08"), true);
  });

  test("the month page's load is not found for a month that has no page", async () => {
    const rows: Rows = { subscriptions: [], changes: [] };

    paying(rows, "first", "2025-11-03");
    serve(rows);

    const nextYear = `${new Date().getUTCFullYear() + 1}-01`;

    // Not a month, a month to come, and a month before the first
    // subscription of 2025-11-03.
    for (const month of ["2026-13", "august", nextYear, "2025-10"]) {
      equal((await thrown(() => loadMonth(request({}, { month }), RES)))?.name, "NotFoundError");
    }
  });

  test("the first month has a page, and nothing comes before it", () => {
    const rows: Rows = { subscriptions: [], changes: [] };

    paying(rows, "first", "2025-11-03");
    serve(rows);

    const first = loadMonth(request({}, { month: "2025-11" }), RES);

    equal([first.previousMonth, first.nextMonth], [null, "2025-12"]);
    equal(first.movements.newCents, 25000);
  });

  test("the month page says the month's name, links back to the metrics and lists who moved", () => {
    const rows: Rows = { subscriptions: [], changes: [] };

    // "first" pays from 2025. In March 2026 "second" pays $250 for the
    // first time on Mar 10, and "third" pays for two on Mar 15.
    paying(rows, "first", "2025-11-03");
    paying(rows, "second", "2026-03-10");
    paying(rows, "third", "2026-03-15", { quantity: 2 });
    serve(rows, { path: "/numbers", customerPath: "/people" });

    const data = loadMonth(request({}, { month: "2026-03" }), RES);
    const m = data.movements;

    equal([data.title, data.month, data.path, data.customerPath], ["March 2026", "2026-03", "/numbers", "/people"]);
    equal([data.previousMonth, data.nextMonth], ["2026-02", "2026-04"]);
    equal([m.startCents, m.newCents, m.endCents, m.newCustomers], [25000, 75000, 100000, 2]);
    equal("customers" in m, false);
    equal([data.kind, data.moved.total, data.moved.page], ["", 2, 1]);
    equal(data.moved.rows.map((each) => each.customerName), ["third", "second"]);
    equal(data.moved.rows[0].after, [
      { productName: "Team plan", amountCents: 25000, interval: "month", quantity: 2 },
    ]);

    const page = new MonthPage({ data }).toHtml();

    equal(page.includes("March 2026</h1>"), true);
    equal(page.includes("What moved recurring revenue this month."), true);
    equal(page.includes("href='/numbers'"), true);
    equal(page.includes("href='/numbers/months/2026-02'"), true);
    equal(page.includes("href='/numbers/months/2026-04'"), true);
    equal(page.includes("href='/people/third'"), true);
    equal(page.includes("Team plan, $250 a month \u00d7 2"), true);
    equal(page.includes("2 customers"), true);

    // With no customerPath the name is plain text.
    serve(rows, { path: "/numbers" });

    const plain = new MonthPage({ data: loadMonth(request({}, { month: "2026-03" }), RES) }).toHtml();

    equal(plain.includes("/people/"), false);
    equal(plain.includes("third"), true);
  });

  test("the month page's table is filtered by the movement the address names", () => {
    const rows: Rows = { subscriptions: [], changes: [] };

    paying(rows, "first", "2025-11-03");
    paying(rows, "second", "2026-03-10");
    serve(rows, { path: "/numbers" });

    const added = loadMonth(request({ kind: "new" }, { month: "2026-03" }), RES);

    equal([added.kind, added.moved.total], ["new", 1]);

    const left = loadMonth(request({ kind: "churned", page: "3" }, { month: "2026-03" }), RES);

    equal([left.kind, left.moved.total, left.moved.page], ["churned", 0, 1]);

    // The equation is of the whole month, whatever the table is filtered to.
    equal(left.movements.newCents, 25000);
    equal(new MonthPage({ data: left }).toHtml().includes("No customer had this movement this month."), true);

    // A word that names no movement is no filter.
    equal(loadMonth(request({ kind: "sideways" }, { month: "2026-03" }), RES).kind, "");
  });
});
