// In-memory stand-in for the Google Sheets API, the Sodexo menu and OpenAI.
import http from "node:http";

type Cell = string | number | boolean;
export type Rows = Cell[][];

export interface Fake {
  port: number;
  sheets: Record<string, Rows>;
  ai: { requests: Record<string, any>[]; reply: (body: any) => { status?: number; content?: unknown; error?: unknown } };
  /** Menu JSON in Firestore format, or null for "no menu this week". */
  menu: unknown;
  /** Google Drive: photos in the folder "Fortschrittsbilder" */
  drive: { id: string; name: string; createdTime: string; data: Buffer }[];
  close: () => void;
}

const GRID_COLUMNS = 10; // smaller than what we need, so the column growth is exercised

export async function startFake(sheets: Record<string, Rows>): Promise<Fake> {
  const columns: Record<string, number> = {};
  const cols = (t: string) => (columns[t] ??= GRID_COLUMNS);
  const gids = () => Object.keys(sheets);
  const fake: Fake = { port: 0, sheets, ai: { requests: [], reply: () => ({ status: 500, error: {} }) }, menu: null, drive: [], close: () => server.close() };

  const parse = (a1: string) => {
    const [title, range = "A:ZZ"] = a1.replace(/'/g, "").split("!");
    const m = /^([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?$/.exec(range)!;
    const col = (s: string) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
    const c1 = col(m[1]);
    return { title, c1, r1: m[2] ? Number(m[2]) - 1 : 0, c2: m[3] ? col(m[3]) : c1, r2: m[4] ? Number(m[4]) - 1 : m[3] ? Infinity : Number(m[2]) - 1 };
  };
  // Like USER_ENTERED: a leading apostrophe forces text and is not returned; formulas are evaluated
  const enter = (v: Cell, raw: boolean): Cell => {
    if (typeof v !== "string" || raw) return v;
    if (v.startsWith("'")) return v.slice(1);
    return /^[=+]/.test(v) ? "#FORMEL!" : v;
  };
  const read = (a1: string) => {
    const { title, c1, r1, c2, r2 } = parse(a1);
    if (!sheets[title]) return null;
    const rows = sheets[title].slice(r1, r2 === Infinity ? undefined : r2 + 1).map((r) => {
      const out = Array.from(r.slice(c1, c2 + 1), (v) => (v === undefined ? "" : String(v)));
      while (out.length && out[out.length - 1] === "") out.pop();
      return out;
    });
    while (rows.length && !rows[rows.length - 1].length) rows.pop();
    return rows.length ? rows : undefined;
  };

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks), text = body.toString();
    const host = String(req.headers["x-real-host"]);
    const url = new URL(req.url!, "http://x");
    const send = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const json = () => JSON.parse(text || "{}");

    if (host === "securetoken.googleapis.com") return send(200, { id_token: "x", expires_in: "3600" });
    if (url.pathname.endsWith("/token")) return send(200, { access_token: "x", token_type: "Bearer", expires_in: 3600 });
    if (host === "firestore.googleapis.com") return fake.menu ? send(200, fake.menu) : send(404, { error: { code: 404, status: "NOT_FOUND" } });
    if (host === "api.openai.com") {
      const body = json();
      fake.ai.requests.push(body);
      const r = fake.ai.reply(body);
      if (r.status && r.status !== 200) return send(r.status, { error: r.error });
      return send(200, { choices: [{ finish_reason: "stop", message: { content: typeof r.content === "string" ? r.content : JSON.stringify(r.content) } }] });
    }
    if (url.pathname.startsWith("/upload/drive/v3/files")) {
      const name = /"name":"([^"]+)"/.exec(text)![1];
      const start = body.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
      const id = `upload-${fake.drive.length}-xxxxxxxx`;
      fake.drive.push({ id, name, createdTime: new Date().toISOString(), data: body.subarray(start, body.lastIndexOf("\r\n--")) });
      return send(200, { id, name });
    }
    if (url.pathname === "/drive/v3/files") {
      if (url.searchParams.get("q")!.includes("folder")) return send(200, { files: [{ id: "ordner", name: "Fortschrittsbilder" }] });
      const from = Number(url.searchParams.get("pageToken") || 0), to = from + Number(url.searchParams.get("pageSize"));
      return send(200, { files: fake.drive.slice(from, to).map(({ id, name, createdTime }) => ({ id, name, createdTime })), nextPageToken: to < fake.drive.length ? String(to) : undefined });
    }
    if (url.pathname.startsWith("/drive/v3/files/")) {
      const f = fake.drive.find((d) => d.id === url.pathname.split("/")[4]);
      if (!f) return send(404, { error: { code: 404 } });
      res.writeHead(200, { "content-type": "image/jpeg" });
      return res.end(f.data);
    }
    if (host !== "sheets.googleapis.com") return send(599, { error: { message: `unerwarteter Host ${host}` } });

    const bad = (m: string) => send(400, { error: { code: 400, message: m, status: "INVALID_ARGUMENT" } });
    const path = decodeURIComponent(url.pathname).replace(/^\/v4\/spreadsheets\/[^/:]+/, "");
    if (path === "/values:batchGet") {
      const out = url.searchParams.getAll("ranges").map((r) => ({ r, v: read(r) }));
      const miss = out.find((o) => o.v === null);
      return miss ? bad(`Unable to parse range: ${miss.r}`) : send(200, { valueRanges: out.map((o) => ({ range: o.r, values: o.v })) });
    }
    if (path === "" || path === "/") {
      return send(200, { sheets: gids().map((title, i) => ({ properties: { title, sheetId: i, gridProperties: { columnCount: cols(title), rowCount: 1000 } } })) });
    }
    if (path === ":batchUpdate") {
      for (const q of json().requests) {
        if (q.addSheet) {
          const t = q.addSheet.properties.title;
          if (sheets[t]) return bad("already exists");
          sheets[t] = [];
        } else if (q.appendDimension) {
          columns[gids()[q.appendDimension.sheetId]] += q.appendDimension.length;
        } else if (q.deleteDimension) {
          const g = q.deleteDimension.range;
          sheets[gids()[g.sheetId]].splice(g.startIndex, g.endIndex - g.startIndex);
        }
      }
      return send(200, { replies: [] });
    }
    const m = /^\/values\/(.+?)(:append)?$/.exec(path)!;
    const p = parse(m[1]);
    if (!sheets[p.title]) return bad(`Unable to parse range: ${m[1]}`);
    if (req.method === "GET") return send(200, { values: read(m[1]) });
    const raw = url.searchParams.get("valueInputOption") === "RAW";
    const rows: Rows = json().values.map((r: Cell[]) => r.map((v) => enter(v, raw)));
    if (rows.some((r) => p.c1 + r.length > cols(p.title))) return bad("exceeds grid limits");
    const start = m[2] ? sheets[p.title].length : p.r1;
    rows.forEach((r, i) => {
      const target = (sheets[p.title][start + i] ??= []);
      r.forEach((v, c) => { target[p.c1 + c] = v; });
    });
    return send(200, { updates: { updatedRange: `${p.title}!A${start + 1}:Z${start + rows.length}` } });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  fake.port = (server.address() as { port: number }).port;
  return fake;
}
