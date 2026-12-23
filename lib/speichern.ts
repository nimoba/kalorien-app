// Writes food, sport and weight entries. Shared by the app's own routes and the widget routes.
import type { sheets_v4 } from "googleapis";
import { SHEET_ID, deleteRow, ensureColumns } from "./sheets";
import { normalizeDE, todayDE } from "./date";
import { markHabitToday } from "./habits";

/** Column with the widget id (0-based). Only entries made by a widget have one. */
export const ID_COLUMN = { Tabelle1: 11, "Aktivitäten": 4, Gewicht: 5 } as const;
export type Tab = keyof typeof ID_COLUMN;
const ID_HEADER = "Widget_ID";

const append = (sheets: sheets_v4.Sheets, range: string, row: (string | number)[]) =>
  sheets.spreadsheets.values.append({ spreadsheetId: SHEET_ID(), range, valueInputOption: "USER_ENTERED", requestBody: { values: [row] } });

/** Forces a cell to stay plain text. Sheets does not store the apostrophe as part of the value. */
export const asText = (s: string) => `'${s}`;

export interface FoodInput {
  day: string; time: string; name: string;
  kcal: number; eiweiss: number; fett: number; kh: number;
  menge: number | ""; unit: string; unitWeight: number | "";
  /** Component breakdown of an AI estimate as JSON, column K, never shown in the app */
  aufschluesselung?: string;
  id?: string;
}

export async function saveFood(sheets: sheets_v4.Sheets, f: FoodInput): Promise<void> {
  const row: (string | number)[] = [f.day, f.time, f.name, f.kcal, f.eiweiss, f.fett, f.kh, f.menge, f.unit, f.unitWeight];
  const extra = f.aufschluesselung || f.id;
  const ready = extra && await ensureColumns(sheets, "Tabelle1", 10, ["KI_Aufschlüsselung", ID_HEADER]).then(() => true, (err) => {
    if (f.id) throw err; // without its id a widget entry could not be undone
    console.error("Aufschlüsselung nicht gespeichert:", err); // must not cost the user the entry
    return false;
  });
  if (ready) {
    row.push(f.aufschluesselung ? asText(f.aufschluesselung) : "");
    if (f.id) row.push(f.id);
  }
  await append(sheets, "Tabelle1!A:J", row);
  if (normalizeDE(f.day) === normalizeDE(todayDE())) await markHabitToday(true, false);
}

export async function saveSport(sheets: sheets_v4.Sheets, s: { day: string; time: string; name: string; kcal: number; id?: string }): Promise<void> {
  if (s.id) await ensureColumns(sheets, "Aktivitäten", ID_COLUMN["Aktivitäten"], [ID_HEADER]);
  await append(sheets, "Aktivitäten!A:D", [s.day, s.name, s.kcal, s.time, ...(s.id ? [s.id] : [])]);
}

export interface WeightInput { day: string; gewicht: string; fett?: string; muskel?: string; wasser?: string }

/**
 * One row per day. The app replaces an existing entry of that day. A widget (id set) only replaces its
 * own entry and never touches one made in the app: then nothing is written and "app-eintrag" is returned.
 * Body values left empty are taken over from the last entry.
 */
export async function saveWeight(sheets: sheets_v4.Sheets, w: WeightInput, id?: string): Promise<"neu" | "ersetzt" | "app-eintrag"> {
  const rows = (await sheets.spreadsheets.values.get({ spreadsheetId: SHEET_ID(), range: "Gewicht!A:Z" })).data.values || [];
  const last = rows.length > 1 ? rows[rows.length - 1] : undefined;
  const existing = rows.findIndex((r, i) => i > 0 && r[0] && normalizeDE(String(r[0])) === normalizeDE(w.day));
  const existingId = existing >= 0 ? String(rows[existing][ID_COLUMN.Gewicht] ?? "") : "";
  const row = [w.day, w.gewicht, w.fett || last?.[2] || "", w.muskel || last?.[3] || "", w.wasser || last?.[4] || ""];

  if (id) {
    if (existing >= 0 && !existingId) return "app-eintrag";
    await ensureColumns(sheets, "Gewicht", ID_COLUMN.Gewicht, [ID_HEADER]);
    await append(sheets, "Gewicht!A:E", [...row, id]);
    if (existing >= 0) await deleteRow(sheets, "Gewicht", existing + 1);
  } else if (existing >= 0) {
    // Once edited in the app, the entry no longer belongs to the widget
    await sheets.spreadsheets.values.update({
      spreadsheetId: SHEET_ID(), range: `Gewicht!A${existing + 1}:${existingId ? "F" : "E"}${existing + 1}`,
      valueInputOption: "USER_ENTERED", requestBody: { values: [existingId ? [...row, ""] : row] },
    });
  } else {
    await append(sheets, "Gewicht!A:E", row);
  }
  if (normalizeDE(w.day) === normalizeDE(todayDE())) await markHabitToday(false, true);
  return existing >= 0 ? "ersetzt" : "neu";
}
