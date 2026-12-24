# Widget-API

Basis: `https://kalorien-app.vercel.app`, JSON, kein Login, CORS offen. Fehler: `{ "error": "..." }`.

`tz` ist eine IANA-Zeitzone (Standard `Europe/Berlin`): bei GET und DELETE als Query, bei POST im Body.
Die Beispiele stammen aus dem Testlauf mit Testdaten.

## Direktlinks

| Link | Wirkung |
|---|---|
| `https://kalorien-app.vercel.app/?open=scan` | Öffnet „Essen eintragen“ mit laufendem Barcode-Scanner. Beim ersten Mal fragt der Browser nach der Kamerafreigabe. |
| `https://kalorien-app.vercel.app/?open=foto` | Öffnet „Essen eintragen“, dort auf „Foto“ tippen. |

## GET /api/widget/today?tz=Europe/Berlin

```json
{"date":"2026-12-23","goal":2580,"eaten":690,"burned":380,"remaining":1890,"protein":{"eaten":37,"goal":152},"carbs":{"eaten":67,"goal":293},"fat":{"eaten":29,"goal":82}}
```

`goal` enthält den Sport, wie auf der Startseite. `remaining` ist negativ, wenn das Ziel überschritten ist.

## POST /api/widget/log

`{ "text": "Skyr 500g 65 11 4 0", "tz": "Europe/Berlin" }` (Text max. 500 Zeichen)

```json
{"entry":{"id":"3790343a-8727-4fcd-9a74-ddac09bc75b0","type":"essen","name":"Skyr","grams":500,"kcal":325,"protein":55,"carbs":20,"fat":0,"source":"eigen"},"today":{"date":"2026-12-23","goal":2200,"eaten":325,"burned":0,"remaining":1875,"protein":{"eaten":55,"goal":130},"carbs":{"eaten":20,"goal":250},"fat":{"eaten":0,"goal":70}}}
```

| Text | `entry` |
|---|---|
| `Döner` | `{"type":"essen","name":"Döner","grams":295,"kcal":690,"protein":37,"carbs":67,"fat":29,"source":"ki"}` |
| `45 min Laufband Steigung` | `{"type":"sport","name":"45 min Laufband Steigung","grams":null,"kcal":380,"protein":null,"carbs":null,"fat":null,"source":"ki"}` |
| `92,1 kg` | `{"type":"gewicht","name":"92,1 kg","grams":null,"kcal":null,"protein":null,"carbs":null,"fat":null,"weight":92.1,"source":"eigen"}` |

- `type`: `essen`, `sport`, `gewicht`. `source`: `eigen` (eigene Werte, Kantine), `favorit` (Favorit oder früherer Eintrag), `ki`.
- Eigene Werte sind immer pro 100 g: kcal, Protein, Kohlenhydrate, Fett.
- `name` ist immer der eingetippte Name, nie der gespeicherte.
- `grams` kann bei alten Einträgen ohne Mengenangabe `null` sein.

## DELETE /api/widget/log/:id?tz=Europe/Berlin

Löscht nur Widget-Einträge von heute. Antwort: `{ "today": { ... } }`.

## GET /api/widget/kantine?tz=Europe/Berlin

```json
{"date":"2026-12-14","dishes":[{"id":"11","name":"Curry | Reis","grams":400,"kcal":500,"protein":32,"carbs":40,"fat":20}]}
```

Werte gelten für die ganze Portion. Ohne Plan: `"dishes": []`. Gerichte ohne Nährwerte fehlen in der Liste.

## POST /api/widget/kantine

`{ "dishId": "11", "tz": "Europe/Berlin" }`, Antwort wie `POST /log`.

## Status

| Status | Bedeutung |
|---|---|
| 400 | Eingabe ungültig oder unvollständig |
| 403 | Eintrag ist nicht von heute |
| 404 | Eintrag oder Gericht nicht gefunden |
| 409 | Für heute gibt es schon ein Gewicht aus der App |
| 422 | Kein Essen erkannt, oder für Sport fehlt ein Gewicht |
| 429 | Limit erreicht: pro Tag (Berliner Zeit) 100 Schreibaufrufe inkl. Löschen und 40 KI-Schätzungen, dazu ein Minutenschutz |
| 502, 504 | KI oder Kantinenplan nicht erreichbar |

## Im Google Sheet

- Tab `WidgetLog`: Zähler für die Limits, wird automatisch angelegt.
- `Tabelle1` Spalte K: Aufschlüsselung der KI-Schätzung als JSON, Spalte L: Widget-ID.
- `Aktivitäten` Spalte E und `Gewicht` Spalte F: Widget-ID.

## Umgebungsvariablen

`PASSWORD` (Pflicht, sonst ist kein Login möglich), `OPENAI_API_KEY`, optional `OPENAI_MODEL` (Standard `gpt-6-luna`, Rückfall `gpt-4o`).
