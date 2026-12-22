import { Request, Response } from "@elements/app";
import { metricsPage } from "../../pages";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: metricsPage(req) });
}
