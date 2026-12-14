// PDF-Bericht (A4 quer) mit pdf-lib: Übersicht (Gesamt, nach Einheit, nach Kategorie, die dringendsten Positionen),
// danach je Einheit alle Positionen nach Dringlichkeit – wie die Blätter der Excel-Vorlage.
// Die Daten des Bestands stecken zusätzlich als Datei „tz-prueftermine.json“ in der PDF; die PDF lässt sich deshalb
// in der App wieder einlesen.

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import { APP_ADRESSE, PDF_DATEN_PRUEFTERMINE, dateiInhalt, dateiStamm } from './codec';
import {
  DRINGENDSTE_ANZAHL,
  alleAuswerten,
  datumDe,
  heute,
  nachDringlichkeit,
  uebersicht,
  zaehlen,
  type Auswertung,
  type Status,
  type Zaehlung,
} from './fristen';
import { datenEinbetten } from './pdfdaten';
import type { Bestand } from './typen';
import { paare } from './verknuepfung';

const B = 841.89;
const H = 595.28;
const RAND = 32;
const ZEILE = 14;
const SCHRIFT = 8;

const BLAU = rgb(0, 0.2, 0.6);
const LINIE = rgb(0.75, 0.75, 0.75);
const KOPF_BG = rgb(0.9, 0.92, 0.96);
const STATUS_FARBE: Record<Status, { bg: RGB; text: RGB }> = {
  Überfällig: { bg: rgb(0.996, 0.886, 0.886), text: rgb(0.6, 0.106, 0.106) },
  'Angaben fehlen': { bg: rgb(0.898, 0.906, 0.922), text: rgb(0.216, 0.255, 0.318) },
  'Bald fällig': { bg: rgb(0.996, 0.953, 0.78), text: rgb(0.573, 0.251, 0.055) },
  OK: { bg: rgb(0.863, 0.988, 0.906), text: rgb(0.086, 0.396, 0.204) },
};

interface Spalte {
  titel: string;
  breite: number;
  rechts?: boolean;
}
type Wert = string | { status: Status | '' };

class Bericht {
  seite!: PDFPage;
  y = 0;
  readonly seiten: PDFPage[] = [];

  constructor(
    readonly doc: PDFDocument,
    readonly n: PDFFont,
    readonly f: PDFFont,
    readonly titel: string,
    readonly stand: string
  ) {}

  /** Nur Zeichen, die die Standardschrift darstellen kann */
  sauber(t: string): string {
    const satz = this.n.getCharacterSet();
    return [...t.replace(/\s+/g, ' ')].map((z) => (satz.includes(z.codePointAt(0) ?? 0) ? z : z === '⚠' ? '!' : '?')).join('');
  }

  kuerzen(t: string, breite: number, font: PDFFont, groesse = SCHRIFT): string {
    let s = this.sauber(t);
    if (font.widthOfTextAtSize(s, groesse) <= breite) return s;
    while (s.length > 1 && font.widthOfTextAtSize(s + '…', groesse) > breite) s = s.slice(0, -1);
    return s + '…';
  }

  text(t: string, x: number, y: number, o: { font?: PDFFont; groesse?: number; farbe?: RGB } = {}): void {
    this.seite.drawText(this.sauber(t), { x, y, size: o.groesse ?? SCHRIFT, font: o.font ?? this.n, color: o.farbe ?? rgb(0, 0, 0) });
  }

  neueSeite(): void {
    this.seite = this.doc.addPage([B, H]);
    this.seiten.push(this.seite);
    this.seite.drawRectangle({ x: 0, y: H - 34, width: B, height: 34, color: BLAU });
    this.text('Atemschutzgeräte – Prüfterminüberwachung', RAND, H - 22, { font: this.f, groesse: 13, farbe: rgb(1, 1, 1) });
    const rechts = this.sauber(`${this.titel ? this.titel + ' · ' : ''}Stand: ${this.stand}`);
    this.text(rechts, B - RAND - this.n.widthOfTextAtSize(rechts, 10), H - 21, { groesse: 10, farbe: rgb(1, 1, 1) });
    this.y = H - 34 - 22;
  }

  platz(hoehe: number): boolean {
    return this.y - hoehe >= RAND + 16;
  }

