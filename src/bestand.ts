// Fachlogik rund um einen Bestand: anlegen, Position ändern, Prüfung eintragen, Bestände zusammenführen.

import { einstellungenVorgabe } from './vorgaben';
import type { Bestand, Einstellungen, Position, PruefArt, Pruefung } from './typen';

export function neueId(): string {
  return crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2, 18);
}

export function neuerBestand(name = ''): Bestand {
  const jetzt = new Date().toISOString();
  return { id: neueId(), name, einstellungen: einstellungenVorgabe(), positionen: [], erstellt: jetzt, geaendert: jetzt };
}

export function neuePosition(vorlage: Partial<Position> = {}): Position {
  return {
    id: neueId(),
    kennung: '',
    kategorie: '',
    einheit: '',
    typ: '',
    serie: '',
    herstellung: '',
    lagerart: 'mobil',
    regel: '',
    revision: '',
    filterVerfall: '',
    tuev: '',
    bemerkung: '',
    pressluftatmer: '',
    verlauf: [],
    ...vorlage,
    geaendert: new Date().toISOString(),
  };
}

export const PRUEF_TEXT: Record<PruefArt, string> = {
  regel: 'Regelprüfung',
  revision: '6-Jahres-Revision',
  filter: 'Filter getauscht (neues Verfalldatum)',
  tuev: 'TÜV-Prüfung',
};

/** Feld der Position, das eine Prüfungsart fortschreibt */
export const PRUEF_FELD: Record<PruefArt, 'regel' | 'revision' | 'filterVerfall' | 'tuev'> = {
  regel: 'regel',
  revision: 'revision',
  filter: 'filterVerfall',
  tuev: 'tuev',
};

/**
 * Trägt eine durchgeführte Prüfung ein: Vermerk im Verlauf und – wenn das Datum nicht älter ist als das eingetragene –
 * „Letzte …“ auf dieses Datum setzen. Bei „Filter getauscht“ ist das Datum das neue Verfalldatum.
 * Liefert true, wenn das Datumsfeld fortgeschrieben wurde.
 */
export function pruefungEintragen(p: Position, art: PruefArt, datum: string, pruefer: string, bemerkung: string, jetzt = new Date()): boolean {
  const eintrag: Pruefung = { art, datum, pruefer: pruefer.trim(), bemerkung: bemerkung.trim(), erfasst: jetzt.toISOString() };
  p.verlauf.push(eintrag);
  const feld = PRUEF_FELD[art];
  const alt = p[feld];
  const neu = art === 'filter' || !alt || datum >= alt;
  if (neu) p[feld] = datum;
  p.geaendert = jetzt.toISOString();
  return neu;
}

const verlaufSchluessel = (v: Pruefung): string => `${v.art}|${v.datum}|${v.erfasst}`;

export interface Zusammengefuehrt {
  bestand: Bestand;
  neu: number;
  aktualisiert: number;
}

/**
 * Führt zwei Fassungen desselben Bestands zusammen (gleiche ID): je Position gilt die zuletzt geänderte Fassung,
 * Prüfvermerke beider Fassungen bleiben erhalten, gelöschte Positionen bleiben gelöscht, wenn das Löschen jünger ist.
 * Für die Einstellungen gilt die zuletzt geänderte Fassung. Es geht nichts verloren, was nur in einer Fassung steht.
 */
export function zusammenfuehren(lokal: Bestand, fremd: Bestand): Zusammengefuehrt {
  const ergebnis: Bestand = structuredClone(lokal);
  let neu = 0;
  let aktualisiert = 0;
  const index = new Map(ergebnis.positionen.map((p, i) => [p.id, i]));
  for (const f of fremd.positionen) {
    const i = index.get(f.id);
    if (i === undefined) {
      ergebnis.positionen.push(structuredClone(f));
      if (!f.geloescht) neu++;
      continue;
    }
    const l = ergebnis.positionen[i] as Position;
    const vorher = JSON.stringify(l);
    const verlauf = new Map([...l.verlauf, ...f.verlauf].map((v) => [verlaufSchluessel(v), v]));
    const juenger = f.geaendert > l.geaendert ? structuredClone(f) : l;
    juenger.verlauf = [...verlauf.values()].sort((a, b) => (a.datum + a.erfasst).localeCompare(b.datum + b.erfasst));
    ergebnis.positionen[i] = juenger;
    if (JSON.stringify(juenger) !== vorher) aktualisiert++;
  }
  const einst: Einstellungen = fremd.einstellungen.geaendert > lokal.einstellungen.geaendert ? structuredClone(fremd.einstellungen) : ergebnis.einstellungen;
  ergebnis.einstellungen = einst;
  if (fremd.geaendert > lokal.geaendert) {
    ergebnis.name = fremd.name || ergebnis.name;
    ergebnis.geaendert = fremd.geaendert;
  }
  return { bestand: ergebnis, neu, aktualisiert };
}

/** Inhaltlich gleich? (für „nichts Neues“) */
export function gleich(a: Bestand, b: Bestand): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
