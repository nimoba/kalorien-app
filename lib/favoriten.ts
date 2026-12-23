import { num } from "./sheets";
import type { FavoritItem } from "../types/favorit";

/** Rows of Favoriten!A2:G */
export function parseFavoriten(rows: unknown[][]): FavoritItem[] {
  return rows
    .filter((row) => row[0] && row[1])
    .map((row) => ({
      name: String(row[0]),
      kcal: num(row[1]),
      eiweiss: num(row[2]),
      fett: num(row[3]),
      kh: num(row[4]),
      unit: (row[5] as FavoritItem['unit']) || 'g',
      unitWeight: row[6] ? num(row[6]) : undefined,
    }));
}
