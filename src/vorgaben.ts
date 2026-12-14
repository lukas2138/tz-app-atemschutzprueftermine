// Vorgaben aus dem Blatt „Einstellungen“ der Excel-Vorlage (Fristen, Einheiten, Lagerart, Grundlagen und Hinweise).
// Die Texte sind wörtlich übernommen. Die Werte lassen sich in der App unter „Einstellungen“ anpassen.

import type { Einstellungen, Kategorie } from './typen';

export const KATEGORIEN_VORGABE: Kategorie[] = [
  {
    id: 'pa',
    name: 'Pressluftatmer',
    regelMobil: 6,
    regelStationaer: 6,
    revision: 72,
    tuev: 0,
    vorwarnRegel: 30,
    vorwarnSonst: 90,
    verfall: false,
    hinweis: 'Sicht-, Dicht- und Funktionsprüfung halbjährlich; Grundüberholung der Pneumatik (Druckminderer, Leitungen) alle 6 Jahre.',
  },
  {
    id: 'la',
    name: 'Lungenautomat',
    regelMobil: 6,
    regelStationaer: 24,
    revision: 72,
    tuev: 0,
    vorwarnRegel: 30,
    vorwarnSonst: 90,
    verfall: false,
    hinweis: 'Prüfung halbjährlich (mobil gelagert) bzw. alle 2 Jahre (stationär gelagert); Grundüberholung und Membranwechsel alle 6 Jahre.',
  },
  {
    id: 'maske',
    name: 'Atemanschluss (Maske)',
    regelMobil: 6,
    regelStationaer: 24,
    revision: 72,
    tuev: 0,
    vorwarnRegel: 30,
    vorwarnSonst: 90,
    verfall: false,
    hinweis: 'Prüfung halbjährlich (mobil) bzw. alle 2 Jahre (stationär); Wechsel Ausatemventilscheibe und Sprechmembran alle 6 Jahre.',
  },
  {
    id: 'filter',
    name: 'Atemschutzfilter',
    regelMobil: 0,
    regelStationaer: 0,
    revision: 0,
    tuev: 0,
    vorwarnRegel: 0,
    vorwarnSonst: 90,
    verfall: true,
    hinweis: 'Kein Prüfintervall – überwacht wird die Haltbarkeit über das aufgedruckte Verfalldatum.',
  },
  {
    id: 'flasche',
    name: 'Atemluftflasche (6 l / 300 bar)',
    regelMobil: 0,
    regelStationaer: 0,
    revision: 0,
    tuev: 60,
    vorwarnRegel: 0,
    vorwarnSonst: 90,
    verfall: false,
    hinweis:
      'TÜV = wiederkehrende Prüfung durch eine zugelassene Überwachungsstelle (ZÜS) nach BetrSichV: für Flaschen für Atemschutzgeräte spätestens alle 5 Jahre (äußere und innere Prüfung, Festigkeits- und Gewichtsprüfung).',
  },
];

export const EINHEITEN_VORGABE = ['ZTr', 'B', 'FGr SB', 'FGr N', 'CBRN-TZ'];

export function einstellungenVorgabe(): Einstellungen {
  return {
    kategorien: KATEGORIEN_VORGABE.map((k) => ({ ...k })),
    einheiten: [...EINHEITEN_VORGABE],
    geaendert: new Date(0).toISOString(),
  };
}

/** Einstellungen → 1. Fristen: Einleitungstext */
export const FRISTEN_GRUNDLAGE =
  'Maximalfristen nach DGUV Regel 112-190 (Ausgabe 11/2021), DGUV Information 205-013 und Betriebssicherheitsverordnung (BetrSichV). Strengere Herstellervorgaben gehen vor – dann hier den kürzeren Wert eintragen. Leere Zelle = Prüfung für diese Kategorie nicht anzuwenden.';

/** Einstellungen → 3. Lagerart */
export const LAGERART_HINWEIS = 'mobil = im Fahrzeug / transportabel gelagert (Standard beim THW); stationär = fest in der Unterkunft gelagert.';

/** Einstellungen → 4. Grundlagen und Hinweise */
export const GRUNDLAGEN = [
  'Regelprüfung = Sicht-, Dicht- und Funktionsprüfung durch einen Atemschutzgerätewart mit Mess- und Prüfgeräten, dokumentiert im Gerätenachweis.',
  '6-Jahres-Revision: Lungenautomat und Pressluftatmer-Pneumatik = Grundüberholung; Atemanschluss = Wechsel von Ausatemventilscheibe und Sprechmembran. Die Frist läuft ab Herstelldatum bzw. ab dokumentiertem Einbau-/Revisionsdatum (dann „Letzte 6-Jahres-Revision“ eintragen).',
  'Atemschutzfilter: überwacht wird das aufgedruckte Verfalldatum (bei Angabe MM/JJJJ den letzten Tag des Monats eintragen). Abgelaufene Filter sind auch ungebraucht aus der Verwendung zu nehmen.',
  'Atemluftflaschen (TÜV): Die wiederkehrende Prüfung nach BetrSichV erfolgt durch eine zugelassene Überwachungsstelle; für Flaschen für Atemschutzgeräte gilt eine Frist von höchstens 5 Jahren. Das Prüfdatum laut Prüfbescheinigung bzw. Kennzeichnung in „Bestand“ eintragen. Flaschen mit abgelaufener Prüffrist dürfen nicht mehr befüllt werden (TRBS 3145). Bei Flaschen aus Verbundwerkstoff gilt zusätzlich eine vom Hersteller begrenzte Lebensdauer – diese wird hier nicht überwacht.',
  'Die THW-Dienstvorschrift 7 (Atemschutz) verweist für die Instandhaltung auf die Prüfung durch den Atemschutzgerätewart nach festgelegten Fristen und auf die Herstellervorgaben. Bitte die Werte oben vor Inbetriebnahme mit der bei euch gültigen Fassung der DV 7 sowie den Gebrauchsanleitungen der Hersteller abgleichen.',
  'Statuslogik: Überfällig = Frist überschritten · Bald fällig = Frist liegt innerhalb der Vorwarnzeit · OK = Frist nicht in Sicht · Angaben fehlen = nötiges Datum nicht eingetragen (wird nie als „OK“ gewertet).',
];
