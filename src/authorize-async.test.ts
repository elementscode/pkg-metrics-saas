import { Request, Response, test, equal } from "@elements/app";
import { configure } from "./configure";
import { SaasMetricsAction } from "./models";
import loadMonth from "./pages/month";
import loadOverview from "./pages/overview";

const RES = {} as Response;

const REFUSED = "refused after a wait";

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

    equal(await thrown(() => loadOverview({ params: {}, query: {} } as unknown as Request, RES)), REFUSED);
    equal(await thrown(() => loadMonth({ params: { month: "2026-11" } } as unknown as Request, RES)), REFUSED);
    equal(asked, [SaasMetricsAction.Read, SaasMetricsAction.Read]);
  });

  test("a hook that allows after a wait lets the overview load", async () => {
    configure({}, {
      authorize: async () => {
        await Promise.resolve();
      },
    });

    equal(await thrown(() => loadOverview({ params: {}, query: {} } as unknown as Request, RES)), "");
  });
});
