import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { nowIn } from "../lib/date";
import type { Rows } from "./helpers/fake";
import { baseSheets, startApp } from "./helpers/app";

let app: Awaited<ReturnType<typeof startApp>>;
before(async () => { app = await startApp(baseSheets(), { WIDGET_PER_MINUTE: "10000" }); });
after(() => app.stop());

const heute = nowIn("Europe/Berlin");
const S = () => app.fake.sheets;

beforeEach(() => {
  const fresh = baseSheets();
  for (const [t, rows] of Object.entries(fresh)) S()[t] = rows;
  if (S().WidgetLog) S().WidgetLog = [["Tag", "Zeitpunkt", "Aktion"]];
  // keep headers the app added before
  S().Tabelle1[0][10] = "KI_Aufschlüsselung"; S().Tabelle1[0][11] = "Widget_ID";
  S().Tabelle1.push(["1.1.2026", "12:00", "Geheimes Essen", 700, 30, 20, 80, 350, "g"]);
  S().Tabelle1.push([heute.de, "08:00", "Frühstück geheim", 400, 20, 10, 50, 300, "g"]);
  S()["Aktivitäten"].push([heute.de, "Spaziergang", 100, "09:00"]);
  app.fake.ai.requests.length = 0;
  app.fake.ai.reply = () => ({ content: doener });
});

const doener = { name: "Döner", einheit: "Portion", anzahl: 1, bestandteile: [
  { name: "Fladenbrot", gramm: 122, kcal: 260, eiweiss: 8.5, kh: 51, fett: 1.6, alkohol: 0 },
  { name: "Dönerfleisch", gramm: 131, kcal: 100, eiweiss: 20, kh: 2, fett: 15, alkohol: 0 }, // kcal wrong on purpose
  { name: "Soße", gramm: 42, kcal: 180, eiweiss: 2, kh: 5, fett: 17, alkohol: 0 },
] };

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(app.url + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const text = await res.text();
  assert.ok(text.length < 20_000);
  return { status: res.status, json: text ? JSON.parse(text) : null, headers: res.headers };
}
const log = (text: unknown, tz?: string) => call("POST", "/api/widget/log", { text, tz });

test("today: gleiche Zahlen wie die Startseite, keine Einträge", async () => {
  const { status, json } = await call("GET", "/api/widget/today?tz=Europe/Berlin");
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(json), ["date", "goal", "eaten", "burned", "remaining", "protein", "carbs", "fat"]);
  const dash = await (await fetch(`${app.url}/api/dashboard`, { headers: { cookie: await app.login() } })).json();
  assert.deepEqual([json.goal, json.eaten, json.burned, json.remaining], [2300, 400, 100, 1900]);
  assert.deepEqual([json.goal, json.eaten, json.burned], [dash.tag.zielKcal, dash.tag.kcal, dash.tag.aktivitaet]);
  assert.equal(json.protein.goal, dash.tag.zielEiweiss);
  assert.ok(!JSON.stringify(json).includes("geheim"));
});

test("eigene Werte: ohne KI, mit Rückgängig", async () => {
  const { status, json } = await log("Skyr 500g 65 11 4 0");
  assert.equal(status, 200);
  const { id, ...rest } = json.entry;
  assert.deepEqual(rest, { type: "essen", name: "Skyr", grams: 500, kcal: 325, protein: 55, carbs: 20, fat: 0, source: "eigen" });
  assert.equal(json.today.eaten, 725);
  assert.equal(app.fake.ai.requests.length, 0);
  const row = S().Tabelle1.at(-1)!;
  assert.deepEqual(row.slice(0, 1).concat(row.slice(2, 10)), [heute.de, "Skyr", 325, 55, 0, 20, 500, "g", ""]);
  assert.equal(row[11], id);
  const del = await call("DELETE", `/api/widget/log/${id}?tz=Europe/Berlin`);
  assert.deepEqual([del.status, del.json.today.eaten, S().Tabelle1.length], [200, 400, 3]);
  assert.equal((await call("DELETE", `/api/widget/log/${id}`)).status, 404);
});

