# Regeln für Änderungen an tz-app-atemschutzprueftermine

## Anleitung immer mitpflegen (verbindlich)

`anleitung.html` beschreibt die Nutzung und alle Möglichkeiten der App. **Bei jeder Änderung** an Funktionen,
Bedienung, Knopf- oder Feldbeschriftungen, Fristen und Rechenregeln, PDF- oder Excel-Ausgabe, Speicherung (Browser, Ordner),
Weitergabe/Einlesen, Grenzen oder Verhalten **wird `anleitung.html` im selben Commit angepasst**. Die Anleitung darf nie etwas
beschreiben, das es nicht (mehr) gibt, und muss jede neue Funktion enthalten. Danach `README.md` auf Stimmigkeit prüfen.
`test/anleitung.test.ts` prüft, dass jeder Knopf und Reiter der App in der Anleitung vorkommt.

Ausnahme: rein interne Änderungen ohne sichtbare Auswirkung (Refactoring, Tests, Build).

## Weitere Arbeitsweise

- Vom Nutzer im Chat genannte Issues als GitHub-Issue im Repo anlegen und mit `Fixes #n` im Commit schließen.
- Sprache in Oberfläche, Anleitung, Commits und Issues: Deutsch.
- `npm run build` (Typprüfung + Tests + Build) muss vor dem Push durchlaufen.
- Link und QR-Code verwenden die feste Adresse `https://atemschutzprueftermine.tz-lehrte.de/` (`src/codec.ts`, `APP_ADRESSE`).
- Grundsätze der App: Inhalte, Spalten, Fristen und Rechenregeln nach der Excel-Vorlage
  „Atemschutzgeraete_Pruefterminueberwachung.xlsx“ (Blätter Übersicht, Bestand, je Einheit, Einstellungen) – keine eigenen
  Rechenregeln erfinden; `src/fristen.ts` bildet die Formeln der Spalten M–W ab. Daten bleiben lokal (Browser, optional
  Ordner auf dem PC). Beim Einlesen wird zusammengeführt, nie überschrieben.
- Excel-Ausgabe und -Einlesen nutzen den Aufbau der Vorlage (Blatt „Bestand“: Kopf Zeile 5, Daten ab Zeile 6, Spalten A–L;
  Blatt „Einstellungen“: Kopfzeile „Kategorie“, danach „Einheit“). Die Vorlage selbst ist nicht im Repo (enthält Inventardaten).
- Verknüpfung Lungenautomat ↔ Pressluftatmer (Issue #2): gespeichert nur beim Lungenautomaten (`pressluftatmer` = ID),
  1:1, Kategorien über die festen IDs `la`/`pa`. Im Link/QR-Code Feld 16 der Position, in Excel Spalte X „Verknüpft mit“
  (nur eingelesen, wenn der Kopf so heißt – in der Vorlage steht dort eine Hilfsspalte).
- PDFs tragen die Datei `tz-prueftermine.json` (Format `tz-prueftermine`, siehe `src/codec.ts`). `src/pdfdaten.ts` ist
  gleichlautend in tz-app-meldung, tz-app-atemschutzueberwachung und tz-app-einsatztagebuch – nicht abweichend ändern.
