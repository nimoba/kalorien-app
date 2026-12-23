// What the widget routes do. They only ever return today's totals and the entry just made.
import { randomUUID } from "crypto";
import type { sheets_v4 } from "googleapis";
import { SHEET_ID, deleteRow, getSheets } from "../sheets";
import { normalizeDE, nowIn } from "../date";
import { parseFavoriten } from "../favoriten";
import { KeinPlanError, loadKantine, type Dish as KantineDish } from "../kantine";
import { SchaetzungError, schaetzeText } from "../schaetzung";
import { ID_COLUMN, asText, saveFood, saveSport, saveWeight, type Tab } from "../speichern";
import { schaetzeSportKcal } from "../sport";
import { parseTracking, summarizeDay, type TrackingData } from "../tracking";
import type { FavoritItem } from "../../types/favorit";
import { HttpError } from "./http";
import { countCall } from "./limits";
import { findKnownFood } from "./match";
import { MAX_TEXT, parseWidgetText } from "./parse";

export interface Today {
  date: string; goal: number; eaten: number; burned: number; remaining: number;
  protein: { eaten: number; goal: number }; carbs: { eaten: number; goal: number }; fat: { eaten: number; goal: number };
}

export interface Entry {
  id: string;
  type: "essen" | "sport" | "gewicht";
  name: string;
  grams: number | null;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  /** Only for type "gewicht" */
  weight?: number;
  source: "eigen" | "favorit" | "ki";
}

export interface Dish { id: string; name: string; grams: number; kcal: number; protein: number; carbs: number; fat: number }

const r0 = Math.round;
const r1 = (v: number) => Math.round(v * 10) / 10;

async function load(sheets: sheets_v4.Sheets): Promise<{ data: TrackingData; favoriten: FavoritItem[] }> {
  const res = await sheets.spreadsheets.values.batchGet({
    spreadsheetId: SHEET_ID(), ranges: ["Ziele!A2:G2", "Tabelle1!A:J", "Aktivitäten!A:D", "Gewicht!A:E", "Favoriten!A2:G"],
  });
  const v = (res.data.valueRanges || []).map((r) => r.values);
  return { data: parseTracking(v[0], v[1], v[2], v[3]), favoriten: parseFavoriten(v[4] || []) };
}

/** Same numbers as the start page (KcalHero, MacroRow). remaining is negative when over the goal. */
export function toToday(data: TrackingData, day: { de: string; iso: string }): Today {
  const t = summarizeDay(data, day.de);
  return {
    date: day.iso,
    goal: r0(t.zielKcal), eaten: r0(t.kcal), burned: r0(t.aktivitaet), remaining: r0(t.zielKcal - t.kcal),
    protein: { eaten: r0(t.eiweiss), goal: t.zielEiweiss },
    carbs: { eaten: r0(t.kh), goal: t.zielKh },
    fat: { eaten: r0(t.fett), goal: t.zielFett },
  };
}

// Short cache, so a flood of reads cannot use up the Google Sheets quota the app itself needs
let cache: { at: number; data: Promise<TrackingData> } | null = null;
const CACHE_MS = 10_000;

export async function getToday(tz: string): Promise<Today> {
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    const data = load(getSheets(true)).then((l) => l.data);
    cache = { at: Date.now(), data };
    data.catch(() => { cache = null; });
  }
  return toToday(await cache.data, nowIn(tz));
}

interface FoodValues {
  name: string; grams: number | null; kcal: number; protein: number; carbs: number; fat: number;
  menge: number | null; unit: string | null; unitWeight: number | null; aufschluesselung?: string;
}

