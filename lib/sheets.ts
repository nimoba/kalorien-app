import { google, sheets_v4 } from "googleapis";

export function getSheets(readonly = false): sheets_v4.Sheets {
  const auth = new google.auth.GoogleAuth({
    credentials: JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || ""),
    scopes: [readonly ? "https://www.googleapis.com/auth/spreadsheets.readonly" : "https://www.googleapis.com/auth/spreadsheets"],
  });
  return google.sheets({ version: "v4", auth });
}

export const SHEET_ID = () => process.env.GOOGLE_SHEET_ID || "";

let sheetGidCache: Record<string, number> | null = null;

/** Resolves a sheet title (e.g. "Tabelle1") to its numeric sheetId (gid). */
export async function getSheetGid(sheets: sheets_v4.Sheets, title: string): Promise<number> {
  if (sheetGidCache && sheetGidCache[title] !== undefined) return sheetGidCache[title];
  const meta = await sheets.spreadsheets.get({ spreadsheetId: SHEET_ID(), fields: "sheets.properties" });
  const map: Record<string, number> = {};
  for (const s of meta.data.sheets || []) {
    if (s.properties?.title && s.properties.sheetId !== undefined && s.properties.sheetId !== null) {
      map[s.properties.title] = s.properties.sheetId;
    }
  }
  sheetGidCache = map;
  if (map[title] === undefined) throw new Error(`Sheet "${title}" nicht gefunden`);
  return map[title];
}

/** Deletes a single 1-based row from the given sheet. */
export async function deleteRow(sheets: sheets_v4.Sheets, title: string, rowNumber: number) {
  const gid = await getSheetGid(sheets, title);
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SHEET_ID(),
    requestBody: {
      requests: [{
        deleteDimension: {
          range: { sheetId: gid, dimension: "ROWS", startIndex: rowNumber - 1, endIndex: rowNumber },
        },
      }],
    },
  });
}

export function num(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const n = parseFloat(v.replace(",", "."));
    return isNaN(n) ? 0 : n;
  }
  return 0;
}

const checkedTabs = new Set<string>();

/**
 * Makes sure a tab has the given columns (it is created if missing) and labels them in row 1
 * where the header is still empty. Existing headers are never changed.
 */
export async function ensureColumns(sheets: sheets_v4.Sheets, title: string, firstColumn: number, headers: string[]): Promise<void> {
  const key = `${title}:${firstColumn}`;
  if (checkedTabs.has(key)) return;
  const spreadsheetId = SHEET_ID();
  const needed = firstColumn + headers.length;
  const load = async () => (await sheets.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" })).data.sheets?.find((s) => s.properties?.title === title)?.properties;

  let tab = await load();
  if (!tab) {
    // Two calls can race here; the second one fails and simply finds the tab
    await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests: [{ addSheet: { properties: { title } } }] } }).catch(() => {});
    tab = await load();
    if (!tab) throw new Error(`Tab "${title}" konnte nicht angelegt werden`);
  }
  const missing = needed - (tab.gridProperties?.columnCount ?? 26);
  if (missing > 0) {
    await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests: [{ appendDimension: { sheetId: tab.sheetId, dimension: "COLUMNS", length: missing } }] } });
  }
  const col = (i: number) => String.fromCharCode(65 + i);
  const current = (await sheets.spreadsheets.values.get({ spreadsheetId, range: `${title}!${col(firstColumn)}1:${col(needed - 1)}1` })).data.values?.[0] || [];
  const free = headers.findIndex((_, i) => !current[i]);
  if (free >= 0 && headers.slice(free).every((_, i) => !current[free + i])) {
    await sheets.spreadsheets.values.update({
      spreadsheetId, range: `${title}!${col(firstColumn + free)}1:${col(needed - 1)}1`, valueInputOption: "RAW", requestBody: { values: [headers.slice(free)] },
    });
  }
  checkedTabs.add(key);
}
