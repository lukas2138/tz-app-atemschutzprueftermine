// Excel (.xlsx) im Aufbau der Vorlage „Atemschutzgeraete_Pruefterminueberwachung.xlsx“:
//   Ausgabe: Blätter Übersicht, Bestand (Eingabespalten A–L ab Zeile 6, berechnete Spalten M–W als Werte),
//            je Einheit ein Blatt, Einstellungen (Fristen ab Zeile 9, danach Einheiten).
//   Einlesen: die bisherige Vorlage und die von der App erzeugten Dateien (Blätter „Bestand“ und „Einstellungen“).
// Die Bibliothek exceljs wird erst beim ersten Gebrauch geladen.

import type { Workbook, Worksheet, Cell, Fill } from 'exceljs';
import { neueId, neuePosition, neuerBestand } from './bestand';
import { DRINGENDSTE_ANZAHL, alleAuswerten, heute, nachDringlichkeit, uebersicht, zaehlen, type Auswertung, type Status } from './fristen';
import type { Bestand, Kategorie, Lagerart, Position } from './typen';
import { KAT_LA, KAT_PA, partner } from './verknuepfung';
import { FRISTEN_GRUNDLAGE, GRUNDLAGEN, KATEGORIEN_VORGABE, LAGERART_HINWEIS } from './vorgaben';

type ExcelModul = typeof import('exceljs');

async function exceljs(): Promise<ExcelModul> {
  const m = (await import('exceljs')) as ExcelModul & { default?: ExcelModul };
  return typeof m.Workbook === 'function' ? m : (m.default as ExcelModul);
}

// ---------- Hilfen ----------

const DATUM = 'DD.MM.YYYY';
const MONAT = 'MM.YYYY';
const BLAU = 'FF003399';

const fuellung = (argb: string): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const STATUS_FARBE: Record<Status, { bg: string; text: string }> = {
  Überfällig: { bg: 'FFFEE2E2', text: 'FF991B1B' },
  'Angaben fehlen': { bg: 'FFE5E7EB', text: 'FF374151' },
  'Bald fällig': { bg: 'FFFEF3C7', text: 'FF92400E' },
  OK: { bg: 'FFDCFCE7', text: 'FF166534' },
};

const alsDatum = (iso: string): Date | null => {
  if (!iso) return null;
  const [j, m, t] = iso.split('-').map(Number);
  return new Date(Date.UTC(j ?? 1970, (m ?? 1) - 1, t ?? 1));
};

function setzen(z: Cell, wert: string | number | Date | null, format?: string): void {
  z.value = wert === '' ? null : wert;
  if (format && wert instanceof Date) z.numFmt = format;
}

function statusZelle(z: Cell, s: Status | ''): void {
  z.value = s || null;
  if (!s) return;
  z.fill = fuellung(STATUS_FARBE[s].bg);
  z.font = { color: { argb: STATUS_FARBE[s].text }, bold: s !== 'OK' };
}

function kopfzeile(ws: Worksheet, zeile: number, texte: string[], spalte = 1): void {
  texte.forEach((t, i) => {
    const z = ws.getCell(zeile, spalte + i);
    z.value = t;
    z.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    z.fill = fuellung(BLAU);
    z.alignment = { wrapText: true, vertical: 'middle' };
  });
  ws.getRow(zeile).height = 32;
}

function titel(ws: Worksheet, text: string): void {
  const z = ws.getCell('A1');
  z.value = text;
  z.font = { bold: true, size: 14, color: { argb: BLAU } };
}

/** Blattname: höchstens 31 Zeichen, ohne : \ / ? * [ ] */
export function blattName(name: string, vergeben: Set<string>): string {
  let n = name.replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31) || 'Einheit';
  let i = 2;
  while (vergeben.has(n.toLowerCase())) n = `${name.slice(0, 27)} (${i++})`;
  vergeben.add(n.toLowerCase());
  return n;
}

const STATUS_KOEPFE = ['Gesamt', 'OK', 'Bald fällig', 'Überfällig', 'Angaben fehlen'] as const;

function zaehlZeile(ws: Worksheet, zeile: number, spalte: number, z: ReturnType<typeof zaehlen>): void {
  const werte = [z.gesamt, z.OK, z['Bald fällig'], z.Überfällig, z['Angaben fehlen']];
  werte.forEach((w, i) => {
    const c = ws.getCell(zeile, spalte + i);
    c.value = w;
    const s = STATUS_KOEPFE[i];
    if (w > 0 && s && s !== 'Gesamt' && s !== 'OK') {
      statusZelle(c, s);
      c.value = w;
    }
  });
}