test("Favorit und früherer Eintrag gehen vor KI, gespeicherter Name bleibt geheim", async () => {
  const a = await log("Natur Skyr 200 g");
  assert.deepEqual([a.json.entry.source, a.json.entry.kcal, a.json.entry.name], ["favorit", 130, "Natur Skyr"]);
  const b = await log("geheime Essen 175g");
  assert.deepEqual([b.json.entry.source, b.json.entry.kcal, b.json.entry.name], ["favorit", 350, "geheime Essen"]);
  assert.equal(app.fake.ai.requests.length, 0);
});

test("KI-Schätzung: korrigiert, summiert, Aufschlüsselung im Sheet", async () => {
  const { json } = await log("Döner");
  assert.deepEqual([json.entry.source, json.entry.grams, json.entry.kcal % 5], ["ki", 295, 0]);
  assert.ok(json.entry.kcal > 660 && json.entry.kcal < 700, String(json.entry.kcal)); // 317 + 292 (corrected from 131) + 76
  assert.ok(!JSON.stringify(json).includes("Fladenbrot"));
  const saved = JSON.parse(String(S().Tabelle1.at(-1)![10]));
  assert.deepEqual([saved.eingabe, saved.korrigiert, saved.bestandteile.length], ["Döner", true, 3]);
  const req = app.fake.ai.requests[0];
  assert.deepEqual([req.model, req.temperature, req.response_format.type], ["gpt-6-luna", 0.1, "json_schema"]);
});

test("KI: bei Schemafehler genau einmal neu, sonst verständlicher Fehler ohne Eintrag", async () => {
  let n = 0;
  app.fake.ai.reply = () => (n++ ? { content: doener } : { content: { quatsch: 1 } });
  assert.equal((await log("Döner")).status, 200);
  assert.equal(n, 2);
  app.fake.ai.requests.length = 0;
  app.fake.ai.reply = () => ({ content: "kein json" });
  const before = S().Tabelle1.length;
  const r = await log("Pizza Funghi");
  assert.deepEqual([r.status, app.fake.ai.requests.length, S().Tabelle1.length], [502, 2, before]);
  assert.match(r.json.error, /nochmal/);
  app.fake.ai.reply = () => ({ content: { ...doener, bestandteile: [] } });
  assert.equal((await log("asdfgh")).status, 422);
});

test("Modell fehlt → gpt-4o, Temperatur nicht erlaubt → ohne", async () => {
  app.fake.ai.reply = (b) => (b.model === "gpt-4o" ? { content: doener } : { status: 404, error: { code: "model_not_found" } });
  assert.equal((await log("Döner")).status, 200);
  assert.deepEqual(app.fake.ai.requests.map((r) => r.model), ["gpt-6-luna", "gpt-4o"]);
  app.fake.ai.reply = (b) => ("temperature" in b ? { status: 400, error: { message: "Unsupported parameter: temperature" } } : { content: doener });
  assert.equal((await log("Falafel")).status, 200);
});

test("Sport: genannte kcal oder Schätzung mit aktuellem Gewicht", async () => {
  const a = await log("Laufband 45 min 420 kcal");
  assert.deepEqual([a.json.entry.type, a.json.entry.name, a.json.entry.kcal, a.json.today.burned, a.json.today.remaining], ["sport", "Laufband 45 min", 420, 520, 2320]);
  assert.equal(app.fake.ai.requests.length, 0);
  app.fake.ai.reply = () => ({ content: "380" });
  const b = await log("45 min Laufband Steigung");
  assert.deepEqual([b.json.entry.kcal, b.json.entry.source], [380, "ki"]);
  assert.match(app.fake.ai.requests[0].messages[1].content, /92\.4 kg/);
  assert.equal((await call("DELETE", `/api/widget/log/${a.json.entry.id}`)).json.today.burned, 480);
  assert.equal(S()["Aktivitäten"].length, 3);
});

