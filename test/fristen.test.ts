import { describe, expect, it } from 'vitest';
import { neuePosition, neuerBestand, pruefungEintragen, zusammenfuehren } from '../src/bestand';
import { TeileSammler, dateiInhalt, dateiLesen, lesen, linkFuer, qrInhalte } from '../src/codec';
import { auswerten, edate, nachDringlichkeit, uebersicht, alleAuswerten } from '../src/fristen';
import { KATEGORIEN_VORGABE } from '../src/vorgaben';

const K = KATEGORIEN_VORGABE;

describe('EDATE wie Excel', () => {
  it('addiert Monate und begrenzt auf das Monatsende', () => {
    expect(edate('2026-05-01', 6)).toBe('2026-11-01');
    expect(edate('2026-01-31', 1)).toBe('2026-02-28');
    expect(edate('2024-01-31', 1)).toBe('2024-02-29');
    expect(edate('2026-08-31', 72)).toBe('2032-08-31');
    expect(edate('2026-11-15', 2)).toBe('2027-01-15');
  });
});

describe('Status wie Vorlage', () => {
  const h = '2026-12-03';
  it('Pressluftatmer: Regelprüfung überfällig, Revision ab Herstelldatum', () => {
    const a = auswerten(neuePosition({ kategorie: 'pa', herstellung: '2026-01-01', regel: '2026-05-01' }), K, h);
    expect(a.regel).toEqual({ datum: '2026-11-01', status: 'Überfällig' });
    expect(a.revision).toEqual({ datum: '2032-01-01', status: 'OK' });
    expect(a.status).toBe('Überfällig');
    expect(a.naechste).toBe('2026-11-01');
    expect(a.tage).toBe(-32);
  });
  it('Vorwarnzeit inklusive', () => {
    const a = auswerten(neuePosition({ kategorie: 'la', herstellung: '2026-01-01', regel: '2026-07-02' }), K, h);
    expect(a.regel.datum).toBe('2027-01-02'); // genau 30 Tage
    expect(a.regel.status).toBe('Bald fällig');
    expect(auswerten(neuePosition({ kategorie: 'la', herstellung: '2026-01-01', regel: '2026-07-03' }), K, h).regel.status).toBe('OK');
  });
  it('stationär: längeres Intervall', () => {
    const a = auswerten(neuePosition({ kategorie: 'maske', lagerart: 'stationär', herstellung: '2026-01-01', regel: '2026-07-01' }), K, h);
    expect(a.regel.datum).toBe('2028-07-01');
    expect(a.status).toBe('OK');
  });
  it('Flasche ohne TÜV-Datum: Angaben fehlen, keine Fälligkeit', () => {
    const a = auswerten(neuePosition({ kategorie: 'flasche' }), K, h);
    expect(a.status).toBe('Angaben fehlen');
    expect(a.naechste).toBe('');
    expect(a.regel.status).toBe('');
  });
  it('Filter: Verfalldatum', () => {
    expect(auswerten(neuePosition({ kategorie: 'filter', filterVerfall: '2029-02-01' }), K, h).status).toBe('OK');
    expect(auswerten(neuePosition({ kategorie: 'filter', filterVerfall: '2027-01-15' }), K, h).status).toBe('Bald fällig');
  });
  it('ohne Kategorie: Angaben fehlen', () => {
    expect(auswerten(neuePosition({}), K, h).status).toBe('Angaben fehlen');
  });
  it('Dringlichkeit: Überfällig, Angaben fehlen, Bald fällig, OK', () => {
    const b = neuerBestand('T');
    b.positionen = [
      neuePosition({ kennung: 'ok', kategorie: 'filter', filterVerfall: '2029-01-01', einheit: 'B' }),
      neuePosition({ kennung: 'bald', kategorie: 'filter', filterVerfall: '2027-01-01', einheit: 'B' }),
      neuePosition({ kennung: 'fehlt', kategorie: 'flasche', einheit: 'X' }),
      neuePosition({ kennung: 'ueber', kategorie: 'filter', filterVerfall: '2026-01-01', einheit: 'B' }),
    ];
    expect(nachDringlichkeit(alleAuswerten(b, h)).map((a) => a.position.kennung)).toEqual(['ueber', 'fehlt', 'bald', 'ok']);
    const u = uebersicht(b, h);
    expect(u.ohneEinheit).toBe(1);
    expect(u.gesamt.gesamt).toBe(4);
  });
});

