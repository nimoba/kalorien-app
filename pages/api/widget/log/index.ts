import { readBody, readTz, widgetRoute } from "../../../../lib/widget/http";
import { logText } from "../../../../lib/widget/service";

export const config = { api: { bodyParser: { sizeLimit: "8kb" } } };

export default widgetRoute({
  POST: async (req) => {
    const { text, tz } = readBody(req);
    return logText(text, readTz(tz ?? req.query.tz));
  },
});
