import { AuthError, ForbiddenError, Request, Response, equal, session, test } from "@elements/app";
import { configure } from "./configure";
import { MetricsSaasAction } from "./models";
import load from "./pages/overview";

const REQ = { params: {}, query: {} } as unknown as Request;
const RES = {} as Response;

const FINANCE = "019b0000-0000-7000-8000-0000000000f1";
const NO_ROLE = "019b0000-0000-7000-8000-0000000000f2";

/* The roles of each user of the test, by the user's id. */
const ROLES = new Map<string, string[]>([[FINANCE, ["finance"]]]);

/*
 * A stand-in for the function of `@elements/auth` the README's example
 * calls, because this package imports no other catalog package. It reads
 * the signed-in user from the session as auth does: an AuthError with
 * nobody signed in, and a ForbiddenError for a user without every role.
 */
const auth = {
  requireRoles(roles: string[]): { id: string; roles: string[] } {
    const id = session.userId();
    const held = ROLES.get(id) ?? [];

    if (!roles.every((role) => held.includes(role))) {
      throw new ForbiddenError();
    }

    return { id, roles: held };
  },
};

/* The function of the README's Setup section, written here as the README prints it, so the build type checks it. */
export function authorizeMetricsSaas(action: MetricsSaasAction): boolean {
  switch (action) {
    case MetricsSaasAction.Read:
      auth.requireRoles(["finance"]);

      return true;

    default:
      return false;
  }
}

/* The configure call of the README's Setup section. */
function configureAsTheReadmeDoes(): void {
  configure({}, {
    authorize: authorizeMetricsSaas,
    subscriptions: () => [],
    subscriptionChanges: () => [],
  });
}

/* The class of what the call throws, or null when it throws nothing. */
async function thrownClass(call: () => unknown): Promise<unknown> {
  try {
    await call();
  } catch (error) {
    return (error as Error).constructor;
  }

  return null;
}

test("the readme's authorize example", () => {
  test("refuses nobody signed in", async () => {
    configureAsTheReadmeDoes();

    equal(await thrownClass(() => load(REQ, RES)), AuthError);
    equal(await thrownClass(() => authorizeMetricsSaas(MetricsSaasAction.Read)), AuthError);
  });

  test("refuses a signed-in user with no role", async () => {
    configureAsTheReadmeDoes();
    session.login(NO_ROLE);

    equal(await thrownClass(() => load(REQ, RES)), ForbiddenError);
  });

  test("allows a user with the finance role", async () => {
    configureAsTheReadmeDoes();
    session.login(FINANCE);

    equal(await thrownClass(() => load(REQ, RES)), null);
  });

  test("refuses an action it does not name", () => {
    session.login(FINANCE);

    equal(authorizeMetricsSaas(99 as MetricsSaasAction), false);
  });
});