// ---------- Ausgabe ----------

/** Spalte X (nach der Vorlage): zugehöriger Pressluftatmer bzw. Lungenautomat (Issue #2) */
export const VERKNUEPFT_KOPF = 'Verknüpft mit\n(Inventar-Nr.)';

export const BESTAND_KOPF = [
  'Inventar-Nr.',
  'Kategorie',
  'Einheit',
  'Hersteller / Typ',
  'Serien-Nr. /\nCharge',
  'Herstelldatum\n(MM.JJJJ)',
  'Lagerart',
  'Letzte\nRegelprüfung',
  'Letzte\n6-Jahres-Revision',
  'Filter:\nVerfalldatum',
  'Flasche:\nletzte TÜV-Prüfung',
  'Bemerkung',
  'Nächste\nRegelprüfung',
  'Nächste\n6-Jahres-Revision',
  'Filter\nhaltbar bis',
  'Nächste\nTÜV-Prüfung',
  'Nächste\nFälligkeit',
  'Tage bis\nFälligkeit',
  'Status\nRegelprüfung',
  'Status\nRevision',
  'Status\nFilter',
  'Status\nTÜV',
  'Gesamtstatus',
  VERKNUEPFT_KOPF,
];

function blattUebersicht(wb: Workbook, b: Bestand, h: string): void {
  const ws = wb.addWorksheet('Übersicht');
  const u = uebersicht(b, h);
  titel(ws, 'Atemschutzgeräte – Prüfterminüberwachung' + (b.name ? ` – ${b.name}` : ''));
  ws.getCell('A2').value =
    'Umluftunabhängige Atemschutzgeräte: Pressluftatmer · Lungenautomaten · Atemanschlüsse (Masken) · Atemschutzfilter · Atemluftflaschen (TÜV) · Regelprüfung und 6-Jahres-Revision';
  ws.getCell('A3').value = 'Stand:';
  setzen(ws.getCell('B3'), alsDatum(h), DATUM);
  if (u.ohneEinheit) {
    ws.getCell('D3').value = `⚠ ${u.ohneEinheit} Position(en) ohne gültige Einheit – bitte im Bestand die Einheit ergänzen`;
    ws.getCell('D3').font = { bold: true, color: { argb: 'FF991B1B' } };
  }
  ws.getCell('A4').value = 'Gesamtbestand\naller Einheiten';
  ws.getCell('A4').font = { bold: true };
  kopfzeile(ws, 4, [...STATUS_KOEPFE], 2);
  zaehlZeile(ws, 5, 2, u.gesamt);
  ws.getCell('A6').value =
    'Überfällig = Frist überschritten · Bald fällig = innerhalb der Vorwarnzeit (siehe „Einstellungen“) · OK = Frist nicht in Sicht · Angaben fehlen = nötiges Datum nicht eingetragen.';

  ws.getCell('A8').value = 'Nach Einheit';
  ws.getCell('A8').font = { bold: true };
  kopfzeile(ws, 9, ['Einheit', ...STATUS_KOEPFE]);
  let r = 10;
  for (const e of u.nachEinheit) {
    ws.getCell(r, 1).value = e.einheit;
    zaehlZeile(ws, r++, 2, e.z);
  }
  ws.getCell(r, 1).value = 'Summe';
  ws.getCell(r, 1).font = { bold: true };
  const summeE = u.nachEinheit.reduce((s, e) => ({ g: s.g + e.z.gesamt, o: s.o + e.z.OK, b: s.b + e.z['Bald fällig'], u: s.u + e.z.Überfällig, a: s.a + e.z['Angaben fehlen'] }), { g: 0, o: 0, b: 0, u: 0, a: 0 });
  [summeE.g, summeE.o, summeE.b, summeE.u, summeE.a].forEach((w, i) => {
    ws.getCell(r, 2 + i).value = w;
    ws.getCell(r, 2 + i).font = { bold: true };
  });

  r += 2;
  ws.getCell(r, 1).value = 'Nach Kategorie';
  ws.getCell(r++, 1).font = { bold: true };
  kopfzeile(ws, r++, ['Kategorie', ...STATUS_KOEPFE]);
  for (const k of u.nachKategorie) {
    ws.getCell(r, 1).value = k.kategorie.name;
    zaehlZeile(ws, r++, 2, k.z);
  }

  r += 2;
  ws.getCell(r, 1).value = `Die ${DRINGENDSTE_ANZAHL} dringendsten Positionen (überfällig und fehlende Angaben zuerst, danach nach Fälligkeit)`;
  ws.getCell(r++, 1).font = { bold: true };
  kopfzeile(ws, r++, ['Nr.', 'Einheit', 'Inventar-Nr.', 'Kategorie', 'Hersteller / Typ', 'Nächste Fälligkeit', 'Tage bis\nFälligkeit', 'Status']);
  u.dringendste.forEach((a, i) => {
    ws.getCell(r, 1).value = i + 1;
    ws.getCell(r, 2).value = a.position.einheit;
    ws.getCell(r, 3).value = a.position.kennung;
    ws.getCell(r, 4).value = a.kategorie?.name ?? '';
    ws.getCell(r, 5).value = a.position.typ;
    setzen(ws.getCell(r, 6), alsDatum(a.naechste), DATUM);
    ws.getCell(r, 7).value = a.tage;
    statusZelle(ws.getCell(r, 8), a.status);
    r++;
  });
  [16, 12, 14, 26, 34, 14, 10, 15].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

function blattBestand(wb: Workbook, b: Bestand, h: string): void {
  const ws = wb.addWorksheet('Bestand', { views: [{ state: 'frozen', ySplit: 5, xSplit: 1 }] });
  titel(ws, 'Bestand – Atemschutzgeräte und Zubehör');
  ws.getCell('A2').value =
    'Erzeugt mit der App „Atemschutz-Prüftermine“. Eingabespalten A–L (EINGABE); die Spalten M–W sind zum Stand berechnet. Die Datei kann in der App wieder eingelesen werden.';
  ws.getCell('A3').value =
    'Filter: nur das Verfalldatum. Atemluftflasche: nur die letzte TÜV-Prüfung. Alle anderen Kategorien: Herstelldatum, letzte Regelprüfung, ggf. letzte 6-Jahres-Revision.';
  ws.getCell('A4').value = 'EINGABE';
  ws.getCell('M4').value = `BERECHNET – Stand ${h.split('-').reverse().join('.')}`;
  ws.getCell('X4').value = 'ZUSAMMENGEHÖRIG (Pressluftatmer ↔ Lungenautomat)';
  ws.getCell('X4').font = { bold: true };
  ws.getCell('A4').font = ws.getCell('M4').font = { bold: true };
  kopfzeile(ws, 5, BESTAND_KOPF);
  ws.getRow(5).height = 44;
  ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: BESTAND_KOPF.length } };
  alleAuswerten(b, h).forEach((a, i) => {
    const r = 6 + i;
    const p = a.position;
    const z = (s: number): Cell => ws.getCell(r, s);
    setzen(z(1), p.kennung);
    setzen(z(2), a.kategorie?.name ?? '');
    setzen(z(3), p.einheit);
    setzen(z(4), p.typ);
    setzen(z(5), p.serie);
    setzen(z(6), alsDatum(p.herstellung), MONAT);
    setzen(z(7), p.lagerart);
    setzen(z(8), alsDatum(p.regel), DATUM);
    setzen(z(9), alsDatum(p.revision), DATUM);
    setzen(z(10), alsDatum(p.filterVerfall), DATUM);
    setzen(z(11), alsDatum(p.tuev), DATUM);
    setzen(z(12), p.bemerkung);
    setzen(z(13), alsDatum(a.regel.datum), DATUM);
    setzen(z(14), alsDatum(a.revision.datum), DATUM);
    setzen(z(15), alsDatum(a.filter.datum), DATUM);
    setzen(z(16), alsDatum(a.tuev.datum), DATUM);
    setzen(z(17), alsDatum(a.naechste), DATUM);
    z(18).value = a.tage;
    statusZelle(z(19), a.regel.status);
    statusZelle(z(20), a.revision.status);
    statusZelle(z(21), a.filter.status);
    statusZelle(z(22), a.tuev.status);
    statusZelle(z(23), a.status);
    setzen(z(24), partner(b, p)?.kennung ?? '');
  });
  [16, 26, 10, 32, 14, 12, 10, 13, 13, 13, 13, 28, 13, 13, 13, 13, 13, 9, 14, 14, 14, 14, 15, 16].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

