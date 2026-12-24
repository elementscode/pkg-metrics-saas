import { ForbiddenError, Request, Response, equal, session, test } from "@elements/app";
import { authorize, configure } from "./configure";
import * as api from "./index";
import { MetricsSaasAction } from "./models";
import loadMonth from "./pages/month";
import loadMovement from "./pages/movement";
import loadOverview from "./pages/overview";

const REQ = { params: { month: "2026-11" }, query: {} } as unknown as Request;
const RES = {} as Response;

/* How many times the authorize hook and the hooks that return the rows were called. */
let asked = 0;
let reads = 0;

/* An app whose authorize hook allows everything, with hooks that count each call. */
function allowEverything(): void {
  asked = 0;
  reads = 0;

  configure({}, {
    authorize: () => {
      asked += 1;

      return true;
    },
    subscriptions: () => {
      reads += 1;

      return [];
    },
    subscriptionChanges: () => {
      reads += 1;

      return [];
    },
  });
}

/* Whether the call throws a ForbiddenError. */
async function refuses(call: () => unknown): Promise<boolean> {
  try {
    await call();
  } catch (error) {
    return error instanceof ForbiddenError;
  }

  return false;
}

/*
 * Every page of the package by its folder under src/pages, with its load.
 * Each one refuses a request with no signed-in user. A new page is added
 * here by hand: a test cannot list a folder.
 */
const PAGES: Record<string, () => unknown> = {
  month: () => loadMonth(REQ, RES),
  movement: () => loadMovement(REQ, RES),
  overview: () => loadOverview(REQ, RES),
};

/*
 * The exported functions that read no session and check nothing: the caller
 * authorizes, as the README's Exports section says. The package exports no
 * other function but `authorize`, which the list of the module's functions
 * leaves out because the build sends its calls to authorizeAsync. A new
 * export fails the first test until it is named here, or is given a call
 * in the second test when it checks access.
 */
const UNCHECKED = [
  "addMonths arpuOf configure customerChurnRateOf dayOf failedPayments failedPaymentsOf",
  "firstMonthOf historyOf lastDayOf loadHistory ltvOf metricsSaasOptions monthDetailOf monthOf",
  "movementKindOf movementPageOf mrrByMonth mrrByMonthOf mrrMovementsOf mrrOf netNewMrrOf",
  "netRevenueRetentionOf overview overviewOf pageOf payingCustomersOf revenueChurnRateOf",
  "statementOf statementSums today totalsOf trialsDecidedOf trialsOf",
].flatMap((line) => line.split(" "));

/* The names of the functions a module exports, in name order. */
function functionsOf(module: Record<string, unknown>): string[] {
  return Object.keys(module)
    .filter((name) => typeof module[name] === "function")
    .sort();
}

test("signed out, with a hook that allows everything", () => {
  test("the list names every exported function of the package", () => {
    equal([...UNCHECKED].sort().join(" "), functionsOf(api).join(" "));
  });

  test("every page and authorize refuse, the hook is not called and no row is read", async () => {
    allowEverything();

    equal(session.isLoggedIn(), false);

    for (const [name, load] of Object.entries(PAGES)) {
      equal([name, await refuses(load)], [name, true]);
    }

    equal(await refuses(() => authorize(MetricsSaasAction.Read)), true);
    equal(asked, 0);
    equal(reads, 0);
  });

  test("the same calls are allowed once a user is signed in", async () => {
    allowEverything();
    session.login("019b0000-0000-7000-8000-0000000000a1");

    for (const [name, load] of Object.entries(PAGES)) {
      equal([name, await refuses(load)], [name, false]);
    }

    equal(asked, 3);
  });
});
