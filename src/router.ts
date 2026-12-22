import { Router } from "@elements/app";
import metrics from "./pages/metrics";

/**
 * The metrics page. The app mounts it at the path it passed to configure:
 *
 *   import { router as metricsRouter } from "@elements/saas-metrics/router";
 *
 *   app.route("/metrics/*", metricsRouter);
 *
 * @server
 */
export const router: Router = new Router();

router.route("/", metrics);