function blattEinheit(wb: Workbook, name: string, einheit: string, liste: Auswertung[], h: string): void {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 8 }] });
  titel(ws, `Einheit: ${einheit}`);
  ws.getCell('A2').value = 'Stand:';
  setzen(ws.getCell('B2'), alsDatum(h), DATUM);
  ws.getCell('A4').value = 'Status\nder Einheit';
  ws.getCell('A4').font = { bold: true };
  kopfzeile(ws, 4, [...STATUS_KOEPFE], 3);
  zaehlZeile(ws, 5, 3, zaehlen(liste));
  ws.getCell('A6').value = 'Sortiert nach Dringlichkeit: überfällig → Angaben fehlen → bald fällig → OK.';
  kopfzeile(ws, 8, ['Nr.', 'Inventar-Nr.', 'Kategorie', 'Hersteller / Typ', 'Serien-Nr. / Charge', 'Nächste\nRegelprüfung', 'Nächste\n6-Jahres-Revision', 'Filter\nhaltbar bis', 'Nächste\nTÜV-Prüfung', 'Nächste\nFälligkeit', 'Tage bis\nFälligkeit', 'Status']);
  nachDringlichkeit(liste).forEach((a, i) => {
    const r = 9 + i;
    ws.getCell(r, 1).value = i + 1;
    ws.getCell(r, 2).value = a.position.kennung || null;
    ws.getCell(r, 3).value = a.kategorie?.name ?? null;
    ws.getCell(r, 4).value = a.position.typ || null;
    ws.getCell(r, 5).value = a.position.serie || null;
    setzen(ws.getCell(r, 6), alsDatum(a.regel.datum), DATUM);
    setzen(ws.getCell(r, 7), alsDatum(a.revision.datum), DATUM);
    setzen(ws.getCell(r, 8), alsDatum(a.filter.datum), DATUM);
    setzen(ws.getCell(r, 9), alsDatum(a.tuev.datum), DATUM);
    setzen(ws.getCell(r, 10), alsDatum(a.naechste), DATUM);
    ws.getCell(r, 11).value = a.tage;
    statusZelle(ws.getCell(r, 12), a.status);
  });
  [6, 16, 26, 32, 16, 13, 13, 13, 13, 13, 10, 15].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

