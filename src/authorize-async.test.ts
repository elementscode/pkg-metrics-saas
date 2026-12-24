import { ForbiddenError, Request, Response, session, test, equal } from "@elements/app";
import { MetricsSaasHooks, MetricsSaasOptions, configure as setHooks } from "./configure";
import { MetricsSaasAction } from "./models";
import loadMonth from "./pages/month";
import loadMovement from "./pages/movement";
import loadOverview from "./pages/overview";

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

const REFUSED = "refused after a wait";

const OVERVIEW = { params: {}, query: {} } as unknown as Request;

const MONTH = { params: { month: "2026-11" }, query: {} } as unknown as Request;

/** What the call throws, or null when it throws nothing. */
async function thrown(call: () => unknown): Promise<unknown> {
  try {
    await call();
  } catch (error) {
    return error;
  }

  return null;
}

/* Every test passes the two data hooks, and counts their calls: a page
   that is refused reads nothing. */
let reads = 0;

function read<T>(): T[] {
  reads += 1;

  return [];
}

const DATA = { subscriptions: () => read<never>(), subscriptionChanges: () => read<never>() };

/* The tests are nested in one block so they run one after another: they
   share the hooks that configure() sets. */
test("an async authorize hook", () => {
  test("a hook that refuses after a wait refuses both pages' load before anything is read", async () => {
    const asked: MetricsSaasAction[] = [];

    reads = 0;

    // A hook that reads the user's roles from the database answers late.
    configure({}, {
      ...DATA,
      authorize: async (action) => {
        asked.push(action);

        await Promise.resolve();

        throw new Error(REFUSED);
      },
    });

    equal(((await thrown(() => loadOverview(OVERVIEW, RES))) as Error).message, REFUSED);
    equal(((await thrown(() => loadMonth(MONTH, RES))) as Error).message, REFUSED);
    equal(((await thrown(() => loadMovement(OVERVIEW, RES))) as Error).message, REFUSED);
    equal(asked, [MetricsSaasAction.Read, MetricsSaasAction.Read, MetricsSaasAction.Read]);
    equal(reads, 0);
  });

  test("an async hook that returns true lets the overview load", async () => {
    reads = 0;

    configure({}, {
      ...DATA,
      authorize: async () => {
        await Promise.resolve();

        return true;
      },
    });

    equal(await thrown(() => loadOverview(OVERVIEW, RES)), null);
    equal(reads, 2);
  });

  test("an async hook that returns false refuses both pages' load", async () => {
    reads = 0;

    configure({}, {
      ...DATA,
      authorize: async () => {
        await Promise.resolve();

        return false;
      },
    });

    equal((await thrown(() => loadOverview(OVERVIEW, RES))) instanceof ForbiddenError, true);
    equal((await thrown(() => loadMonth(MONTH, RES))) instanceof ForbiddenError, true);
    equal((await thrown(() => loadMovement(OVERVIEW, RES))) instanceof ForbiddenError, true);
    equal(reads, 0);
  });

  test("a hook that returns nothing refuses both pages' load", async () => {
    // An app written for the earlier rule, where only a throw refused.
    const nothing = (() => {}) as unknown as () => boolean;

    reads = 0;

    configure({}, { ...DATA, authorize: nothing });

    equal((await thrown(() => loadOverview(OVERVIEW, RES))) instanceof ForbiddenError, true);
    equal((await thrown(() => loadMonth(MONTH, RES))) instanceof ForbiddenError, true);
    equal((await thrown(() => loadMovement(OVERVIEW, RES))) instanceof ForbiddenError, true);
    equal(reads, 0);
  });

  test("with no authorize hook both pages' load refuse", async () => {
    configure({}, DATA);

    equal((await thrown(() => loadOverview(OVERVIEW, RES))) instanceof ForbiddenError, true);
    equal((await thrown(() => loadMonth(MONTH, RES))) instanceof ForbiddenError, true);
    equal((await thrown(() => loadMovement(OVERVIEW, RES))) instanceof ForbiddenError, true);
  });
});