async function bookFood(sheets: sheets_v4.Sheets, data: TrackingData, tz: string, f: FoodValues, source: Entry["source"]) {
  const id = randomUUID();
  const day = nowIn(tz);
  const v = { kcal: r0(f.kcal), eiweiss: r1(f.protein), fett: r1(f.fat), kh: r1(f.carbs) };
  await saveFood(sheets, {
    day: day.de, time: day.time, name: asText(f.name), ...v,
    menge: f.menge === null ? "" : r1(f.menge), unit: f.unit ?? "", unitWeight: f.unitWeight ?? "", aufschluesselung: f.aufschluesselung, id,
  });
  data.food.push({ row: 0, datum: day.de, zeit: day.time, name: f.name, ...v, menge: null, unit: null, unitWeight: null });
  cache = null;
  const entry: Entry = { id, type: "essen", name: f.name, grams: f.grams === null ? null : r1(f.grams), kcal: v.kcal, protein: v.eiweiss, carbs: v.kh, fat: v.fett, source };
  return { entry, today: toToday(data, day) };
}

export async function logText(text: unknown, tz: string): Promise<{ entry: Entry; today: Today }> {
  if (typeof text !== "string") throw new HttpError(400, "Text fehlt");
  if (text.length > MAX_TEXT) throw new HttpError(400, `Text ist zu lang (max. ${MAX_TEXT} Zeichen)`);
  const p = parseWidgetText(text);
  if (p.type === "fehler") throw new HttpError(400, p.error);

  const sheets = getSheets();
  await countCall(sheets, "schreiben");
  const { data, favoriten } = await load(sheets);

  if (p.type === "gewicht") {
    const id = randomUUID();
    const day = nowIn(tz);
    const result = await saveWeight(sheets, { day: day.de, gewicht: String(p.kg) }, id);
    if (result === "app-eintrag") throw new HttpError(409, "Für heute gibt es schon ein Gewicht aus der App. Ändern geht nur dort.");
    cache = null;
    const entry: Entry = { id, type: "gewicht", name: `${String(p.kg).replace(".", ",")} kg`, grams: null, kcal: null, protein: null, carbs: null, fat: null, weight: p.kg, source: "eigen" };
    return { entry, today: toToday(data, day) };
  }

  if (p.type === "sport") {
    let kcal = p.kcal;
    if (kcal === null) {
      const gewicht = data.weights[data.weights.length - 1]?.gewicht;
      if (!gewicht) throw new HttpError(422, "Kein Gewicht hinterlegt. Bitte zuerst das Gewicht eintragen oder kcal dazuschreiben.");
      await countCall(sheets, "ki");
      kcal = await schaetzeSportKcal(p.name, gewicht).catch(() => null);
      if (!kcal || kcal < 0 || kcal > 5000) throw new HttpError(502, "Sport konnte nicht geschätzt werden. Tipp: kcal dazuschreiben.");
      kcal = r0(kcal);
    }
    const id = randomUUID();
    const day = nowIn(tz);
    await saveSport(sheets, { day: day.de, time: day.time, name: asText(p.name), kcal, id });
    cache = null;
    data.activities.push({ row: 0, datum: day.de, zeit: day.time, name: p.name, kcal });
    const entry: Entry = { id, type: "sport", name: p.name, grams: null, kcal, protein: null, carbs: null, fat: null, source: p.kcal === null ? "ki" : "eigen" };
    return { entry, today: toToday(data, day) };
  }

  if (p.type === "eigen") {
    const f = p.grams / 100;
    return bookFood(sheets, data, tz, {
      name: p.name, grams: p.grams, menge: p.grams, unit: p.unit, unitWeight: null,
      kcal: p.per100.kcal * f, protein: p.per100.protein * f, carbs: p.per100.carbs * f, fat: p.per100.fat * f,
    }, "eigen");
  }

  // The reply uses the typed name, not the stored one, so nobody can read out favourites or history
  const known = findKnownFood(p, favoriten, data.food);
  if (known) return bookFood(sheets, data, tz, { ...known, name: p.name }, "favorit");

  await countCall(sheets, "ki");
  try {
    const s = await schaetzeText(p.text);
    return await bookFood(sheets, data, tz, {
      name: p.name, grams: s.gramm, kcal: s.gesamt.kcal, protein: s.gesamt.eiweiss, carbs: s.gesamt.kh, fat: s.gesamt.fett,
      menge: s.menge, unit: s.unit, unitWeight: s.unitWeight ?? null, aufschluesselung: s.aufschluesselung,
    }, "ki");
  } catch (err) {
    if (err instanceof SchaetzungError) throw new HttpError(err.status, err.message);
    throw err;
  }
}