test("Gewicht: neu, eigener Eintrag ersetzt, App-Eintrag geschützt", async () => {
  const a = await log("92,1 kg");
  assert.deepEqual([a.json.entry.type, a.json.entry.weight], ["gewicht", 92.1]);
  assert.deepEqual(S().Gewicht.at(-1)!.slice(0, 5), [heute.de, "92.1", "20", "40", "55"]);
  const b = await log("Gewicht 91.8");
  assert.equal(S().Gewicht.length, 3);
  assert.equal(S().Gewicht.at(-1)![1], "91.8");
  // edited in the app: from then on it is no widget entry any more
  const cookie = await app.login();
  assert.deepEqual((await call("POST", "/api/save-gewicht", { gewicht: 91 }, { cookie })).json, { success: true, replaced: true });
  assert.equal((await call("DELETE", `/api/widget/log/${b.json.entry.id}`)).status, 404);
  assert.equal((await log("90 kg")).status, 409);
  assert.equal(S().Gewicht.at(-1)![1], "91");
});

test("Löschen: nur Widget-Einträge, nur von heute", async () => {
  for (const id of ["1", "3", "Frühstück geheim", "%00", crypto.randomUUID()]) assert.ok([400, 404].includes((await call("DELETE", `/api/widget/log/${encodeURIComponent(id)}`)).status));
  const alt = crypto.randomUUID();
  (S() as Record<string, Rows>).Tabelle1.push(["1.1.2026", "12:00", "Alt", 1, 1, 1, 1, 1, "g", "", "", alt]);
  assert.equal((await call("DELETE", `/api/widget/log/${alt}`)).status, 403);
  assert.equal(S().Tabelle1.length, 4);
});

test("Formeln werden nie ausgeführt", async () => {
  for (const t of ['=IMPORTXML("http://x";"//a") 100g 1 1 1 1', "+Skyr 100g 65 11 4 0", "@Skyr 100g 65 11 4 0", "-1+1 Skyr 100g 65 11 4 0", "'=1+1 Skyr 100g 65 11 4 0"]) {
    assert.equal((await log(t)).status, 200, t);
    const name = String(S().Tabelle1.at(-1)![2]);
    assert.ok(!/^[=+\-@']/.test(name) && !name.includes("FORMEL"), name);
  }
});

test("Kantine: leer ohne Plan, sonst Liste und Eintragen", async () => {
  assert.deepEqual((await call("GET", "/api/widget/kantine")).json, { date: heute.iso, dishes: [] });
  // Pacific/Kiritimati has its own cache key only by date, so use a second app for a day with a menu
  const zwei = await startApp(baseSheets());
  try {
    const v = (o: unknown): unknown => Array.isArray(o) ? { arrayValue: { values: o.map(v) } } : typeof o === "string" ? { stringValue: o } : typeof o === "number" ? { doubleValue: o } : { mapValue: { fields: Object.fromEntries(Object.entries(o as object).map(([k, x]) => [k, v(x)])) } };
    const p = (Id: number, Name: string, WeightInGrams: number, KCalPer100: number) => ({ Id, Name, WeightInGrams, NutritionFacts: { KCalPer100, ProteinsPer100: 8, FatsPer100: 5, CarbsPer100: 10 }, Prices: [{ Price: 5 }] });
    zwei.fake.menu = { fields: { Days: v([0, 1, 2, 3, 4, 5, 6].map((WeekDay) => ({ WeekDay, Categories: [{ Name: "Wok", Products: [p(11, "Curry\nReis", 400, 125), p(12, "Salat", 0, 50), p(11, "Curry doppelt", 1, 1)] }] }))) } };
    const list = await (await fetch(`${zwei.url}/api/widget/kantine`)).json();
    assert.deepEqual(list.dishes, [
      { id: "11", name: "Curry | Reis", grams: 400, kcal: 500, protein: 32, carbs: 40, fat: 20 },
      { id: "12", name: "Salat", grams: 100, kcal: 50, protein: 8, carbs: 10, fat: 5 },
    ]);
    const post = (dishId: unknown) => fetch(`${zwei.url}/api/widget/kantine`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dishId }) });
    const r = await (await post("11")).json();
    assert.deepEqual([r.entry.name, r.entry.kcal, r.today.eaten], ["Curry | Reis", 500, 500]);
    assert.equal((await fetch(`${zwei.url}/api/widget/log/${r.entry.id}`, { method: "DELETE" })).status, 200);
    assert.equal((await post("99")).status, 404);
    assert.equal((await post({})).status, 400);
    // the app's own route still answers the same way
    const alt = await (await fetch(`${zwei.url}/api/kantine`, { headers: { cookie: await zwei.login() } })).json();
    assert.deepEqual(alt.dishes[0], { id: 11, category: "Wok", name: "Curry | Reis", kcal: 125, eiweiss: 8, fett: 5, kh: 10, gewicht: 400, preis: 5 });
  } finally { zwei.stop(); }
});

