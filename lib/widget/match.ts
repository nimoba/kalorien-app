// Fuzzy lookup of a typed food name in favourites and earlier entries.
import type { FavoritItem } from "../../types/favorit";
import type { FoodEntry } from "../tracking";

export interface Match {
  grams: number | null;
  kcal: number; protein: number; carbs: number; fat: number;
  menge: number | null;
  unit: "g" | "ml" | "Stück" | "Portion" | null;
  unitWeight: number | null;
}

const STOP = new Set(["mit", "und", "von", "vom", "der", "die", "das", "ein", "eine", "einen", "in", "im", "auf", "aus", "zu", "zum", "etwas", "gramm", "g", "ml"]);
// Words that change the nutrition values: both names must agree on them
const WICHTIG = /^(light|zero|vegan|vegetarisch|mager|fettarm|fettfrei|vollfett|protein|high|low|ohne|zuckerfrei|klein|kleine|kleiner|gross|grosse|grosser|halb|halbe|halber|doppelt|doppelte|xl|xxl|\d.*)$/;

export function tokens(s: string): string[] {
  const t = s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/\p{M}/gu, "").split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));
  return [...new Set(t)];
}

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

const stem = (w: string) => (w === "eier" ? "ei" : w.length > 4 ? w.replace(/(en|er|n|e|s)$/, "") : w);

function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (WICHTIG.test(a) || WICHTIG.test(b)) return false;
  if (stem(a) === stem(b)) return true;
  const len = Math.min(a.length, b.length);
  if (len < 5 || a[0] !== b[0]) return false;
  return distance(a, b) <= (len >= 10 ? 2 : 1);
}

/** 0..1, 1 = same words. Word order, umlauts, plural and small typos do not matter. */
export function similarity(a: string, b: string): number {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.length || !y.length) return 0;
  const rest = [...y];
  const unmatched: string[] = [];
  let hits = 0;
  for (const w of x) {
    const i = rest.findIndex((r) => sameWord(w, r));
    if (i >= 0) { rest.splice(i, 1); hits++; } else unmatched.push(w);
  }
  if ([...unmatched, ...rest].some((w) => WICHTIG.test(w))) return 0;
  return (2 * hits) / (x.length + y.length);
}

const MIN = 0.85;

function best<T>(name: string, items: T[], nameOf: (t: T) => string): T | null {
  let top: T | null = null;
  let score = 0;
  for (const it of items) {
    const s = similarity(name, nameOf(it));
    if (s > score) { score = s; top = it; }
  }
  return score >= MIN ? top : null;
}

const gramsOf = (e: { menge: number | null; unit: string | null; unitWeight: number | null }): number | null => {
  if (e.menge === null || !e.unit) return null;
  if (e.unit === "g" || e.unit === "ml") return e.menge;
  return e.unitWeight ? e.menge * e.unitWeight : null;
};

export function findKnownFood(q: { name: string; grams: number | null; count: number | null }, favoriten: FavoritItem[], food: FoodEntry[]): Match | null {
  const fav = best(q.name, favoriten, (f) => f.name);
  // Newest first, so the latest entry wins among equals
  const entry = best(q.name, [...food].reverse().filter((e) => e.kcal > 0), (e) => e.name);
  const usual = entry ? gramsOf(entry) : null;

  if (fav) {
    const piece = fav.unit === "Stück" || fav.unit === "Portion";
    const scale = (grams: number, menge: number, unit: Match["unit"], unitWeight: number | null): Match => {
      const f = grams / 100;
      return { grams, kcal: fav.kcal * f, protein: fav.eiweiss * f, carbs: fav.kh * f, fat: fav.fett * f, menge, unit, unitWeight };
    };
    if (q.grams) return scale(q.grams, q.grams, fav.unit === "ml" ? "ml" : "g", null);
    if (piece && fav.unitWeight) return scale(fav.unitWeight * (q.count ?? 1), q.count ?? 1, fav.unit, fav.unitWeight);
    if (!piece && (q.count ?? 1) === 1) {
      const g = usual && similarity(entry!.name, fav.name) >= MIN ? usual : 100; // 100 is the app's default for favourites
      return scale(g, g, fav.unit, null);
    }
  }

  if (entry) {
    const totals = (f: number) => ({ kcal: entry.kcal * f, protein: entry.eiweiss * f, carbs: entry.kh * f, fat: entry.fett * f });
    if (q.grams) return usual ? { grams: q.grams, ...totals(q.grams / usual), menge: q.grams, unit: entry.unit === "ml" ? "ml" : "g", unitWeight: null } : null;
    if (q.count !== null && entry.unitWeight && entry.menge && usual) {
      return { grams: entry.unitWeight * q.count, ...totals(q.count / entry.menge), menge: q.count, unit: entry.unit, unitWeight: entry.unitWeight };
    }
    if ((q.count ?? 1) === 1) return { grams: usual, ...totals(1), menge: entry.menge, unit: entry.unit, unitWeight: entry.unitWeight };
  }
  return null;
}
