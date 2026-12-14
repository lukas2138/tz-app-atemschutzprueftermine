// Fristberechnung – entspricht den Formeln der Excel-Vorlage, Blatt „Bestand“, Spalten M bis AF:
//   M  Nächste Regelprüfung      = EDATE(letzte Regelprüfung; Intervall mobil bzw. stationär)
//   N  Nächste 6-Jahres-Revision = EDATE(letzte Revision, sonst Herstelldatum; Intervall Revision)
//   O  Filter haltbar bis        = Verfalldatum (nur Kategorie mit Verfalldatum)
//   P  Nächste TÜV-Prüfung       = EDATE(letzte TÜV-Prüfung; Intervall TÜV)
//   Q  Nächste Fälligkeit        = frühestes Datum aus M–P (leer bei „Angaben fehlen“)
//   R  Tage bis Fälligkeit       = Q − heute
//   S–V Status je Prüfung, W Gesamtstatus: Überfällig vor Angaben fehlen vor Bald fällig vor OK
// Ein Intervall 0 bedeutet: Prüfung für diese Kategorie nicht anzuwenden.

import type { Bestand, Kategorie, Position } from './typen';

export type Status = 'Überfällig' | 'Angaben fehlen' | 'Bald fällig' | 'OK';
export const STATUS_REIHENFOLGE: Status[] = ['Überfällig', 'Angaben fehlen', 'Bald fällig', 'OK'];
/** Reihenfolge der Spalten in Übersicht und Einheiten (wie Vorlage) */
export const STATUS_SPALTEN: Status[] = ['OK', 'Bald fällig', 'Überfällig', 'Angaben fehlen'];

export interface Teilfrist {
  /** nächster Termin JJJJ-MM-TT, '' = nicht berechenbar */
  datum: string;
  /** '' = für diese Kategorie nicht anzuwenden */
  status: Status | '';
}

export interface Auswertung {
  position: Position;
  kategorie: Kategorie | undefined;
  regel: Teilfrist;
  revision: Teilfrist;
  filter: Teilfrist;
  tuev: Teilfrist;
  /** Nächste Fälligkeit */
  naechste: string;
  /** Tage bis Fälligkeit (null, wenn keine Fälligkeit) */
  tage: number | null;
  status: Status;
  /** Regelprüfungs-Intervall, das wegen der Lagerart gilt */
  regelIntervall: number;
}

const tag = (iso: string): number => {
  const [j, m, t] = iso.split('-').map(Number);
  return Date.UTC(j ?? 1970, (m ?? 1) - 1, t ?? 1) / 86400000;
};

/** Heutiges Datum (Ortszeit) als JJJJ-MM-TT */
export function heute(jetzt = new Date()): string {
  const z = (n: number): string => String(n).padStart(2, '0');
  return `${jetzt.getFullYear()}-${z(jetzt.getMonth() + 1)}-${z(jetzt.getDate())}`;
}

/** Tage von a bis b */
export function tageZwischen(a: string, b: string): number {
  return Math.round(tag(b) - tag(a));
}

/** EDATE wie in Excel: Monate addieren, Tag auf das Monatsende begrenzen (31.01. + 1 Monat = 28./29.02.). */
export function edate(iso: string, monate: number): string {
  const [j, m, t] = iso.split('-').map(Number);
  const gesamt = (j ?? 1970) * 12 + ((m ?? 1) - 1) + monate;
  const jahr = Math.floor(gesamt / 12);
  const monat = gesamt - jahr * 12;
  const letzter = new Date(Date.UTC(jahr, monat + 1, 0)).getUTCDate();
  const z = (n: number): string => String(n).padStart(2, '0');
  return `${String(jahr).padStart(4, '0')}-${z(monat + 1)}-${z(Math.min(t ?? 1, letzter))}`;
}

function bewerten(datum: string, h: string, vorwarn: number): Status {
  if (!datum) return 'Angaben fehlen';
  if (datum < h) return 'Überfällig';
  if (tageZwischen(h, datum) <= vorwarn) return 'Bald fällig';
  return 'OK';
}

