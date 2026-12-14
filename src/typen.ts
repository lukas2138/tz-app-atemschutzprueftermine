// Datenmodell der Prüfterminüberwachung – entspricht der Excel-Vorlage
// „Atemschutzgeraete_Pruefterminueberwachung.xlsx“ (Blätter Bestand und Einstellungen).
// Datumsangaben als Text JJJJ-MM-TT (Herstelldatum JJJJ-MM-01), leer = nicht eingetragen.

export type Lagerart = 'mobil' | 'stationär';

/** Zeile in „Einstellungen → 1. Fristen und Vorwarnzeiten je Kategorie“. 0 = Prüfung für diese Kategorie nicht anzuwenden. */
export interface Kategorie {
  id: string;
  name: string;
  /** Regelprüfung mobil gelagert [Monate] */
  regelMobil: number;
  /** Regelprüfung stationär gelagert [Monate] */
  regelStationaer: number;
  /** 6-Jahres-Revision [Monate] */
  revision: number;
  /** TÜV-Prüfung (Druckbehälter) [Monate] */
  tuev: number;
  /** Vorwarnzeit Regelprüfung [Tage] */
  vorwarnRegel: number;
  /** Vorwarnzeit Revision / Haltbarkeit / TÜV [Tage] */
  vorwarnSonst: number;
  /** Haltbarkeit über das aufgedruckte Verfalldatum überwachen (Atemschutzfilter) */
  verfall: boolean;
  hinweis: string;
}

export interface Einstellungen {
  kategorien: Kategorie[];
  /** Auswahlliste „Einheit“ */
  einheiten: string[];
  /** Zeitpunkt der letzten Änderung (für das Zusammenführen) */
  geaendert: string;
}

export type PruefArt = 'regel' | 'revision' | 'filter' | 'tuev';

/** Vermerk „Prüfung eingetragen“ – Verlauf einer Position */
export interface Pruefung {
  art: PruefArt;
  datum: string;
  pruefer: string;
  bemerkung: string;
  /** Zeitpunkt der Erfassung */
  erfasst: string;
}

export interface Position {
  id: string;
  kennung: string;
  /** Kategorie-ID */
  kategorie: string;
  einheit: string;
  typ: string;
  serie: string;
  /** Herstelldatum (MM.JJJJ) als JJJJ-MM-01 */
  herstellung: string;
  lagerart: Lagerart;
  regel: string;
  revision: string;
  filterVerfall: string;
  tuev: string;
  bemerkung: string;
  /** Nur bei Lungenautomaten: ID des zugehörigen Pressluftatmers ('' = keiner) */
  pressluftatmer: string;
  verlauf: Pruefung[];
  geaendert: string;
  /** Gelöscht (bleibt als Vermerk, damit das Löschen beim Zusammenführen nicht verloren geht) */
  geloescht?: string;
}

export interface Bestand {
  id: string;
  name: string;
  einstellungen: Einstellungen;
  positionen: Position[];
  erstellt: string;
  geaendert: string;
}

const text = (x: unknown): string => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '');
const zahl = (x: unknown): number => {
  const n = typeof x === 'number' ? x : typeof x === 'string' && x.trim() ? Number(x.replace(',', '.')) : 0;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};
const datum = (x: unknown): string => {
  const t = text(x);
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : '';
};

export const PRUEF_ARTEN: PruefArt[] = ['regel', 'revision', 'filter', 'tuev'];

export function kategorieNormalisieren(o: unknown): Kategorie | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const id = text(r.id);
  const name = text(r.name).trim();
  if (!id || !name) return null;
  return {
    id,
    name,
    regelMobil: zahl(r.regelMobil),
    regelStationaer: zahl(r.regelStationaer),
    revision: zahl(r.revision),
    tuev: zahl(r.tuev),
    vorwarnRegel: zahl(r.vorwarnRegel),
    vorwarnSonst: zahl(r.vorwarnSonst),
    verfall: r.verfall === true,
    hinweis: text(r.hinweis),
  };
}

export function positionNormalisieren(o: unknown): Position | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const id = text(r.id);
  if (!id) return null;
  const verlauf = (Array.isArray(r.verlauf) ? r.verlauf : [])
    .map((v): Pruefung | null => {
      if (!v || typeof v !== 'object') return null;
      const x = v as Record<string, unknown>;
      const art = PRUEF_ARTEN.find((a) => a === x.art);
      if (!art || !datum(x.datum)) return null;
      return { art, datum: datum(x.datum), pruefer: text(x.pruefer), bemerkung: text(x.bemerkung), erfasst: text(x.erfasst) };
    })
    .filter((v): v is Pruefung => !!v);
  const p: Position = {
    id,
    kennung: text(r.kennung),
    kategorie: text(r.kategorie),
    einheit: text(r.einheit),
    typ: text(r.typ),
    serie: text(r.serie),
    herstellung: datum(r.herstellung),
    lagerart: r.lagerart === 'stationär' ? 'stationär' : 'mobil',
    regel: datum(r.regel),
    revision: datum(r.revision),
    filterVerfall: datum(r.filterVerfall),
    tuev: datum(r.tuev),
    bemerkung: text(r.bemerkung),
    pressluftatmer: text(r.pressluftatmer),
    verlauf,
    geaendert: text(r.geaendert) || new Date(0).toISOString(),
  };
  if (text(r.geloescht)) p.geloescht = text(r.geloescht);
  return p;
}

export function einstellungenNormalisieren(o: unknown, vorgabe: () => Einstellungen): Einstellungen {
  if (!o || typeof o !== 'object') return vorgabe();
  const r = o as Record<string, unknown>;
  const kategorien = (Array.isArray(r.kategorien) ? r.kategorien : []).map(kategorieNormalisieren).filter((k): k is Kategorie => !!k);
  const einheiten = (Array.isArray(r.einheiten) ? r.einheiten : []).map((e) => text(e).trim()).filter(Boolean);
  if (!kategorien.length) return vorgabe();
  return { kategorien, einheiten, geaendert: text(r.geaendert) || new Date(0).toISOString() };
}

export function bestandNormalisieren(o: unknown, vorgabe: () => Einstellungen): Bestand | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const id = text(r.id);
  if (!id) return null;
  return {
    id,
    name: text(r.name),
    einstellungen: einstellungenNormalisieren(r.einstellungen, vorgabe),
    positionen: (Array.isArray(r.positionen) ? r.positionen : []).map(positionNormalisieren).filter((p): p is Position => !!p),
    erstellt: text(r.erstellt) || new Date().toISOString(),
    geaendert: text(r.geaendert) || new Date(0).toISOString(),
  };
}
