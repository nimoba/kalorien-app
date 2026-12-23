// Turns one line of widget text into a weight, sport or food entry. Pure functions, no I/O.

export type Parsed =
  | { type: "gewicht"; kg: number }
  | { type: "sport"; name: string; kcal: number | null }
  | { type: "eigen"; name: string; grams: number; unit: "g" | "ml"; per100: { kcal: number; protein: number; carbs: number; fat: number } }
  | { type: "essen"; text: string; name: string; grams: number | null; unit: "g" | "ml"; count: number | null }
  | { type: "fehler"; error: string };

export const MAX_TEXT = 500;

const NUM = String.raw`\d+(?:[.,]\d+)?`;
const END = String.raw`(?![\p{L}\d])`;
const START = String.raw`(?<![\p{L}\d.,])`;
export const toNumber = (s: string) => Number(s.replace(",", "."));

/** One line of plain text: no control characters, and never something a sheet could read as a formula. */
export function cleanText(v: string): string {
  return v
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[=+\-@'\s]+/, "");
}

const GEWICHT = new RegExp(String.raw`^((?:mein\s+)?(?:körper)?gewicht|ich\s+wiege|wiege|waage)?\s*(?:heute|jetzt|aktuell)?\s*:?\s*(${NUM})\s*(kg|kilo)?\s*(?:heute|gewicht)?[.!]?$`, "iu");

// Whole words
const SPORT_WORT = new RegExp(START + String.raw`(?:laufband|laufen|gelaufen|lauf|joggen|gejoggt|jogging|walken|walking|gehen|gegangen|spazieren|spaziergang|spazieren\s?gehen|wandern|wanderung|gewandert|rad|fahrrad|rennrad|radfahren|radeln|fahrradfahren|radtour|mountainbike|schwimmen|geschwommen|kraftsport|krafttraining|krafttr\.?|hanteltraining|beintraining|oberkörpertraining|ganzkörpertraining|rückentraining|training|trainiert|workout|gym|fitnessstudio|crossfit|hiit|tabata|zirkeltraining|crosstrainer|ellipsentrainer|stepper|ergometer|spinning|rudern|rudergerät|yoga|pilates|dehnen|stretching|tanzen|zumba|boxen|kickboxen|karate|judo|fußball|fussball|handball|basketball|volleyball|tennis|tischtennis|badminton|squash|padel|golf|klettern|bouldern|skifahren|ski|langlauf|snowboard|eislaufen|inliner|inlineskaten|seilspringen|liegestütze|liegestützen|kniebeugen|klimmzüge|schritte|sport)` + END, "iu");
const DAUER = new RegExp(START + String.raw`${NUM}\s*(?:minuten|minute|min|mins|stunden|stunde|std|h)\.?` + END, "iu");
const STRECKE = new RegExp(START + String.raw`(?:${NUM}\s*km|\d[\d.]*\s*schritte)` + END, "iu");
const KCAL = new RegExp(START + String.raw`(\d{1,2}\.\d{3}|${NUM})\s*(?:kcal|kalorien|cal)` + END, "iu");
const ESSEN_TROTZ_DAUER = /minuten[\s-]*(terrine|steak|reis|nudeln|suppe)/iu;

const MENGE = new RegExp(START + String.raw`(?:(\d{1,2})\s*[x×]\s*)?(${NUM})\s*(kg|gramm|gr|g|ml|liter|l)\.?` + END, "iu");
const ANZAHL = new RegExp(String.raw`^(${NUM})\s*(?:x|×|stück|stk\.?|portion(?:en)?)?\s+(?=\p{L})`, "iu");

const LABEL = String.raw`kcal|kalorien|cal|protein|eiweiß|eiweiss|kohlenhydrate|carbs|kh|fett|fat|p|e|k|c|f`;
// One whitespace-separated piece of a value list: "65", "65kcal", "11gP", "P11", "KH:4", "Protein", "g"
const WERT_STUECK = new RegExp(String.raw`^(?:(${LABEL})[:=]?)?(${NUM})?(g)?(${LABEL})?$`, "iu");

type Key = "kcal" | "protein" | "carbs" | "fat";
const ORDER: Key[] = ["kcal", "protein", "carbs", "fat"];
function labelKey(l: string): Key {
  const s = l.toLowerCase();
  if (/^(kcal|kalorien|cal)$/.test(s)) return "kcal";
  if (/^(protein|eiwei(ß|ss)|p|e)$/.test(s)) return "protein";
  if (/^(fett|fat|f)$/.test(s)) return "fat";
  return "carbs";
}

interface Values { front: string; count: number; per100: Record<Key, number> | null }

/**
 * Splits a run of nutrition values off the end of the text. Works word by word instead of with one
 * big expression, so hostile input cannot make it slow. Exactly four values are needed, either
 * labelled in any order or plain as kcal / protein / carbs / fat.
 */
function splitValues(s: string): Values {
  const words = s.replace(/[/|;()]/g, " ").replace(/,(?=\s|$)/g, " ").split(/\s+/).filter(Boolean);
  let start = words.length;
  while (start > 0) {
    const m = WERT_STUECK.exec(words[start - 1]);
    if (!m) break;
    start--;
  }
  const hits: { value: number; label?: string }[] = [];
  const run = words.slice(start);
  // Separate label words follow their numbers ("65 kcal 11 P") if the run ends with one, else they precede them
  const labelsFollow = run.length > 0 && WERT_STUECK.exec(run[run.length - 1])![2] === undefined;
  let pending: string | undefined;
  for (const w of run) {
    const [, before, value, , after] = WERT_STUECK.exec(w)!;
    if (value === undefined) {
      const label = before ?? after;
      if (!label) continue; // a lone "g"
      const last = hits[hits.length - 1];
      if (!labelsFollow) pending = label;
      else if (last && !last.label) last.label = label;
    } else {
      hits.push({ value: toNumber(value), label: before ?? after ?? pending });
      pending = undefined;
    }
  }
  const out: Partial<Record<Key, number>> = {};
  if (hits.length === 4) hits.forEach((h, i) => { const k = h.label ? labelKey(h.label) : ORDER[i]; out[k] ??= h.value; });
  const complete = ORDER.every((k) => out[k] !== undefined);
  return { front: words.slice(0, start).join(" "), count: hits.length, per100: complete ? (out as Record<Key, number>) : null };
}

export function parseWidgetText(input: string): Parsed {
  const text = cleanText(input);
  if (!text) return { type: "fehler", error: "Text fehlt" };
  if (text.length > MAX_TEXT) return { type: "fehler", error: `Text ist zu lang (max. ${MAX_TEXT} Zeichen)` };
  if (!/\p{L}/u.test(text)) return { type: "fehler", error: "Bitte dazuschreiben, was es ist, z. B. „92,4 kg“ oder „Skyr 500 g“" };

  // Weight: only if the whole line is a weight
  const g = GEWICHT.exec(text);
  if (g && (g[1] || g[3])) {
    const kg = toNumber(g[2]);
    if (kg >= 30 && kg <= 300) return { type: "gewicht", kg: Math.round(kg * 10) / 10 };
    return { type: "fehler", error: "Gewicht muss zwischen 30 und 300 kg liegen" };
  }

  const menge = MENGE.exec(text);

  // Sport: a sport word at the start or together with duration/distance, or just a duration without grams
  if (!menge && !ESSEN_TROTZ_DAUER.test(text)) {
    const wort = SPORT_WORT.exec(text);
    const umfang = DAUER.test(text) || STRECKE.test(text);
    if (wort ? wort.index === 0 || umfang : DAUER.test(text)) {
      const k = KCAL.exec(text);
      const kcal = k ? Number(/^\d{1,2}\.\d{3}$/.test(k[1]) ? k[1].replace(".", "") : k[1].replace(",", ".")) : null;
      if (kcal !== null && !(kcal >= 1 && kcal <= 5000)) return { type: "fehler", error: "kcal müssen zwischen 1 und 5000 liegen" };
      const name = cleanText(k ? text.replace(k[0], " ").replace(/\s+/g, " ").replace(/[\s,;:(=-]+$/, "") : text);
      return { type: "sport", name: name || "Sport", kcal: kcal === null ? null : Math.round(kcal) };
    }
  }

  if (menge) {
    const u = menge[3].toLowerCase();
    const faktor = u === "kg" || u === "l" || u === "liter" ? 1000 : 1;
    const grams = Number(menge[1] || 1) * toNumber(menge[2]) * faktor;
    const unit = ["ml", "l", "liter"].includes(u) ? "ml" : "g";
    if (!(grams >= 1 && grams <= 5000)) return { type: "fehler", error: "Menge muss zwischen 1 und 5000 g liegen" };

    const vorne = text.slice(0, menge.index).trim();
    const hinten = text.slice(menge.index + menge[0].length).trim().replace(/^[\s),;:|/.-]+/, "");
    const clean = (s: string) => cleanText(s.replace(/[\s,;:(/|-]+$/, "").replace(/^[\s,;:)/|-]+/, ""));

    // Own values: "Skyr 500g 65 11 4 0" or "500 g Skyr 65 11 4 0"
    const v = splitValues(hinten);
    if (v.count >= 3 || (v.count > 0 && !v.front && vorne)) {
      const name = clean(`${vorne} ${v.front}`);
      if (!/\p{L}/u.test(name)) return { type: "fehler", error: "Name des Lebensmittels fehlt" };
      if (!v.per100) return { type: "fehler", error: "Bitte vier Werte pro 100 g angeben: kcal, Protein, Kohlenhydrate, Fett" };
      const { kcal, protein, carbs, fat } = v.per100;
      if (kcal > 900 || protein + carbs + fat > 105) return { type: "fehler", error: "Nährwerte pro 100 g sind nicht möglich" };
      return { type: "eigen", name, grams, unit, per100: v.per100 };
    }

    const name = clean(`${vorne} ${hinten}`);
    if (!/\p{L}/u.test(name)) return { type: "fehler", error: "Name des Lebensmittels fehlt" };
    // An amount in the middle ("Nudeln mit 50 g Pesto") belongs to an ingredient, not to the dish
    const amRand = (!vorne || !hinten) && !/(^|\s)(mit|und|plus)$|[+,]$/i.test(vorne) && !MENGE.test(hinten);
    return { type: "essen", text, name: amRand ? name : text, grams: amRand ? grams : null, unit, count: null };
  }

  const n = ANZAHL.exec(text);
  const count = n ? toNumber(n[1]) : null;
  return { type: "essen", text, name: n ? cleanText(text.slice(n[0].length)) : text, grams: null, unit: "g", count: count && count <= 50 ? count : null };
}