describe('Prüfung eintragen und zusammenführen', () => {
  it('schreibt das Datum fort, älteres nur in den Verlauf', () => {
    const p = neuePosition({ kategorie: 'pa', regel: '2026-05-01' });
    expect(pruefungEintragen(p, 'regel', '2026-12-01', 'Max', '')).toBe(true);
    expect(p.regel).toBe('2026-12-01');
    expect(pruefungEintragen(p, 'regel', '2026-06-01', 'Max', '')).toBe(false);
    expect(p.regel).toBe('2026-12-01');
    expect(p.verlauf).toHaveLength(2);
  });
  it('führt zwei Fassungen ohne Verlust zusammen', () => {
    const a = neuerBestand('A');
    const p = neuePosition({ kennung: '1', kategorie: 'pa', geaendert: '2026-01-01T00:00:00.000Z' });
    p.geaendert = '2026-01-01T00:00:00.000Z';
    a.positionen = [p];
    const b = structuredClone(a);
    const pb = b.positionen[0];
    if (!pb) throw new Error();
    pruefungEintragen(pb, 'regel', '2026-12-01', 'X', '', new Date('2026-12-02T00:00:00Z'));
    pruefungEintragen(p, 'revision', '2026-11-01', 'Y', '', new Date('2026-11-02T00:00:00Z'));
    b.positionen.push(neuePosition({ kennung: '2', kategorie: 'filter' }));
    const r = zusammenfuehren(a, b);
    expect(r.neu).toBe(1);
    expect(r.bestand.positionen).toHaveLength(2);
    expect(r.bestand.positionen[0]?.regel).toBe('2026-12-01');
    expect(r.bestand.positionen[0]?.verlauf).toHaveLength(2);
  });
  it('Löschen setzt sich durch, wenn es jünger ist', () => {
    const a = neuerBestand('A');
    const p = neuePosition({ kategorie: 'pa' });
    p.geaendert = '2026-01-01T00:00:00.000Z';
    a.positionen = [p];
    const b = structuredClone(a);
    const q = b.positionen[0];
    if (!q) throw new Error();
    q.geloescht = q.geaendert = '2026-02-01T00:00:00.000Z';
    expect(zusammenfuehren(a, b).bestand.positionen[0]?.geloescht).toBeTruthy();
  });
});

describe('Weitergabe', () => {
  const b = neuerBestand('OV Test');
  for (let i = 0; i < 120; i++) {
    const p = neuePosition({ kennung: `0028-${String(i).padStart(6, '0')}`, kategorie: 'pa', einheit: 'B', typ: 'DRÄGER - PSS AirBoss Active', serie: `BSWE-${1000 + i}`, herstellung: '2026-01-01', regel: '2026-05-01' });
    pruefungEintragen(p, 'regel', '2026-11-01', 'Gerätewart', 'ok');
    b.positionen.push(p);
  }
  it('Link enthält alles inkl. Verlauf', () => {
    const g = lesen(linkFuer(b));
    if (g.art !== 'bestand') throw new Error();
    expect(g.bestand.positionen).toHaveLength(120);
    expect(g.bestand.positionen[5]?.verlauf).toHaveLength(1);
    expect(g.bestand.positionen[5]?.serie).toBe('BSWE-1005');
    expect(g.bestand.name).toBe('OV Test');
  });
  it('mehrteilige QR-Codes ohne Verlauf', () => {
    const codes = qrInhalte(b);
    expect(codes.length).toBeGreaterThan(1);
    expect(codes.every((c) => c.startsWith('https://atemschutzprueftermine.tz-lehrte.de/#q='))).toBe(true);
    const s = new TeileSammler();
    let erg;
    for (const c of [...codes].reverse()) {
      const g = lesen(c);
      if (g.art === 'teil') erg = s.hinzu(g.teil);
    }
    expect(erg?.bestand?.positionen).toHaveLength(120);
    expect(erg?.bestand?.positionen[0]?.verlauf).toHaveLength(0);
  });
  it('App-Datei', () => {
    expect(dateiLesen(dateiInhalt([b]))[0]?.positionen).toHaveLength(120);
    expect(() => dateiLesen('{"format":"anders"}')).toThrow();
  });
});
