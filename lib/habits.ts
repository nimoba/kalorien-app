import type { google } from "googleapis";
import { getSheets, SHEET_ID } from "./sheets";
import { todayDE } from "./date";

/** Marks today as logged. Optional bookkeeping: never throws. */
export async function markHabitToday(foodLogged: boolean, weightLogged: boolean): Promise<void> {
  try {
    await updateTodaysHabit(getSheets(), SHEET_ID(), todayDE(), foodLogged, weightLogged);
  } catch (err) {
    console.error("Habits konnten nicht aktualisiert werden:", err);
  }
}

export async function updateTodaysHabit(sheets: ReturnType<typeof google.sheets>, sheetId: string, today: string, foodLogged: boolean, weightLogged: boolean) {
  try {
    const habitsRes = await sheets.spreadsheets.values.get({
      spreadsheetId: sheetId,
      range: "Habits!A:F",
    });
    
    const habitsData = habitsRes.data.values || [];
    const todayRowIndex = habitsData.findIndex((row: string[]) => row[0] === today);
    
    const completed = foodLogged || weightLogged;
    const streak = calculateStreak(habitsData, today, completed);
    
    const rowData = [today, foodLogged, weightLogged, streak, '', completed];
    
    if (todayRowIndex > 0) {
      // Update existing row
      await sheets.spreadsheets.values.update({
        spreadsheetId: sheetId,
        range: `Habits!A${todayRowIndex + 1}:F${todayRowIndex + 1}`,
        valueInputOption: "USER_ENTERED",
        requestBody: {
          values: [rowData]
        }
      });
    } else {
      // Add new row
      await sheets.spreadsheets.values.append({
        spreadsheetId: sheetId,
        range: "Habits!A:F",
        valueInputOption: "USER_ENTERED",
        requestBody: {
          values: [rowData]
        }
      });
    }
  } catch (error) {
    console.error("Fehler beim Aktualisieren der Habit-Daten:", error);
  }
}

export function calculateStreak(habitsData: string[][], today: string, todayCompleted: boolean): number {
  if (!todayCompleted) return 0;
  
  const sortedData = habitsData
    .slice(1) // Remove header
    .filter(row => row[0]) // Remove empty rows
    .sort((a, b) => new Date(a[0]).getTime() - new Date(b[0]).getTime());
  
  let streak = 1;
  const todayDate = new Date(today);
  
  for (let i = sortedData.length - 1; i >= 0; i--) {
    const rowDate = new Date(sortedData[i][0]);
    const daysDiff = Math.floor((todayDate.getTime() - rowDate.getTime()) / (1000 * 60 * 60 * 24));
    
    if (daysDiff === streak && sortedData[i][5] === 'true') {
      streak++;
    } else {
      break;
    }
  }
  
  return streak;
}
