// Daily limits across all widget routes. Serverless instances share no memory, so the counter is the
// tab "WidgetLog": one row per counted call. The day is always Berlin time, so tz cannot reset it.
import type { sheets_v4 } from "googleapis";
import { SHEET_ID, ensureColumns } from "../sheets";
import { nowIn } from "../date";
import { HttpError } from "./http";

const TAB = "WidgetLog";
export const LIMITS = { schreiben: 100, ki: 40 } as const;
export type Aktion = keyof typeof LIMITS;

async function readLog(sheets: sheets_v4.Sheets): Promise<unknown[][]> {
  return (await sheets.spreadsheets.values.get({ spreadsheetId: SHEET_ID(), range: `${TAB}!A:C` })).data.values || [];
}

function tooMany(aktion: Aktion): HttpError {
  return new HttpError(429, aktion === "ki" ? `Tageslimit von ${LIMITS.ki} KI-Schätzungen erreicht` : `Tageslimit von ${LIMITS.schreiben} Einträgen erreicht`);
}

/** Counts one call or throws 429. */
export async function countCall(sheets: sheets_v4.Sheets, aktion: Aktion): Promise<void> {
  await ensureColumns(sheets, TAB, 0, ["Tag", "Zeitpunkt", "Aktion"]);
  const day = nowIn("Europe/Berlin").iso;
  const mine = (r: unknown[]) => r[0] === day && r[2] === aktion;
  const limit = LIMITS[aktion];

  const used = (await readLog(sheets)).filter(mine).length;
  if (used >= limit) throw tooMany(aktion); // rejected calls write nothing, so a flood cannot grow the sheet

  const res = await sheets.spreadsheets.values.append({
    spreadsheetId: SHEET_ID(), range: `${TAB}!A:C`, valueInputOption: "RAW", insertDataOption: "INSERT_ROWS",
    requestBody: { values: [[day, new Date().toISOString(), aktion]] },
  });

  // Parallel calls may have passed the check together: near the limit, the position in the log decides
  if (used >= limit - 25) {
    const row = Number(/![A-Z]+(\d+)/.exec(res.data.updates?.updatedRange ?? "")?.[1]);
    const before = (await readLog(sheets)).slice(0, row - 1).filter(mine).length;
    if (!(before < limit)) throw tooMany(aktion);
  }
}