  ueberschrift(t: string, groesse = 11): void {
    if (!this.platz(groesse + 2 * ZEILE)) this.neueSeite();
    this.text(t, RAND, this.y, { font: this.f, groesse, farbe: BLAU });
    this.y -= groesse + 6;
  }

  absatz(t: string, farbe = rgb(0.3, 0.3, 0.3)): void {
    this.text(t, RAND, this.y, { groesse: SCHRIFT, farbe });
    this.y -= ZEILE;
  }

  /** Spaltentitel auf höchstens zwei Zeilen umbrechen */
  private titelZeilen(t: string, breite: number): string[] {
    const woerter = this.sauber(t).split(' ');
    const zeilen: string[] = [];
    let z = '';
    for (const w of woerter) {
      const probe = z ? z + ' ' + w : w;
      if (!z || this.f.widthOfTextAtSize(probe, 7.5) <= breite) z = probe;
      else {
        zeilen.push(z);
        z = w;
      }
    }
    zeilen.push(z);
    if (zeilen.length > 2) return [zeilen[0] ?? '', this.kuerzen(zeilen.slice(1).join(' '), breite, this.f, 7.5)];
    return zeilen.map((x) => this.kuerzen(x, breite, this.f, 7.5));
  }

  private kopf(spalten: Spalte[], x0: number): void {
    const breite = spalten.reduce((s, c) => s + c.breite, 0);
    const titel = spalten.map((c) => this.titelZeilen(c.titel, c.breite - 6));
    const zeilen = Math.max(...titel.map((t) => t.length));
    const hoehe = zeilen * 9 + 7;
    this.seite.drawRectangle({ x: x0, y: this.y - hoehe + 4, width: breite, height: hoehe, color: KOPF_BG, borderColor: LINIE, borderWidth: 0.5 });
    let x = x0;
    spalten.forEach((c, i) => {
      (titel[i] ?? []).forEach((t, n) => {
        const xt = c.rechts ? x + c.breite - 3 - this.f.widthOfTextAtSize(t, 7.5) : x + 3;
        this.text(t, xt, this.y - 6 - n * 9, { font: this.f, groesse: 7.5 });
      });
      x += c.breite;
    });
    this.y -= hoehe;
  }

  /** Tabelle mit Seitenumbruch; der Kopf wird auf jeder Seite wiederholt. */
  tabelle(spalten: Spalte[], zeilen: Wert[][], x0 = RAND, fett?: (i: number) => boolean): void {
    if (!this.platz(2 * ZEILE + 4)) this.neueSeite();
    this.kopf(spalten, x0);
    zeilen.forEach((z, i) => {
      if (!this.platz(ZEILE)) {
        this.neueSeite();
        this.kopf(spalten, x0);
      }
      let x = x0;
      const yo = this.y + 4;
      spalten.forEach((c, s) => {
        const w = z[s] ?? '';
        this.seite.drawRectangle({ x, y: yo - ZEILE, width: c.breite, height: ZEILE, borderColor: LINIE, borderWidth: 0.5 });
        if (typeof w === 'object') {
          if (w.status) {
            const fb = STATUS_FARBE[w.status];
            this.seite.drawRectangle({ x: x + 0.5, y: yo - ZEILE + 0.5, width: c.breite - 1, height: ZEILE - 1, color: fb.bg });
            this.text(this.kuerzen(w.status, c.breite - 6, this.f), x + 3, yo - ZEILE + 4, { font: this.f, farbe: fb.text });
          }
        } else if (w) {
          const font = fett?.(i) ? this.f : this.n;
          const t = this.kuerzen(w, c.breite - 6, font);
          this.text(t, c.rechts ? x + c.breite - 3 - font.widthOfTextAtSize(t, SCHRIFT) : x + 3, yo - ZEILE + 4, { font });
        }
        x += c.breite;
      });
      this.y -= ZEILE;
    });
    this.y -= 10;
  }

  fusszeilen(): void {
    const n = this.seiten.length;
    this.seiten.forEach((s, i) => {
      this.seite = s;
      const links = `Erstellt mit der App „Atemschutz-Prüftermine“ · ${APP_ADRESSE}`;
      this.text(links, RAND, 16, { groesse: 7, farbe: rgb(0.4, 0.4, 0.4) });
      const rechts = `Seite ${i + 1} von ${n}`;
      this.text(rechts, B - RAND - this.n.widthOfTextAtSize(rechts, 7), 16, { groesse: 7, farbe: rgb(0.4, 0.4, 0.4) });
    });
  }
}

