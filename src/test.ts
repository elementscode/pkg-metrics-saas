import { Request, Response, session, test, equal } from "@elements/app";
import { MetricsSaasHooks, MetricsSaasOptions, configure as setHooks } from "./configure";
import { at, change, subscription, trialing } from "./fixtures";
import { MetricChange, MetricStatus, MetricSubscription, MetricsSaasAction } from "./models";
import loadMonth from "./pages/month";
import { Month as MonthPage } from "./pages/month/template";
import loadMovement from "./pages/movement";
import { Movement as MovementPage } from "./pages/movement/template";
import { netNewMrrOf, statementSums } from "./metrics";
import loadOverview from "./pages/overview";
import { Overview as OverviewPage } from "./pages/overview/template";
import { today } from "./services";

/* A page's load function is given a response. The pages do not use it. */
const RES = {} as Response;

/*
 * Sets the package up as an app does and signs a user in, because the
 * package refuses a request with no user before it asks a hook. A test
 * starts with nobody signed in. signed-out.test.ts tests that refusal.
 */
function configure(opts?: MetricsSaasOptions, fns?: MetricsSaasHooks): void {
  session.login("019b0000-0000-7000-8000-0000000000a1");
  setHooks(opts, fns);
}

/* The links of each page, as an app's wrapper template passes them. */
const OVERVIEW_LINKS = { month: (month: string) => `/numbers/of/${month}`, movement: "/numbers/statement" };

const MOVEMENT_LINKS = { overview: "/numbers", month: (month: string) => `/numbers/of/${month}` };

const MONTH_LINKS = {
  overview: "/numbers",
  month: (month: string) => `/numbers/of/${month}`,
  movement: "/numbers/statement",
  customer: (id: string) => `/people/${id}`,
};

