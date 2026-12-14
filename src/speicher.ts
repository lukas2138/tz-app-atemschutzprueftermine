// Lokale Ablage im Browser (localStorage). Nichts verlässt das Gerät.
// Zusätzlich wird der Browser gebeten, die Daten dauerhaft zu behalten (navigator.storage.persist),
// damit sie bei Speicherknappheit nicht automatisch gelöscht werden.
// Die Sicherung in einen Ordner auf dem PC übernimmt src/ordner.ts.

import { bestandNormalisieren, type Bestand } from './typen';
import { einstellungenVorgabe } from './vorgaben';

const SCHLUESSEL = 'tz-prueftermine-v1';

export function alle(): Bestand[] {
  try {
    const roh: unknown = JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '[]');
    if (!Array.isArray(roh)) return [];
    return roh.map((b) => bestandNormalisieren(b, einstellungenVorgabe)).filter((b): b is Bestand => !!b);
  } catch {
    return [];
  }
}

function schreibe(liste: Bestand[]): void {
  try {
    localStorage.setItem(SCHLUESSEL, JSON.stringify(liste));
  } catch (e) {
    throw new Error('Speicher voll – bitte ältere Bestände als Datei sichern und löschen. (' + String(e) + ')');
  }
}

export function hole(id: string): Bestand | null {
  return alle().find((b) => b.id === id) ?? null;
}

/** Speichert den Bestand; mit `zeitStempeln` wird „geändert“ auf jetzt gesetzt. */
export function speichere(b: Bestand, zeitStempeln = true): void {
  const liste = alle();
  if (zeitStempeln) b.geaendert = new Date().toISOString();
  const i = liste.findIndex((x) => x.id === b.id);
  if (i >= 0) liste[i] = b;
  else liste.push(b);
  schreibe(liste);
}

export function loesche(id: string): void {
  schreibe(alle().filter((b) => b.id !== id));
}

export type Dauerhaft = 'ja' | 'nein' | 'unbekannt';

/** Bittet den Browser, die Daten dauerhaft zu speichern. */
export async function dauerhaftAnfordern(): Promise<Dauerhaft> {
  try {
    if (!navigator.storage?.persist) return 'unbekannt';
    if (await navigator.storage.persisted()) return 'ja';
    return (await navigator.storage.persist()) ? 'ja' : 'nein';
  } catch {
    return 'unbekannt';
  }
}