const zahlWerte = (z: Zaehlung): Wert[] => [String(z.gesamt), String(z.OK), String(z['Bald fällig']), String(z.Überfällig), String(z['Angaben fehlen'])];
const ZAEHL_SPALTEN = (erste: string, breite: number): Spalte[] => [
  { titel: erste, breite },
  { titel: 'Gesamt', breite: 46, rechts: true },
  { titel: 'OK', breite: 46, rechts: true },
  { titel: 'Bald fällig', breite: 52, rechts: true },
  { titel: 'Überfällig', breite: 52, rechts: true },
  { titel: 'Angaben fehlen', breite: 66, rechts: true },
];
const tageText = (a: Auswertung): string => (a.tage === null ? '' : String(a.tage));

export interface PdfOptionen {
  /** nur diese Einheiten im Teil „je Einheit“ (leer = alle) */
  einheiten?: string[];
}

export async function pdfErzeugen(b: Bestand, jetzt = new Date(), opt: PdfOptionen = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const n = await doc.embedFont(StandardFonts.Helvetica);
  const f = await doc.embedFont(StandardFonts.HelveticaBold);
  const h = heute(jetzt);
  const r = new Bericht(doc, n, f, b.name, datumDe(h));
  const u = uebersicht(b, h);

  r.neueSeite();
  r.ueberschrift('Gesamtbestand aller Einheiten');
  r.tabelle(ZAEHL_SPALTEN('', 120), [['Alle Einheiten', ...zahlWerte(u.gesamt)]], RAND, () => true);
  if (u.ohneEinheit) r.absatz(`! ${u.ohneEinheit} Position(en) ohne gültige Einheit – bitte im Bestand die Einheit ergänzen.`, STATUS_FARBE.Überfällig.text);
  r.absatz('Überfällig = Frist überschritten · Bald fällig = innerhalb der Vorwarnzeit · OK = Frist nicht in Sicht · Angaben fehlen = nötiges Datum nicht eingetragen.');
  r.y -= 4;

  // Nach Einheit und nach Kategorie nebeneinander
  const yStart = r.y;
  r.ueberschrift('Nach Einheit');
  const summe = zaehlen(alleAuswerten(b, h).filter((a) => b.einstellungen.einheiten.includes(a.position.einheit)));
  r.tabelle(ZAEHL_SPALTEN('Einheit', 90), [...u.nachEinheit.map((e) => [e.einheit, ...zahlWerte(e.z)]), ['Summe', ...zahlWerte(summe)]], RAND, (i) => i === u.nachEinheit.length);
  const yLinks = r.y;
  const xRechts = RAND + 352 + 30;
  r.y = yStart;
  r.text('Nach Kategorie', xRechts, r.y, { font: f, groesse: 11, farbe: BLAU });
  r.y -= 17;
  r.tabelle(ZAEHL_SPALTEN('Kategorie', 130), u.nachKategorie.map((k) => [k.kategorie.name, ...zahlWerte(k.z)]), xRechts);
  r.y = Math.min(r.y, yLinks);

  const dringSpalten: Spalte[] = [
    { titel: 'Nr.', breite: 26, rechts: true },
    { titel: 'Einheit', breite: 60 },
    { titel: 'Inventar-Nr.', breite: 78 },
    { titel: 'Kategorie', breite: 150 },
    { titel: 'Hersteller / Typ', breite: 220 },
    { titel: 'Nächste Fälligkeit', breite: 86 },
    { titel: 'Tage bis Fälligkeit', breite: 86, rechts: true },
    { titel: 'Status', breite: 72 },
  ];
  r.ueberschrift(`Die ${DRINGENDSTE_ANZAHL} dringendsten Positionen (überfällig und fehlende Angaben zuerst, danach nach Fälligkeit)`);
  r.tabelle(
    dringSpalten,
    u.dringendste.map((a, i) => [String(i + 1), a.position.einheit, a.position.kennung, a.kategorie?.name ?? '', a.position.typ, datumDe(a.naechste), tageText(a), { status: a.status }])
  );

  // Je Einheit
  const alle = alleAuswerten(b, h);
  const spalten: Spalte[] = [
    { titel: 'Nr.', breite: 22, rechts: true },
    { titel: 'Inventar-Nr.', breite: 62 },
    { titel: 'Kategorie', breite: 112 },
    { titel: 'Hersteller / Typ', breite: 116 },
    { titel: 'Serien-Nr. / Charge', breite: 64 },
    { titel: 'Nächste Regelprüfung', breite: 56 },
    { titel: 'Nächste 6-J.-Revision', breite: 56 },
    { titel: 'Filter haltbar bis', breite: 56 },
    { titel: 'Nächste TÜV-Prüfung', breite: 56 },
    { titel: 'Nächste Fälligkeit', breite: 56 },
    { titel: 'Tage', breite: 32, rechts: true },
    { titel: 'Status', breite: 0 },
  ];
  spalten[11] = { titel: 'Status', breite: B - 2 * RAND - spalten.slice(0, 11).reduce((s, c) => s + c.breite, 0) };
  const gruppen: { titel: string; liste: Auswertung[] }[] = b.einstellungen.einheiten
    .filter((e) => !opt.einheiten?.length || opt.einheiten.includes(e))
    .map((e) => ({ titel: `Einheit: ${e}`, liste: alle.filter((a) => a.position.einheit === e) }))
    // Einheiten ohne Positionen stehen nur in der Übersicht
    .filter((g) => g.liste.length);
  const ohne = alle.filter((a) => !b.einstellungen.einheiten.includes(a.position.einheit));
  if (ohne.length && !opt.einheiten?.length) gruppen.push({ titel: 'Ohne gültige Einheit', liste: ohne });
  for (const g of gruppen) {
    r.neueSeite();
    const z = zaehlen(g.liste);
    r.ueberschrift(g.titel, 13);
    r.absatz(`Gesamt ${z.gesamt} · OK ${z.OK} · Bald fällig ${z['Bald fällig']} · Überfällig ${z.Überfällig} · Angaben fehlen ${z['Angaben fehlen']} – sortiert nach Dringlichkeit`);
    r.y -= 2;
    r.tabelle(
      spalten,
      nachDringlichkeit(g.liste).map((a, i) => [
        String(i + 1),
        a.position.kennung,
        a.kategorie?.name ?? '',
        a.position.typ,
        a.position.serie,
        datumDe(a.regel.datum),
        datumDe(a.revision.datum),
        datumDe(a.filter.datum),
        datumDe(a.tuev.datum),
        datumDe(a.naechste),
        tageText(a),
        { status: a.status },
      ])
    );
    // Zusammengehörige Geräte dieser Einheit (Issue #2)
    const ids = new Set(g.liste.map((a) => a.position.id));
    const p = paare(b).filter((x) => ids.has(x.pa.id) || ids.has(x.la.id));
    if (p.length) {
      r.ueberschrift('Zusammengehörige Geräte (Pressluftatmer – Lungenautomat)');
      const halb = (B - 2 * RAND) / 2;
      r.tabelle(
        [
          { titel: 'Pressluftatmer: Inventar-Nr.', breite: 90 },
          { titel: 'Hersteller / Typ', breite: halb - 170 },
          { titel: 'Serien-Nr.', breite: 80 },
          { titel: 'Lungenautomat: Inventar-Nr.', breite: 90 },
          { titel: 'Hersteller / Typ', breite: halb - 170 },
          { titel: 'Serien-Nr.', breite: 80 },
        ],
        p.map((x) => [x.pa.kennung, x.pa.typ, x.pa.serie, x.la.kennung, x.la.typ, x.la.serie])
      );
    }
  }

  r.fusszeilen();
  doc.setTitle(`Atemschutzgeräte – Prüfterminüberwachung${b.name ? ' – ' + b.name : ''} – Stand ${datumDe(h)}`);
  doc.setCreator('TZ-App Atemschutz-Prüftermine');
  doc.setProducer('TZ-App Atemschutz-Prüftermine');
  doc.setCreationDate(jetzt);
  doc.setModificationDate(jetzt);
  await datenEinbetten(doc, dateiInhalt([b], jetzt), jetzt, PDF_DATEN_PRUEFTERMINE);
  return doc.save();
}

/** Dateiname mit Stand, z. B. „Prueftermine OV Lehrte Stand 2026-12-14.pdf“ */
export function dateiName(b: Bestand, endung: string, jetzt = new Date()): string {
  return `${dateiStamm(b)} Stand ${heute(jetzt)}${endung}`;
}