test("Validierung, Methoden, CORS", async () => {
  for (const t of [undefined, 5, "", "   ", "x".repeat(501), { a: 1 }]) assert.equal((await log(t)).status, 400);
  for (const tz of ["Mars/Berlin", "+14:00", "../x", "a".repeat(80)]) assert.equal((await call("GET", `/api/widget/today?tz=${encodeURIComponent(tz)}`)).status, 400, tz);
  assert.equal((await call("POST", "/api/widget/log", "[1]")).status, 400);
  assert.equal((await call("POST", "/api/widget/today", {})).status, 405);
  assert.equal((await call("GET", "/api/widget/log")).status, 405);
  const o = await call("OPTIONS", "/api/widget/log", undefined, { origin: "https://widget.example" });
  assert.deepEqual([o.status, o.headers.get("access-control-allow-origin")], [204, "*"]);
  const chicago = await call("GET", "/api/widget/today?tz=America/Chicago");
  assert.equal(chicago.json.date, nowIn("America/Chicago").iso);
});

test("Tageslimits: 100 Schreibaufrufe, 40 KI, auch parallel", async () => {
  await log("Skyr 100g 65 11 4 0"); // creates the tab if needed
  const fill = (aktion: string, n: number) => Array.from({ length: n }, () => [heute.iso, "x", aktion]);
  S().WidgetLog = [["Tag", "Zeitpunkt", "Aktion"], ...fill("ki", 40)];
  const ki = await log("Unbekanntes Gericht");
  assert.equal(ki.status, 429);
  assert.equal(app.fake.ai.requests.length, 0);
  assert.equal((await log("Skyr 100g 65 11 4 0")).status, 200); // without AI still fine

  S().WidgetLog = [["Tag", "Zeitpunkt", "Aktion"], ...fill("schreiben", 97), ["2020-01-01", "x", "schreiben"]];
  const rows = S().Tabelle1.length;
  const all = await Promise.all(Array.from({ length: 10 }, () => log("Skyr 100g 65 11 4 0", "America/Chicago")));
  assert.equal(all.filter((r) => r.status === 200).length, 3);
  assert.equal(all.filter((r) => r.status === 429).length, 7);
  assert.equal(S().Tabelle1.length, rows + 3);
});

test("App: KI-Suche und Foto liefern das gewohnte Format, Speichern legt die Aufschlüsselung ab", async () => {
  const cookie = await app.login();
  const k = (await call("POST", "/api/track", { text: "Döner" }, { cookie })).json;
  assert.deepEqual(Object.keys(k), ["source", "Kalorien", "Eiweiß", "Fett", "Kohlenhydrate", "menge", "unit", "unitWeight", "aufschluesselung"]);
  assert.deepEqual([k.source, k.menge, k.unit, k.unitWeight], ["gpt", 1, "Portion", 295]);
  assert.equal((await call("POST", "/api/track", { text: "skyr natur" }, { cookie })).json.source, "favoriten");
  const foto = await call("POST", "/api/kalorien-bild", { image: "A".repeat(2_000_000) }, { cookie });
  assert.deepEqual(Object.keys(foto.json), ["name", "kcal", "eiweiss", "kh", "fett", "menge", "aufschluesselung"]);
  const save = await call("POST", "/api/save", { name: "Döner", kcal: 680, eiweiss: 40, fett: 30, kh: 60, menge: 1, unit: "Portion", unitWeight: 295, aufschluesselung: k.aufschluesselung }, { cookie });
  assert.deepEqual(save.json, { success: true });
  assert.equal(JSON.parse(String(S().Tabelle1.at(-1)![10])).gericht, "Döner");
  assert.equal(S().Tabelle1.at(-1)![11], undefined);
  await call("POST", "/api/save", { name: "Apfel", kcal: 90, eiweiss: 0, fett: 0, kh: 20, menge: 170, unit: "g" }, { cookie });
  assert.equal(S().Tabelle1.at(-1)!.length, 10);
});
