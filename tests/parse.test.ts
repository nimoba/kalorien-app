import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanText, parseWidgetText as p } from "../lib/widget/parse";

test("Gewicht", () => {
  for (const [t, kg] of [["92,4 kg", 92.4], ["92.4kg", 92.4], ["Gewicht 92.4", 92.4], ["gewicht: 92,4 kg", 92.4], ["Ich wiege 92 kg", 92], ["Gewicht heute 101,25", 101.3], ["80 Kilo", 80]] as const) {
    assert.deepEqual(p(t), { type: "gewicht", kg }, t);
  }
  assert.equal(p("5 kg").type, "fehler");
  assert.equal(p("Gewicht 924").type, "fehler");
  assert.equal(p("1 kg Kartoffeln").type, "essen");
  assert.equal(p("92,4").type, "fehler"); // without unit or keyword it could be anything
});

test("Sport", () => {
  const s = (name: string, kcal: number | null) => ({ type: "sport", name, kcal });
  assert.deepEqual(p("45 min Laufband Steigung"), s("45 min Laufband Steigung", null));
  assert.deepEqual(p("Krafttraining 60 min"), s("Krafttraining 60 min", null));
  assert.deepEqual(p("Laufband 45 min 420 kcal"), s("Laufband 45 min", 420));
  assert.deepEqual(p("420 kcal Laufband 45min"), s("Laufband 45min", 420));
  assert.deepEqual(p("Radtour 3,5 h, 1.200 kcal"), s("Radtour 3,5 h", 1200));
  assert.deepEqual(p("5,2 km joggen"), s("5,2 km joggen", null));
  assert.deepEqual(p("10.000 Schritte"), s("10.000 Schritte", null));
  assert.deepEqual(p("Yoga"), s("Yoga", null));
  assert.deepEqual(p("1,5 Std Badminton"), s("1,5 Std Badminton", null));
  assert.equal(p("Laufen 9999 kcal").type, "fehler");
});

test("Essen wird nicht mit Sport verwechselt", () => {
  for (const t of ["Kartoffelauflauf", "Radler 500 ml", "Radieschen", "Shake nach dem Training", "Sportlersalat", "5 Minuten Terrine", "Minutensteak mit Pommes", "Trainingsriegel", "Proteinriegel 50 g nach dem Sport", "Laufkäfer-Salat"]) {
    assert.equal(p(t).type, "essen", t);
  }
});

test("eigene Werte", () => {
  const skyr = { type: "eigen", name: "Skyr", grams: 500, unit: "g", per100: { kcal: 65, protein: 11, carbs: 4, fat: 0 } };
  for (const t of [
    "Skyr 500g 65 11 4 0", "Skyr 500 g 65 kcal 11P 4K 0F", "Skyr 500 gr 65 11 4 0", "Skyr 500 Gramm 65/11/4/0", "Skyr, 500g, 65, 11, 4, 0",
    "500 g Skyr 65 11 4 0", "500g Skyr 65 kcal 11P 4K 0F", "Skyr 0,5 kg 65 11 4 0", "Skyr 500g 65kcal P11 KH4 F0", "Skyr 500g 65 kcal 0 F 4 KH 11 P",
    "Skyr 500g 65 kcal 11g Protein 4g Kohlenhydrate 0g Fett", "Skyr 500g: 65 | 11 | 4 | 0", "Skyr 2x250g 65 11 4 0",
    "Skyr 500g 65 P 11 K 4 F 0", "Skyr 500g 11 P 4 K 0 F 65 kcal", "Skyr 500 g Protein: 11, Fett: 0, KH: 4, kcal: 65",
  ]) assert.deepEqual(p(t), skyr, t);
  const dez = p("Käse 30,5 g 356,5 24.9 0,1 28,7");
  assert.deepEqual(dez, { type: "eigen", name: "Käse", grams: 30.5, unit: "g", per100: { kcal: 356.5, protein: 24.9, carbs: 0.1, fat: 28.7 } });
  assert.deepEqual(p("Skyr 0% 500g 65 11 4 0"), { ...skyr, name: "Skyr 0%" });
  assert.equal((p("Cola 330 ml 42 0 10,6 0") as { unit: string }).unit, "ml");
  for (const t of ["Skyr 500g 65 11 4", "Skyr 500g 65 11 4 0 7", "500g 65 11 4 0", "Skyr 500g 950 11 4 0", "Skyr 500g 400 60 60 0", "Skyr 9000g 65 11 4 0", "Skyr 500g 65 kcal"]) {
    assert.equal(p(t).type, "fehler", t);
  }
});

test("Essen: Menge und Name", () => {
  const e = (t: string) => { const r = p(t); assert.equal(r.type, "essen", t); return r as Extract<typeof r, { type: "essen" }>; };
  for (const t of ["Skyr 250g", "Skyr 250 gr", "250 Gramm Skyr", "Skyr 0,25 kg", "Skyr (250 g)"]) { const r = e(t); assert.equal(r.name, "Skyr", t); assert.equal(r.grams, 250, t); }
  assert.deepEqual([e("2 Eier").name, e("2 Eier").count], ["Eier", 2]);
  assert.equal(e("1,5 Portionen Lasagne").count, 1.5);
  assert.equal(e("Nudeln mit 50 g Pesto").grams, null);
  assert.equal(e("Nudeln mit Pesto").name, "Nudeln mit Pesto");
  assert.equal(e("200 g Nudeln und 50 g Pesto").grams, null);
  assert.equal(e("Hähnchen 200 g mit Reis").grams, null);
});

test("Eingaben werden zu reinem Text", () => {
  assert.equal(cleanText("=SUMME(A1:A9)"), "SUMME(A1:A9)");
  assert.equal(cleanText("  +-@=Skyr"), "Skyr");
  assert.equal(cleanText("\u200b=1+1 Skyr\n\t500g"), "1+1 Skyr 500g");
  assert.equal(p("").type, "fehler");
  assert.equal(p("===").type, "fehler");
  assert.equal(p("a".repeat(501)).type, "fehler");
  const start = Date.now();
  p("1 ".repeat(249)); p("g 1 g ".repeat(83)); p("a 1 g " + "1 ".repeat(240) + "x"); p("1 g a " + "1 , ".repeat(120) + "x");
  assert.ok(Date.now() - start < 200, "keine langsamen Ausdrücke");
});