export function auswerten(p: Position, kategorien: Kategorie[], h: string): Auswertung {
  const k = kategorien.find((x) => x.id === p.kategorie);
  const leer: Teilfrist = { datum: '', status: '' };
  if (!k) {
    // Kategorie fehlt oder ist unbekannt → Angaben fehlen (in der App ist die Kategorie Pflicht)
    return { position: p, kategorie: undefined, regel: leer, revision: leer, filter: leer, tuev: leer, naechste: '', tage: null, status: 'Angaben fehlen', regelIntervall: 0 };
  }
  const regelIntervall = p.lagerart === 'stationär' ? k.regelStationaer : k.regelMobil;

  const regelDatum = regelIntervall > 0 && p.regel ? edate(p.regel, regelIntervall) : '';
  const regel: Teilfrist = regelIntervall > 0 ? { datum: regelDatum, status: bewerten(regelDatum, h, k.vorwarnRegel) } : leer;

  const revBasis = p.revision || p.herstellung;
  const revDatum = k.revision > 0 && revBasis ? edate(revBasis, k.revision) : '';
  const revision: Teilfrist = k.revision > 0 ? { datum: revDatum, status: bewerten(revDatum, h, k.vorwarnSonst) } : leer;

  const filter: Teilfrist = k.verfall ? { datum: p.filterVerfall, status: bewerten(p.filterVerfall, h, k.vorwarnSonst) } : leer;

  const tuevDatum = k.tuev > 0 && p.tuev ? edate(p.tuev, k.tuev) : '';
  const tuev: Teilfrist = k.tuev > 0 ? { datum: tuevDatum, status: bewerten(tuevDatum, h, k.vorwarnSonst) } : leer;

  const teile = [regel, revision, filter, tuev];
  const status: Status = STATUS_REIHENFOLGE.find((s) => s !== 'OK' && teile.some((t) => t.status === s)) ?? 'OK';
  const daten = teile.map((t) => t.datum).filter(Boolean).sort();
  const naechste = status === 'Angaben fehlen' ? '' : (daten[0] ?? '');
  return { position: p, kategorie: k, regel, revision, filter, tuev, naechste, tage: naechste ? tageZwischen(h, naechste) : null, status, regelIntervall };
}

/** Sichtbare (nicht gelöschte) Positionen */
export const aktive = (b: Bestand): Position[] => b.positionen.filter((p) => !p.geloescht);

/** Alle Positionen ausgewertet, in Eingabereihenfolge */
export function alleAuswerten(b: Bestand, h: string): Auswertung[] {
  return aktive(b).map((p) => auswerten(p, b.einstellungen.kategorien, h));
}

/** Dringlichkeit wie „Sortierschlüssel“ der Vorlage: Status, dann Fälligkeit (ohne Datum zuerst), dann Eingabereihenfolge */
export function nachDringlichkeit(liste: Auswertung[]): Auswertung[] {
  return liste
    .map((a, i) => ({ a, i }))
    .sort((x, y) => {
      const s = STATUS_REIHENFOLGE.indexOf(x.a.status) - STATUS_REIHENFOLGE.indexOf(y.a.status);
      if (s) return s;
      if (x.a.naechste !== y.a.naechste) return x.a.naechste < y.a.naechste ? -1 : 1;
      return x.i - y.i;
    })
    .map((x) => x.a);
}

export type Zaehlung = Record<Status, number> & { gesamt: number };

export function zaehlen(liste: Auswertung[]): Zaehlung {
  const z: Zaehlung = { gesamt: liste.length, OK: 0, 'Bald fällig': 0, Überfällig: 0, 'Angaben fehlen': 0 };
  for (const a of liste) z[a.status]++;
  return z;
}

export interface Uebersicht {
  gesamt: Zaehlung;
  nachEinheit: { einheit: string; z: Zaehlung }[];
  nachKategorie: { kategorie: Kategorie; z: Zaehlung }[];
  /** Positionen, deren Einheit fehlt oder nicht in der Liste der Einheiten steht */
  ohneEinheit: number;
  dringendste: Auswertung[];
}

export const DRINGENDSTE_ANZAHL = 25;

export function uebersicht(b: Bestand, h: string): Uebersicht {
  const alle = alleAuswerten(b, h);
  const { einheiten, kategorien } = b.einstellungen;
  return {
    gesamt: zaehlen(alle),
    nachEinheit: einheiten.map((e) => ({ einheit: e, z: zaehlen(alle.filter((a) => a.position.einheit === e)) })),
    nachKategorie: kategorien.map((k) => ({ kategorie: k, z: zaehlen(alle.filter((a) => a.position.kategorie === k.id)) })),
    ohneEinheit: alle.filter((a) => !einheiten.includes(a.position.einheit)).length,
    dringendste: nachDringlichkeit(alle).slice(0, DRINGENDSTE_ANZAHL),
  };
}

/** TT.MM.JJJJ */
export function datumDe(iso: string): string {
  if (!iso) return '';
  const [j, m, t] = iso.split('-');
  return `${t}.${m}.${j}`;
}

/** MM.JJJJ (Herstelldatum) */
export function monatDe(iso: string): string {
  if (!iso) return '';
  const [j, m] = iso.split('-');
  return `${m}.${j}`;
}
