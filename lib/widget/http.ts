// Shared frame for the public widget routes: CORS, methods, input checks, error format.
import type { NextApiRequest, NextApiResponse } from "next";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// Per instance and minute. Only protects the Google Sheets quota from a flood; the daily limits are in limits.ts
const PER_MINUTE = Number(process.env.WIDGET_PER_MINUTE) || 30;
let minute = { start: 0, count: 0 };
function throttle() {
  if (Date.now() - minute.start > 60_000) minute = { start: Date.now(), count: 0 };
  if (++minute.count > PER_MINUTE) throw new HttpError(429, "Zu viele Aufrufe, bitte kurz warten");
}

type Handler = (req: NextApiRequest) => Promise<unknown>;

export function widgetRoute(handlers: Partial<Record<"GET" | "POST" | "DELETE", Handler>>) {
  return async (req: NextApiRequest, res: NextApiResponse) => {
    const allow = [...Object.keys(handlers), "OPTIONS"].join(", ");
    // Widgets run in a web view with a foreign origin. The routes use no cookies, so * grants nothing extra.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", allow);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") return res.status(204).end();

    const handler = handlers[req.method as keyof typeof handlers];
    if (!handler) {
      res.setHeader("Allow", allow);
      return res.status(405).json({ error: "Methode nicht erlaubt" });
    }
    try {
      if (req.method !== "GET") throttle();
      return res.status(200).json(await handler(req));
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
      console.error(`Fehler in ${req.method} /api/widget:`, err);
      return res.status(500).json({ error: "Interner Fehler, bitte später nochmal versuchen" });
    }
  };
}

export function readBody(req: NextApiRequest): Record<string, unknown> {
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { throw new HttpError(400, "Ungültiges JSON"); }
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "JSON-Objekt erwartet");
  return body as Record<string, unknown>;
}

export function readTz(v: unknown): string {
  if (v === undefined || v === null || v === "") return "Europe/Berlin";
  if (typeof v === "string" && v.length <= 64 && /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(v)) {
    try {
      new Intl.DateTimeFormat("de-DE", { timeZone: v });
      return v;
    } catch { /* unknown zone */ }
  }
  throw new HttpError(400, "Ungültige Zeitzone, erwartet z. B. Europe/Berlin");
}
