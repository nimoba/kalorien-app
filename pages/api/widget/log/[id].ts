import { readTz, widgetRoute } from "../../../../lib/widget/http";
import { undo } from "../../../../lib/widget/service";

export default widgetRoute({ DELETE: (req) => undo(req.query.id, readTz(req.query.tz)) });
