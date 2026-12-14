import { describe, expect, it } from 'vitest';
import { neuePosition, neuerBestand } from '../src/bestand';
import { excelErzeugen, excelLesen } from '../src/excel';
import { datenAuslesen } from '../src/pdfdaten';
import { PDF_DATEN_PRUEFTERMINE, dateiLesen } from '../src/codec';
import { pdfErzeugen } from '../src/pdf';

const b = neuerBestand('OV Test');
b.positionen = [
  neuePosition({ kennung: '0028-009712', kategorie: 'pa', einheit: 'B', typ: 'DRÄGER - PSS AirBoss Active', serie: 'BSWE-1942', herstellung: '2026-01-01', regel: '2026-05-01', bemerkung: 'StAN' }),
  neuePosition({ kennung: 'AF-01', kategorie: 'filter', einheit: 'FGr N', filterVerfall: '2029-02-01' }),
  neuePosition({ kennung: '0034-000180', kategorie: 'flasche', einheit: 'B', serie: '40033', tuev: '2022-05-01', lagerart: 'mobil' }),
  neuePosition({ kennung: 'X', kategorie: 'maske', einheit: 'Unbekannt', lagerart: 'stationär', regel: '2026-07-01' }),
];
b.einstellungen.einheiten.push('FGr E');

describe('Excel', () => {
  it('Ausgabe im Aufbau der Vorlage lässt sich wieder einlesen', async () => {
    const blob = await excelErzeugen(b, new Date('2026-12-14T10:00:00'));
    const r = await excelLesen(await blob.arrayBuffer(), 'neu');
    expect(r.unbekannteKategorien).toEqual([]);
    expect(r.bestand.einstellungen.einheiten).toEqual(b.einstellungen.einheiten);
    expect(r.bestand.einstellungen.kategorien.map((k) => [k.id, k.regelStationaer, k.verfall])).toEqual(b.einstellungen.kategorien.map((k) => [k.id, k.regelStationaer, k.verfall]));
    const felder = (p: (typeof b.positionen)[number]): unknown[] => [p.kennung, p.kategorie, p.einheit, p.typ, p.serie, p.herstellung, p.lagerart, p.regel, p.revision, p.filterVerfall, p.tuev, p.bemerkung];
    expect(r.bestand.positionen.map(felder)).toEqual(b.positionen.map(felder));
  });
  it('lehnt fremde Dateien ab', async () => {
    await expect(excelLesen(new TextEncoder().encode('kein excel').buffer as ArrayBuffer, 'x')).rejects.toThrow();
  });
});

describe('PDF', () => {
  it('enthält die Daten zum Wiedereinlesen', async () => {
    const pdf = await pdfErzeugen(b, new Date('2026-12-14T10:00:00'));
    const json = await datenAuslesen(pdf, PDF_DATEN_PRUEFTERMINE);
    expect(dateiLesen(json ?? '')[0]?.positionen).toHaveLength(4);
  });
});

describe('Excel: Spaltenkopf der bisherigen Vorlage (Issue #3)', () => {
  it('liest „Kennung / Inventar-Nr.“ und „Inventar-Nr.“', async () => {
    const ExcelJS = await import('exceljs');
    const E = (ExcelJS as unknown as { Workbook?: unknown }).Workbook ? ExcelJS : (ExcelJS as unknown as { default: typeof ExcelJS }).default;
    const wb = new E.Workbook();
    await wb.xlsx.load(await (await excelErzeugen(b)).arrayBuffer());
    const ws = wb.getWorksheet('Bestand');
    expect(ws?.getCell('A5').value).toBe('Inventar-Nr.');
    if (ws) ws.getCell('A5').value = 'Kennung /\nInventar-Nr.';
    const r = await excelLesen((await wb.xlsx.writeBuffer()) as ArrayBuffer, 'alt');
    expect(r.bestand.positionen.map((p) => p.kennung)).toEqual(b.positionen.map((p) => p.kennung));
  });
});
