import { readBody, readTz, widgetRoute } from "../../../lib/widget/http";
import { getKantine, logKantine } from "../../../lib/widget/service";

export const config = { api: { bodyParser: { sizeLimit: "8kb" } } };

export default widgetRoute({
  GET: (req) => getKantine(readTz(req.query.tz)),
  POST: async (req) => {
    const { dishId, tz } = readBody(req);
    return logKantine(dishId, readTz(tz ?? req.query.tz));
  },
});
