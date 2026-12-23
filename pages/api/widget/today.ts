import { readTz, widgetRoute } from "../../../lib/widget/http";
import { getToday } from "../../../lib/widget/service";

export default widgetRoute({ GET: (req) => getToday(readTz(req.query.tz)) });
