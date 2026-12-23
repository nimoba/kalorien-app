import assert from "node:assert/strict";
import { test } from "node:test";
import { genanntesGewicht, pruefePlausibilitaet, pruefeSchema, rechneZusammen } from "../lib/schaetzung";
import { findKnownFood, similarity } from "../lib/widget/match";
import type { FoodEntry } from "../lib/tracking";

const b = (name: string, gramm: number, kcal: number, eiweiss: number, kh: number, fett: number, alkohol = 0) => ({ name, gramm, kcal, eiweiss, kh, fett, alkohol });
const pesto = { name: "Nudeln mit Pesto", einheit: "Portion" as const, anzahl: 1, bestandteile: [b("Nudeln gekocht", 263, 150, 5.3, 30, 0.9), b("Pesto", 58, 460, 5, 6, 46), b("Parmesan", 12, 400, 36, 0, 28.4)] };

test("Plausibilität: kcal muss zu den Makros passen", () => {
  const p = (kcal: number, eiweiss: number, kh: number, fett: number, alkohol = 0) => pruefePlausibilitaet({ kcal, eiweiss, kh, fett, alkohol });
  assert.deepEqual(p(400, 0, 0, 0 + 400 / 9), { wert: { kcal: 400, eiweiss: 0, kh: 0, fett: 400 / 9, alkohol: 0 }, korrigiert: false });
  assert.equal(p(105, 5, 20, 0).korrigiert, false); // +5 %
  assert.equal(p(110, 5, 20, 0).korrigiert, false); // exactly 10 %
  assert.equal(p(111, 5, 20, 0).wert.kcal, 100); // over 10 %
  assert.equal(p(89, 5, 20, 0).wert.kcal, 100);
  assert.equal(p(43, 0.5, 3.6, 0, 3.9).korrigiert, false); // beer: alcohol counts
  assert.equal(Math.round(p(43, 0.5, 3.6, 0, 0).wert.kcal), 16);
  const zuViel = p(700, 60, 60, 0);
  assert.equal(zuViel.wert.eiweiss + zuViel.wert.kh, 100);
  assert.equal(zuViel.wert.kcal, 400);
});

test("Schema", () => {
  assert.ok(pruefeSchema(pesto));
  for (const bad of [null, "x", {}, { ...pesto, einheit: "Teller" }, { ...pesto, anzahl: 0 }, { ...pesto, bestandteile: [{ ...pesto.bestandteile[0], kcal: "150" }] }, { ...pesto, bestandteile: [{ ...pesto.bestandteile[0], fett: -1 }] }]) {
    assert.equal(pruefeSchema(bad), null);
  }
});

test("Zusammenrechnen und runden", () => {
  const s = rechneZusammen(pesto, null);
  assert.equal(s.gramm, 335); // 333 → 5 g steps, not 250 or 350
  assert.equal(s.unitWeight, 335);
  assert.equal(s.gesamt.kcal % 5, 0);
  assert.ok(Math.abs(s.gesamt.kcal - 715) <= 15, String(s.gesamt.kcal));
  for (const v of [...Object.values(s.gesamt), ...Object.values(s.pro100), s.gramm]) assert.ok(Number.isInteger(v));
  assert.equal(JSON.parse(s.aufschluesselung).bestandteile.length, 3);
});

test("genanntes Gewicht skaliert alle Bestandteile", () => {
  const s = rechneZusammen(pesto, genanntesGewicht("Nudeln mit Pesto 500 g"));
  assert.deepEqual([s.menge, s.unit, s.unitWeight], [500, "g", undefined]);
  const teile = JSON.parse(s.aufschluesselung).bestandteile as { gramm: number }[];
  assert.ok(Math.abs(teile.reduce((a, t) => a + t.gramm, 0) - 500) <= 2);
  assert.equal(rechneZusammen(pesto, null).pro100.kcal, s.pro100.kcal);
  assert.deepEqual(genanntesGewicht("300g Reis mit Curry"), { menge: 300, unit: "g" });
  assert.deepEqual(genanntesGewicht("Suppe 0,5 l"), { menge: 500, unit: "ml" });
  for (const t of ["Nudeln mit 50 g Pesto", "Nudeln mit Pesto, davon Nudeln und 50 g", "200 g Nudeln und 50 g Pesto", "2 Eier", "Döner"]) assert.equal(genanntesGewicht(t), null, t);
});

test("Stückzahl und leere Antwort", () => {
  const s = rechneZusammen({ name: "Äpfel", einheit: "Stück", anzahl: 2, bestandteile: [b("Apfel", 330, 54, 0.3, 12.4, 0.1)] }, null);
  assert.deepEqual([s.menge, s.unit, s.unitWeight, s.gramm], [2, "Stück", 165, 330]);
  assert.throws(() => rechneZusammen({ ...pesto, bestandteile: [] }, null), /kein Essen/);
});

const eintrag = (name: string, kcal: number, menge: number | null, unit: FoodEntry["unit"] = "g", unitWeight: number | null = null): FoodEntry =>
  ({ row: 2, datum: "1.1.2026", zeit: "", name, kcal, eiweiss: 10, fett: 10, kh: 10, menge, unit, unitWeight });
const fav = [{ name: "skyr natur", kcal: 65, eiweiss: 11, fett: 0, kh: 4, unit: "g" as const }, { name: "ei", kcal: 137, eiweiss: 12, fett: 9, kh: 1, unit: "Stück" as const, unitWeight: 58 }];

test("unscharfer Namensabgleich", () => {
  for (const [x, y] of [["Skyr Natur", "natur skyr"], ["Käsebrötchen", "Kaesebrötchen"], ["Tomate", "Tomaten"], ["Haferfloken", "Haferflocken"], ["Nudeln mit Pesto", "nudeln pesto"], ["Skyr mit Haferflocken und Banane", "Skyr Haferflocken Bananen"]]) assert.ok(similarity(x, y) >= 0.85, `${x} / ${y}`);
  for (const [x, y] of [["Nudeln", "Nudeln mit Pesto"], ["Cola", "Cola Zero"], ["Reis", "Eis"], ["Pasta", "Pesto"], ["Milch 1,5%", "Milch 3,5%"], ["Hähnchen mit Reis", "Hähnchen mit Pommes"], ["Pizza groß", "Pizza klein"], ["Hähnchen Reis", "Hähnchen Reis Käse"]]) assert.ok(similarity(x, y) < 0.85, `${x} / ${y}`);
});

test("Favoriten und frühere Einträge", () => {
  const food = [eintrag("Lasagne", 600, 400), eintrag("Lasagne", 500, 250), eintrag("Skyr Natur", 130, 200), eintrag("Altes Brot", 250, null)];
  const f = (name: string, grams: number | null = null, count: number | null = null) => findKnownFood({ name, grams, count }, fav, food);
  assert.equal(f("Skyr natur", 500)!.kcal, 325);
  assert.equal(f("Skyr natur")!.grams, 200); // usual amount from the last entry
  assert.equal(f("Lasagne", 500)!.kcal, 1000); // newest entry wins
  assert.deepEqual([f("Eier", null, 2)?.grams, f("ei", null, 2)!.grams], [116, 116]);
  assert.equal(f("Altes Brot")!.kcal, 250);
  assert.equal(f("Altes Brot", 100), null); // unknown weight cannot be scaled
  assert.equal(f("Döner"), null);
});
