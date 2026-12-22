import { Router } from "@elements/app";
import metrics from "./pages/metrics";
import month from "./pages/month";

/**
 * The metrics page and the page of one month. The app mounts it at the path it passed to configure:
 *
 *   import { router as metricsRouter } from "@elements/saas-metrics/router";
 *
 *   app.route("/metrics/*", metricsRouter);
 *
 * @server
 */
export const router: Router = new Router();

router.route("/", metrics);
router.route("/months/:month", month);
