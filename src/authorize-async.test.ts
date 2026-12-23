import { Request, Response, test, equal } from "@elements/app";
import { configure } from "./configure";
import { SaasMetricsAction } from "./models";
import loadMonth from "./pages/month";
import loadOverview from "./pages/overview";

const RES = {} as Response;

const REFUSED = "refused after a wait";

const OVERVIEW = { params: {}, query: {} } as unknown as Request;

const MONTH = { params: { month: "2026-11" } } as unknown as Request;

/** The message of what the call throws, or "" when it throws nothing. */
async function thrown(call: () => unknown): Promise<string> {
  try {
    await call();
  } catch (error) {
    return (error as Error).message;
  }

  return "";
}

/* The tests are nested in one block so they run one after another: they
   share the hooks that configure() sets. */
test("an async authorize hook", () => {
  test("a hook that refuses after a wait refuses both pages' load", async () => {
    const asked: SaasMetricsAction[] = [];

    // A hook that reads the user's roles from the database answers late.
    configure({}, {
      authorize: async (action) => {
        asked.push(action);

        await Promise.resolve();

        throw new Error(REFUSED);
      },
    });

    equal(await thrown(() => loadOverview(OVERVIEW, RES)), REFUSED);
    equal(await thrown(() => loadMonth(MONTH, RES)), REFUSED);
    equal(asked, [SaasMetricsAction.Read, SaasMetricsAction.Read]);
  });

  test("an async hook that returns true lets the overview load", async () => {
    configure({}, {
      authorize: async () => {
        await Promise.resolve();

        return true;
      },
    });

    equal(await thrown(() => loadOverview(OVERVIEW, RES)), "");
  });

  test("an async hook that returns false refuses both pages' load", async () => {
    configure({}, {
      authorize: async () => {
        await Promise.resolve();

        return false;
      },
    });

    equal((await thrown(() => loadOverview(OVERVIEW, RES))).includes("pass an authorize function"), true);
    equal((await thrown(() => loadMonth(MONTH, RES))).includes("pass an authorize function"), true);
  });

  test("a hook that returns nothing refuses both pages' load", async () => {
    // An app written for the earlier rule, where only a throw refused.
    const nothing = (() => {}) as unknown as () => boolean;

    configure({}, { authorize: nothing });

    equal((await thrown(() => loadOverview(OVERVIEW, RES))).includes("pass an authorize function"), true);
    equal((await thrown(() => loadMonth(MONTH, RES))).includes("pass an authorize function"), true);
  });
});
