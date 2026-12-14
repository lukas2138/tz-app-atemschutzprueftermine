import { describe, expect, it } from 'vitest';
import { neuePosition, neuerBestand, zusammenfuehren } from '../src/bestand';
import { lesen, linkFuer, qrInhalte, TeileSammler } from '../src/codec';
import { excelErzeugen, excelLesen } from '../src/excel';
import { loesen, paare, partner, verknuepfen } from '../src/verknuepfung';

function bestand() {
  const b = neuerBestand('T');
  const pa1 = neuePosition({ kennung: 'PA-1', kategorie: 'pa', einheit: 'B' });
  const pa2 = neuePosition({ kennung: 'PA-2', kategorie: 'pa', einheit: 'B' });
  const la1 = neuePosition({ kennung: 'LA-1', kategorie: 'la', einheit: 'B' });
  const la2 = neuePosition({ kennung: 'LA-2', kategorie: 'la', einheit: 'B' });
  const maske = neuePosition({ kennung: 'M-1', kategorie: 'maske', einheit: 'B' });
  b.positionen = [pa1, pa2, la1, la2, maske];
  return { b, pa1, pa2, la1, la2, maske };
}

describe('Verknüpfung Lungenautomat ↔ Pressluftatmer', () => {
  it('beide Seiten sehen den Partner', () => {
    const { b, pa1, la1, maske } = bestand();
    verknuepfen(b, la1.id, pa1.id);
    expect(partner(b, la1)?.kennung).toBe('PA-1');
    expect(partner(b, pa1)?.kennung).toBe('LA-1');
    expect(partner(b, maske)).toBeUndefined();
    expect(paare(b)).toHaveLength(1);
  });
  it('1:1 – neue Zuordnung löst die bisherige', () => {
    const { b, pa1, pa2, la1, la2 } = bestand();
    verknuepfen(b, la1.id, pa1.id);
    const g = verknuepfen(b, la2.id, pa1.id);
    expect(g.map((p) => p.kennung).sort()).toEqual(['LA-1', 'LA-2']);
    expect(partner(b, pa1)?.kennung).toBe('LA-2');
    expect(partner(b, la1)).toBeUndefined();
    verknuepfen(b, la2.id, pa2.id);
    expect(partner(b, pa1)).toBeUndefined();
    expect(partner(b, pa2)?.kennung).toBe('LA-2');
  });
  it('nur Lungenautomat → Pressluftatmer', () => {
    const { b, pa1, maske } = bestand();
    expect(verknuepfen(b, maske.id, pa1.id)).toEqual([]);
  });
  it('Löschen löst die Verknüpfung, gelöschter Partner zählt nicht', () => {
    const { b, pa1, la1 } = bestand();
    verknuepfen(b, la1.id, pa1.id);
    pa1.geloescht = new Date().toISOString();
    expect(partner(b, la1)).toBeUndefined();
    loesen(b, pa1);
    expect(la1.pressluftatmer).toBe('');
  });
  it('geht über Link, QR-Code und Zusammenführen mit', () => {
    const { b, pa1, la1 } = bestand();
    verknuepfen(b, la1.id, pa1.id);
    const g = lesen(linkFuer(b));
    if (g.art !== 'bestand') throw new Error();
    expect(paare(g.bestand).map((x) => [x.pa.kennung, x.la.kennung])).toEqual([['PA-1', 'LA-1']]);
    const s = new TeileSammler();
    let ueber = null;
    for (const c of qrInhalte(b)) {
      const t = lesen(c);
      ueber = t.art === 'bestand' ? t.bestand : (s.hinzu(t.teil).bestand ?? null);
    }
    expect(ueber && paare(ueber)).toHaveLength(1);
    const ohne = structuredClone(b);
    for (const p of ohne.positionen) p.pressluftatmer = '';
    expect(paare(zusammenfuehren(ohne, b).bestand)).toHaveLength(0); // gleich alt → lokale Fassung bleibt
    const la = b.positionen.find((p) => p.kennung === 'LA-1');
    if (la) la.geaendert = new Date(Date.now() + 1000).toISOString();
    expect(paare(zusammenfuehren(ohne, b).bestand)).toHaveLength(1);
  });
  it('alte Links ohne Feld bleiben lesbar', () => {
    const { b } = bestand();
    const g = lesen(linkFuer(b));
    if (g.art !== 'bestand') throw new Error();
    expect(g.bestand.positionen.every((p) => p.pressluftatmer === '')).toBe(true);
  });
  it('Excel: Spalte „Verknüpft mit“ wird ausgegeben und wieder eingelesen', async () => {
    const { b, pa2, la1 } = bestand();
    verknuepfen(b, la1.id, pa2.id);
    const r = await excelLesen(await (await excelErzeugen(b)).arrayBuffer(), 'x');
    expect(paare(r.bestand).map((x) => [x.pa.kennung, x.la.kennung])).toEqual([['PA-2', 'LA-1']]);
  });
});