/* The value of every href in a page's HTML, in the page's order. */
function hrefsOf(page: string): string[] {
  return [...page.matchAll(/href=(['"])(.*?)\1/g)].map((found) => found[2]);
}

/* The links of a page to another page of the app: every href that is not a
   query on the address the browser is at. */
function appLinks(page: string): string[] {
  return hrefsOf(page).filter((href) => !href.startsWith("?"));
}

function request(query: Record<string, string> = {}, params: Record<string, string> = {}): Request {
  return { query, params } as unknown as Request;
}

/* The rows the app's hooks return in a test. */
interface Rows {
  subscriptions: MetricSubscription[];
  changes: MetricChange[];
}

/* Sets the package up as an app would, with hooks that return the rows. */
function serve(rows: Rows): void {
  configure({}, {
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
    serve(rows);

    const data = loadOverview(request(), RES);

    equal(data.title, "Metrics");
    equal(data.overview.mrr.value, 50000);
    equal(data.overview.revenueAtRisk.value, 25000);
    equal(data.months.length, 12);
    equal(data.firstMonth, "2025-11");
    equal([data.pastDue.total, data.pastDue.rows[0].customerName], [1, "second"]);

    // The months are numbers for the charts, without each month's customers.
    equal("customers" in data.months[0], false);
    equal("customers" in data.movements, false);

    const page = new OverviewPage({ data, links: OVERVIEW_LINKS }).toHtml();

    equal(page.includes("Metrics</h1>"), true);
    equal(page.includes("$500"), true);
    equal(page.includes("$6,000"), true);
    equal(page.includes("Revenue at risk"), true);

    // The links to another page are to the movement page and to this
    // month's page, from the app's links.
    equal(appLinks(page), ["/numbers/statement", `/numbers/of/${data.movements.month}`]);
    equal(page.includes("View statement"), true);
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

    const page = new OverviewPage({ data, links: OVERVIEW_LINKS }).toHtml();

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

    serve(rows);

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

    const page = new OverviewPage({ data: second, links: OVERVIEW_LINKS }).toHtml();

    // A link of one table is a query on the address the browser is at, and
    // keeps the page of the other table.
    equal(hrefsOf(page).includes("?pastDue=2"), true);
    equal(hrefsOf(page).includes("?page=2"), true);
    equal(page.includes("Showing 26 to 30 of 30"), true);
    equal(appLinks(page), ["/numbers/statement", `/numbers/of/${second.movements.month}`]);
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
    serve(rows);

    const data = loadMonth(request({}, { month: "2026-03" }), RES);
    const m = data.movements;

    equal([data.title, data.month], ["March 2026", "2026-03"]);
    equal([data.previousMonth, data.nextMonth], ["2026-02", "2026-04"]);
    equal([m.startCents, m.newCents, m.endCents, m.newCustomers], [25000, 75000, 100000, 2]);
    equal("customers" in m, false);
    equal([data.kind, data.moved.total, data.moved.page], ["", 2, 1]);
    equal(data.moved.rows.map((each) => each.customerName), ["third", "second"]);
    equal(data.moved.rows[0].after, [
      { productName: "Team plan", amountCents: 25000, interval: "month", quantity: 2 },
    ]);

    const page = new MonthPage({ data, links: MONTH_LINKS }).toHtml();

    equal(page.includes("March 2026</h1>"), true);
    equal(page.includes("What moved recurring revenue this month."), true);
    equal(page.includes("Team plan, $250 a month \u00d7 2"), true);
    equal(page.includes("2 customers"), true);

    // The statement is of March alone and adds up: $250 at the start, $750
    // new from two customers, $1,000 from three customers at the end.
    equal(statementSums(m), true);
    equal([m.startCents + netNewMrrOf(m), m.startCustomers + m.newCustomers], [100000, 3]);
    equal(page.includes("This statement does not add up."), false);
    equal(page.includes("Starting MRR"), true);
    equal(page.includes("Ending MRR"), true);
    equal(page.includes("$750"), true);
    equal(page.includes("3 customers"), true);

    // The figure of a movement filters the table of this page, and a
    // movement of nothing has no link.
    equal(hrefsOf(page).filter((href) => href.startsWith("?kind=")), ["?kind=new", "?kind=new"]);

    // Every link to another page comes from the app's links: the way back,
    // which leads to the statement of every month, the month before, the
    // month after, the statement of every month and each customer.
    equal(page.includes("MRR Movement"), true);
    equal(appLinks(page), [
      "/numbers/statement",
      "/numbers/of/2026-02",
      "/numbers/of/2026-04",
      "/numbers/statement",
      "/people/third",
      "/people/second",
    ]);

    // The filter form names no address, so it asks the page the browser is at.
    equal(page.includes("<form"), true);
    equal(page.includes("action="), false);

    // With no link to a customer's page each name is written with no link,
    // and with no link to the movement page the statement has no button to
    // it and the way back leads to the overview.
    const plain = new MonthPage({ data, links: { ...MONTH_LINKS, movement: null, customer: null } }).toHtml();

    equal(plain.includes("MRR Movement"), false);
    equal(appLinks(plain), ["/numbers", "/numbers/of/2026-02", "/numbers/of/2026-04"]);
    equal(plain.includes("All months"), false);
    equal(plain.includes("<span>third</span>"), true);
    equal(plain.includes("<span>second</span>"), true);
  });

  test("the first month links to no month before it, and the month that is running to none after it", () => {
    const rows: Rows = { subscriptions: [], changes: [] };

    paying(rows, "first", "2025-11-03");
    serve(rows);

    const first = loadMonth(request({}, { month: "2025-11" }), RES);
    const firstPage = new MonthPage({ data: first, links: MONTH_LINKS }).toHtml();

    equal([first.previousMonth, first.nextMonth], [null, "2025-12"]);
    equal(firstPage.includes('rel="prev"'), false);
    equal(appLinks(firstPage), ["/numbers/statement", "/numbers/of/2025-12", "/numbers/statement", "/people/first"]);

    const running = today().slice(0, 7);
    const last = loadMonth(request({}, { month: running }), RES);
    const lastPage = new MonthPage({ data: last, links: MONTH_LINKS }).toHtml();

    equal([last.nextMonth, last.current], [null, true]);
    equal(lastPage.includes('rel="next"'), false);
    equal(appLinks(lastPage), ["/numbers/statement", `/numbers/of/${last.previousMonth}`, "/numbers/statement"]);
    equal(statementSums(last.movements), true);
  });

  test("the movement page's load asks for MetricsSaasAction.Read and stops when the hook throws", async () => {
    const asked: MetricsSaasAction[] = [];

    configure({}, {
      authorize: (action) => {
        asked.push(action);

        throw new Error("refused");
      },
    });

    equal((await thrown(() => loadMovement(request(), RES)))?.message, "refused");
    equal(asked, [MetricsSaasAction.Read]);
  });

  test("the movement page has a column for each month, each adds up, and every link is the app's", () => {
    const rows: Rows = { subscriptions: [], changes: [] };
    const running = today().slice(0, 7);

    paying(rows, "first", `${running}-01`);
    serve(rows);

    const data = loadMovement(request(), RES);

    // One customer who started this month: one month, $250 new.
    equal(data.title, "MRR Movement");
    equal(data.months.map((each) => each.month), [running]);
    equal([data.months[0].startCents, data.months[0].newCents, data.months[0].endCents], [0, 25000, 25000]);
    equal(data.months.every(statementSums), true);

    const page = new MovementPage({ data, links: MOVEMENT_LINKS }).toHtml();

    equal(page.includes("MRR Movement</h1>"), true);
    equal(page.includes("This statement does not add up."), false);
    equal(page.includes("Net new MRR"), true);

    // The way back, the month's name, its new MRR and its new customers.
    equal(appLinks(page), [
      "/numbers",
      `/numbers/of/${running}`,
      `/numbers/of/${running}?kind=new`,
      `/numbers/of/${running}?kind=new`,
    ]);

    // With no link to the month page nothing opens a month.
    const plain = new MovementPage({ data, links: { ...MOVEMENT_LINKS, month: null } }).toHtml();

    equal(appLinks(plain), ["/numbers"]);
    equal(plain.includes("Click a month to open it."), false);
  });

  test("the movement page with no subscription says so and draws no statement", () => {
    serve({ subscriptions: [], changes: [] });

    const data = loadMovement(request(), RES);
    const page = new MovementPage({ data, links: MOVEMENT_LINKS }).toHtml();

    equal(data.months, []);
    equal(page.includes("No subscription yet."), true);
    equal(page.includes("Ending MRR"), false);
  });

  test("the overview page with no link to the month page draws no link to a month", () => {
    const rows: Rows = { subscriptions: [], changes: [] };

    paying(rows, "first", "2025-11-03");
    serve(rows);

    const data = loadOverview(request(), RES);
    const linked = new OverviewPage({ data, links: OVERVIEW_LINKS }).toHtml();
    const plain = new OverviewPage({ data, links: { month: null, movement: null } }).toHtml();

    equal(appLinks(linked), ["/numbers/statement", `/numbers/of/${data.movements.month}`]);
    equal(plain.includes("View statement"), false);
    equal(linked.includes("Click a month to see what moved it."), true);

    equal(appLinks(plain), []);
    equal(plain.includes("Click a month to see what moved it."), false);
    equal(plain.includes("MRR by month"), true);
    equal(plain.includes("Movements in"), true);
  });

  test("the month page's table is filtered by the movement the address names", () => {
    const rows: Rows = { subscriptions: [], changes: [] };

    paying(rows, "first", "2025-11-03");
    paying(rows, "second", "2026-03-10");
    serve(rows);

    const added = loadMonth(request({ kind: "new" }, { month: "2026-03" }), RES);

    equal([added.kind, added.moved.total], ["new", 1]);

    const left = loadMonth(request({ kind: "churned", page: "3" }, { month: "2026-03" }), RES);

    equal([left.kind, left.moved.total, left.moved.page], ["churned", 0, 1]);

    // The statement is of every customer of the month, whatever the table is filtered to.
    equal(left.movements.newCents, 25000);
    equal(new MonthPage({ data: left, links: MONTH_LINKS }).toHtml().includes("No customer had this movement this month."), true);

    // A word that names no movement is no filter.
    equal(loadMonth(request({ kind: "sideways" }, { month: "2026-03" }), RES).kind, "");
  });
});
