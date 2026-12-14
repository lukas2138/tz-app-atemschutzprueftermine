# TZ-App Atemschutz-Prüftermine

Web-App zur **Überwachung der Prüftermine von Atemschutzausstattung** (Pressluftatmer, Lungenautomaten, Atemanschlüsse,
Atemschutzfilter, Atemluftflaschen) – Regelprüfung, 6-Jahres-Revision, Filter-Haltbarkeit und TÜV-Prüfung.
Inhalte, Spalten, Fristen und Rechenregeln entsprechen der bisherigen Excel-Vorlage
„Atemschutzgeräte – Prüfterminüberwachung“. Alles läuft im Browser, kein Login, kein Server.

**Aufruf:** https://atemschutzprueftermine.tz-lehrte.de/ (DNS: CNAME `atemschutzprueftermine` → `lukas2138.github.io`)

## Funktionen

Die ausführliche Bedienungsanleitung steht in der App unter **„Anleitung“** (auf dem Handy „?“) (`anleitung.html`).
**Sie wird bei jeder Änderung der App mit angepasst** (siehe `CLAUDE.md`).

- **Übersicht** wie Blatt „Übersicht“: Gesamtbestand nach Status, nach Einheit, nach Kategorie, die 25 dringendsten Positionen;
  Antippen öffnet den gefilterten Bestand (Ansicht je Einheit nach Dringlichkeit).
- **Bestand** wie Blatt „Bestand“: Inventar-Nr., Kategorie, Einheit, Hersteller/Typ, Serien-Nr., Herstelldatum, Lagerart,
  letzte Regelprüfung, letzte 6-Jahres-Revision, Filter-Verfalldatum, letzte TÜV-Prüfung, Bemerkung. Filter, Suche, Sortierung,
  Kopie anlegen.
- **Prüfung eintragen** für mehrere Positionen auf einmal, mit Prüfverlauf je Position.
- **Lungenautomat ↔ Pressluftatmer verknüpfen** (zusammengehörig, 1:1; `src/verknuepfung.ts`), Anzeige im Bestand, Liste je
  Einheit in der PDF, Excel-Spalte X „Verknüpft mit“.
- **Fristberechnung** 1:1 nach den Formeln der Vorlage (`src/fristen.ts`, EDATE wie Excel); Status Überfällig /
  Angaben fehlen / Bald fällig / OK. Mit den Daten der Vorlage gegen die von Excel berechneten Werte abgeglichen.
- **Einstellungen** wie Blatt „Einstellungen“: Fristen und Vorwarnzeiten je Kategorie, Einheiten, Lagerart, Grundlagen.
- **Excel einlesen**: bisherige Vorlage oder von der App erzeugte Datei → neuer Bestand.
- **Weitergabe**: PDF-Bericht (A4 quer, mit eingebetteten Daten `tz-prueftermine.json`, wieder einlesbar), Excel (.xlsx im
  Aufbau der Vorlage), App-Datei (`.prueftermine.json`, vollständig), Link (`#b=…`) und QR-Code (mehrteilig `#q=…`, ohne
  Prüfverlauf), Handy als QR-Scanner für den PC.
- **Zusammenführen** beim Einlesen eines vorhandenen Bestands: je Position gilt die zuletzt geänderte Fassung,
  Prüfvermerke bleiben erhalten, Löschungen werden übernommen (`src/bestand.ts`).
- **Speicherung**: localStorage mit `navigator.storage.persist()`; zusätzlich optional **Ordner auf dem PC**
  (File System Access API, Chrome/Edge): jeder Bestand wird nach jeder Änderung als App-Datei geschrieben, beim Start und
  beim Zurückkehren in die App wird der Ordner eingelesen und zusammengeführt – auch als gemeinsamer Ordner mehrerer PCs nutzbar.
- Darstellung hell/dunkel, offline-fähig (PWA).

## Aufbau

TypeScript (strict) mit [Vite](https://vite.dev/), Tests mit Vitest. GitHub Actions baut bei jedem Push auf `main`
und veröffentlicht `dist/` auf GitHub Pages (`.github/workflows/pages.yml`).

| Pfad | Inhalt |
|---|---|
| `index.html`, `src/style.css` | Oberfläche (Design wie TZ-App Einsatztagebuch) |
| `anleitung.html` | Anleitung – bei jeder Änderung mitpflegen |
| `src/main.ts` | Bedienung |
| `src/typen.ts`, `src/vorgaben.ts` | Datenmodell, Vorgaben aus dem Blatt „Einstellungen“ |
| `src/fristen.ts` | Fristen, Status, Übersicht (Formeln der Vorlage) |
| `src/bestand.ts` | Position, Prüfung eintragen, Zusammenführen |
| `src/verknuepfung.ts` | Lungenautomat ↔ Pressluftatmer |
| `src/speicher.ts`, `src/ordner.ts` | Browser-Speicher, Ordner auf dem PC |
| `src/codec.ts` | Link/QR-Kodierung, App-Datei |
| `src/pdf.ts`, `src/pdfdaten.ts` | PDF-Bericht; Daten in der PDF (`pdfdaten.ts` gleichlautend wie in den anderen TZ-Apps) |
| `src/excel.ts` | Excel ausgeben und einlesen (exceljs, erst bei Bedarf geladen) |
| `src/qr.ts`, `src/qrleser.ts`, `src/fernscanner.ts` | QR-Code erzeugen/lesen, Handy als Scanner |
| `src/thema.ts` | Darstellung hell/dunkel |

```bash
npm install
npm run dev     # Entwicklung
npm run build   # Typprüfung + Tests + Build nach dist/
```