function blattEinstellungen(wb: Workbook, b: Bestand): void {
  const ws = wb.addWorksheet('Einstellungen');
  titel(ws, 'Einstellungen, Fristen und Grundlagen');
  ws.getCell('A2').value = 'Erzeugt mit der App „Atemschutz-Prüftermine“. Änderungen bitte in der App unter „Einstellungen“ vornehmen.';
  ws.getCell('A6').value = '1. Fristen und Vorwarnzeiten je Kategorie';
  ws.getCell('A6').font = { bold: true };
  ws.getCell('A7').value = FRISTEN_GRUNDLAGE;
  kopfzeile(ws, 8, [
    'Kategorie',
    'Regelprüfung\nmobil gelagert\n[Monate]',
    'Regelprüfung\nstationär gelagert\n[Monate]',
    '6-Jahres-Revision\n[Monate]',
    'TÜV-Prüfung\n(Druckbehälter)\n[Monate]',
    'Vorwarnzeit\nRegelprüfung\n[Tage]',
    'Vorwarnzeit Revision /\nHaltbarkeit / TÜV\n[Tage]',
    'Hinweis',
    'Verfalldatum\nüberwachen',
  ]);
  ws.getRow(8).height = 58;
  const ks = b.einstellungen.kategorien;
  ks.forEach((k, i) => {
    const r = 9 + i;
    const w = [k.name, k.regelMobil, k.regelStationaer, k.revision, k.tuev, k.vorwarnRegel, k.vorwarnSonst, k.hinweis, k.verfall ? 'ja' : ''];
    w.forEach((x, s) => (ws.getCell(r, s + 1).value = x === 0 || x === '' ? null : x));
  });
  let r = 9 + ks.length;
  ws.getCell(r, 1).value = 'Leere Zelle = Prüfung für diese Kategorie nicht anzuwenden.';
  r += 2;
  ws.getCell(r, 1).value = '2. Einheiten';
  ws.getCell(r++, 1).font = { bold: true };
  kopfzeile(ws, r++, ['Einheit']);
  for (const e of b.einstellungen.einheiten) ws.getCell(r++, 1).value = e;
  r += 2;
  ws.getCell(r, 1).value = '3. Lagerart';
  ws.getCell(r++, 1).font = { bold: true };
  ws.getCell(r, 1).value = 'mobil';
  ws.getCell(r++, 2).value = LAGERART_HINWEIS;
  ws.getCell(r++, 1).value = 'stationär';
  r += 2;
  ws.getCell(r, 1).value = '4. Grundlagen und Hinweise';
  ws.getCell(r++, 1).font = { bold: true };
  for (const g of GRUNDLAGEN) ws.getCell(r++, 1).value = '• ' + g;
  [30, 14, 14, 14, 14, 14, 16, 60, 13].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

/** Excel-Datei des Bestands (Stand = heute) */
export async function excelErzeugen(b: Bestand, jetzt = new Date()): Promise<Blob> {
  const E = await exceljs();
  const wb = new E.Workbook();
  wb.creator = 'TZ-App Atemschutz-Prüftermine';
  wb.created = jetzt;
  const h = heute(jetzt);
  blattUebersicht(wb, b, h);
  blattBestand(wb, b, h);
  const vergeben = new Set(['übersicht', 'bestand', 'einstellungen']);
  const alle = alleAuswerten(b, h);
  for (const e of b.einstellungen.einheiten) blattEinheit(wb, blattName(e, vergeben), e, alle.filter((a) => a.position.einheit === e), h);
  blattEinstellungen(wb, b);
  const puffer = await wb.xlsx.writeBuffer();
  return new Blob([puffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- Einlesen ----------

function zellText(z: Cell | undefined): string {
  const v = z?.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return '';
  if (typeof v === 'object') {
    const o = v as { result?: unknown; richText?: { text: string }[]; text?: unknown };
    if (o.richText) return o.richText.map((t) => t.text).join('').trim();
    if (o.text !== undefined) return String(o.text).trim();
    if (o.result !== undefined && o.result !== null && !(o.result instanceof Date)) return String(o.result).trim();
    return '';
  }
  return String(v).trim();
}

const iso = (j: number, m: number, t: number): string => `${String(j).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(t).padStart(2, '0')}`;

/** Datum aus einer Zelle: Excel-Datum, Seriennummer oder Text TT.MM.JJJJ / MM.JJJJ / JJJJ-MM-TT */
export function zellDatum(z: Cell | undefined, nurMonat = false): string {
  let v: unknown = z?.value;
  if (v && typeof v === 'object' && !(v instanceof Date) && 'result' in v) v = (v as { result: unknown }).result;
  let d = '';
  if (v instanceof Date) d = iso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  else if (typeof v === 'number' && v > 0) {
    const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    d = iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  } else if (typeof v === 'string') {
    const s = v.trim();
    let m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/);
    if (m) d = iso(Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1]));
    else if ((m = s.match(/^(\d{1,2})[./](\d{4})$/))) d = iso(Number(m[2]), Number(m[1]), 1);
    else if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) d = iso(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  if (d && nurMonat) d = d.slice(0, 8) + '01';
  return d;
}

const zahlAus = (z: Cell | undefined): number => {
  const t = zellText(z).replace(',', '.');
  const n = Number(t);
  return t && Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

function einstellungenLesen(ws: Worksheet | undefined): { kategorien: Kategorie[]; einheiten: string[] } | null {
  if (!ws) return null;
  let katKopf = 0;
  let einKopf = 0;
  ws.eachRow((row, nr) => {
    const a = zellText(row.getCell(1));
    if (a === 'Kategorie' && !katKopf) katKopf = nr;
    if (a === 'Einheit' && !einKopf) einKopf = nr;
  });
  if (!katKopf) return null;
  const verfallSpalte = zellText(ws.getCell(katKopf, 9)).toLowerCase().startsWith('verfall');
  const kategorien: Kategorie[] = [];
  for (let r = katKopf + 1; ; r++) {
    const name = zellText(ws.getCell(r, 1));
    if (!name || name.startsWith('Die Kategorienamen') || name.startsWith('Leere Zelle')) break;
    const vorgabe = KATEGORIEN_VORGABE.find((k) => k.name === name);
    kategorien.push({
      id: vorgabe?.id ?? neueId(),
      name,
      regelMobil: zahlAus(ws.getCell(r, 2)),
      regelStationaer: zahlAus(ws.getCell(r, 3)),
      revision: zahlAus(ws.getCell(r, 4)),
      tuev: zahlAus(ws.getCell(r, 5)),
      vorwarnRegel: zahlAus(ws.getCell(r, 6)),
      vorwarnSonst: zahlAus(ws.getCell(r, 7)),
      hinweis: zellText(ws.getCell(r, 8)),
      verfall: verfallSpalte ? zellText(ws.getCell(r, 9)).toLowerCase() === 'ja' : vorgabe ? vorgabe.verfall : /filter/i.test(name),
    });
  }
  const einheiten: string[] = [];
  if (einKopf) for (let r = einKopf + 1; zellText(ws.getCell(r, 1)); r++) einheiten.push(zellText(ws.getCell(r, 1)));
  return kategorien.length ? { kategorien, einheiten } : null;
}

export interface ExcelErgebnis {
  bestand: Bestand;
  /** Kategorienamen aus dem Bestand, die in den Einstellungen fehlen */
  unbekannteKategorien: string[];
}

/** Liest eine Excel-Datei im Aufbau der Vorlage als neuen Bestand. */
export async function excelLesen(daten: ArrayBuffer, name: string): Promise<ExcelErgebnis> {
  const E = await exceljs();
  const wb = new E.Workbook();
  try {
    await wb.xlsx.load(daten);
  } catch {
    throw new Error('Die Datei ist keine lesbare Excel-Datei (.xlsx).');
  }
  const ws = wb.getWorksheet('Bestand');
  if (!ws) throw new Error('Das Blatt „Bestand“ fehlt – die Datei hat nicht den Aufbau der Vorlage.');
  // Spalte A heißt in der bisherigen Vorlage „Kennung / Inventar-Nr.“, in Dateien der App „Inventar-Nr.“ (Issue #3)
  if (!/^(Kennung|Inventar-Nr)/.test(zellText(ws.getCell(5, 1))) || zellText(ws.getCell(5, 2)) !== 'Kategorie') {
    throw new Error('Im Blatt „Bestand“ stehen in Zeile 5 nicht die Spalten der Vorlage (Inventar-Nr., Kategorie, Einheit …).');
  }
  const b = neuerBestand(name);
  const einst = einstellungenLesen(wb.getWorksheet('Einstellungen'));
  if (einst) {
    b.einstellungen.kategorien = einst.kategorien;
    if (einst.einheiten.length) b.einstellungen.einheiten = einst.einheiten;
  }
  b.einstellungen.geaendert = new Date().toISOString();
  const unbekannt = new Set<string>();
  const positionen: Position[] = [];
  // Spalte X nur, wenn sie von der App stammt (in der Vorlage steht dort eine Hilfsspalte)
  const mitVerknuepfung = zellText(ws.getCell(5, 24)).startsWith('Verknüpft mit');
  const partnerKennung = new Map<Position, string>();
  const letzte = ws.rowCount;
  for (let r = 6; r <= letzte; r++) {
    const z = (s: number): Cell => ws.getCell(r, s);
    const texte = [1, 2, 3, 4, 5, 7, 12].map((s) => zellText(z(s)));
    const daten = [6, 8, 9, 10, 11].map((s) => zellDatum(z(s)));
    if (![...texte, ...daten].some(Boolean)) continue;
    const katName = zellText(z(2));
    const kat = b.einstellungen.kategorien.find((k) => k.name === katName);
    if (katName && !kat) unbekannt.add(katName);
    const lager = zellText(z(7));
    const p = neuePosition({
      kennung: zellText(z(1)),
      kategorie: kat?.id ?? '',
      einheit: zellText(z(3)),
      typ: zellText(z(4)),
      serie: zellText(z(5)),
      herstellung: zellDatum(z(6), true),
      lagerart: (lager === 'stationär' ? 'stationär' : 'mobil') as Lagerart,
      regel: zellDatum(z(8)),
      revision: zellDatum(z(9)),
      filterVerfall: zellDatum(z(10)),
      tuev: zellDatum(z(11)),
      bemerkung: zellText(z(12)),
    });
    positionen.push(p);
    if (mitVerknuepfung && p.kategorie === KAT_LA && zellText(z(24))) partnerKennung.set(p, zellText(z(24)));
  }
  // Lungenautomat → Pressluftatmer über die Inventar-Nr. (bei mehreren gleichen Inventar-Nr. die derselben Einheit)
  for (const [la, kennung] of partnerKennung) {
    let pas = positionen.filter((x) => x.kategorie === KAT_PA && x.kennung === kennung);
    if (pas.length > 1) pas = pas.filter((x) => x.einheit === la.einheit);
    if (pas.length === 1 && pas[0]) la.pressluftatmer = pas[0].id;
  }
  if (!positionen.length) throw new Error('Im Blatt „Bestand“ stehen ab Zeile 6 keine Positionen.');
  b.positionen = positionen;
  return { bestand: b, unbekannteKategorien: [...unbekannt] };
}