/** Deletes an entry made by a widget, only on the day it was made for. */
export async function undo(id: unknown, tz: string): Promise<{ today: Today }> {
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw new HttpError(400, "Ungültige ID");
  const sheets = getSheets();
  const tabs = Object.keys(ID_COLUMN) as Tab[];
  const res = await sheets.spreadsheets.values.batchGet({ spreadsheetId: SHEET_ID(), ranges: tabs.map((t) => `${t}!A:Z`) });
  const day = nowIn(tz);
  for (const [i, tab] of tabs.entries()) {
    const rows = res.data.valueRanges?.[i]?.values || [];
    const idx = rows.findIndex((r, n) => n > 0 && r[ID_COLUMN[tab]] === id);
    if (idx < 0) continue;
    if (normalizeDE(String(rows[idx][0])) !== day.de) throw new HttpError(403, "Nur Einträge von heute können gelöscht werden");
    await countCall(sheets, "schreiben");
    await deleteRow(sheets, tab, idx + 1);
    cache = null;
    return { today: toToday((await load(sheets)).data, day) };
  }
  throw new HttpError(404, "Eintrag nicht gefunden");
}

let noMenu: { date: string; at: number } | null = null;

export async function getKantine(tz: string): Promise<{ date: string; dishes: Dish[] }> {
  const { iso } = nowIn(tz);
  if (noMenu?.date === iso && Date.now() - noMenu.at < 600_000) return { date: iso, dishes: [] };
  let raw: KantineDish[];
  try {
    raw = (await loadKantine(iso)).dishes;
  } catch (err) {
    if (!(err instanceof KeinPlanError)) {
      console.error("Kantine nicht erreichbar:", err);
      throw new HttpError(502, "Kantinenplan ist gerade nicht erreichbar");
    }
    noMenu = { date: iso, at: Date.now() };
    raw = [];
  }
  const seen = new Set<string>();
  const dishes: Dish[] = [];
  for (const d of raw) {
    if (!(d.kcal > 0 || d.eiweiss > 0 || d.fett > 0 || d.kh > 0)) continue; // nothing to book, the app refuses these too
    const id = String(d.id || d.name).slice(0, 60);
    if (seen.has(id) || dishes.length >= 40) continue;
    seen.add(id);
    const grams = d.gewicht > 0 ? d.gewicht : 100; // same default as in the app
    const f = grams / 100;
    dishes.push({ id, name: d.name.slice(0, 160), grams, kcal: r0(d.kcal * f), protein: r1(d.eiweiss * f), carbs: r1(d.kh * f), fat: r1(d.fett * f) });
  }
  return { date: iso, dishes };
}

export async function logKantine(dishId: unknown, tz: string): Promise<{ entry: Entry; today: Today }> {
  if ((typeof dishId !== "string" && typeof dishId !== "number") || !String(dishId) || String(dishId).length > 60) throw new HttpError(400, "dishId fehlt");
  const dish = (await getKantine(tz)).dishes.find((d) => d.id === String(dishId));
  if (!dish) throw new HttpError(404, "Gericht steht heute nicht auf dem Plan");
  const sheets = getSheets();
  await countCall(sheets, "schreiben");
  const { data } = await load(sheets);
  return bookFood(sheets, data, tz, { ...dish, menge: dish.grams, unit: "g", unitWeight: null }, "eigen");
}
