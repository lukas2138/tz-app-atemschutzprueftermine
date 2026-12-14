// Verknüpfung Lungenautomat ↔ Pressluftatmer (Issue #2): kennzeichnet, dass beide zusammengehören.
// Gespeichert wird die Verknüpfung nur beim Lungenautomaten (Feld „pressluftatmer“ = ID des Pressluftatmers).
// Ein Lungenautomat gehört zu höchstens einem Pressluftatmer und umgekehrt.
// Erkannt werden die Kategorien über ihre festen IDs aus der Vorlage („pa“, „la“).

import type { Bestand, Position } from './typen';

export const KAT_PA = 'pa';
export const KAT_LA = 'la';

const lebt = (p: Position | undefined): p is Position => !!p && !p.geloescht;

/** Partner einer Position (Pressluftatmer ↔ Lungenautomat), falls verknüpft */
export function partner(b: Bestand, p: Position): Position | undefined {
  if (p.kategorie === KAT_LA) {
    const pa = b.positionen.find((x) => x.id === p.pressluftatmer);
    return lebt(pa) && pa.kategorie === KAT_PA ? pa : undefined;
  }
  if (p.kategorie === KAT_PA) {
    const la = b.positionen.find((x) => lebt(x) && x.kategorie === KAT_LA && x.pressluftatmer === p.id);
    return la;
  }
  return undefined;
}

/** Kann diese Position verknüpft werden? */
export const verknuepfbar = (p: Position): boolean => p.kategorie === KAT_PA || p.kategorie === KAT_LA;

/**
 * Verknüpft Lungenautomat und Pressluftatmer (oder löst mit paId = '' die Verknüpfung des Lungenautomaten).
 * Bisherige Verknüpfungen beider Geräte werden gelöst. Liefert die geänderten Positionen.
 */
export function verknuepfen(b: Bestand, laId: string, paId: string, jetzt = new Date().toISOString()): Position[] {
  const geaendert: Position[] = [];
  const setze = (p: Position, wert: string): void => {
    if (p.pressluftatmer === wert) return;
    p.pressluftatmer = wert;
    p.geaendert = jetzt;
    geaendert.push(p);
  };
  const la = b.positionen.find((x) => x.id === laId);
  if (!lebt(la) || la.kategorie !== KAT_LA) return geaendert;
  if (paId) {
    // anderer Lungenautomat dieses Pressluftatmers wird gelöst
    for (const x of b.positionen) if (x !== la && x.kategorie === KAT_LA && x.pressluftatmer === paId) setze(x, '');
  }
  setze(la, paId);
  return geaendert;
}

/** Löst alle Verknüpfungen, an denen die Position beteiligt ist (z. B. beim Löschen oder Kategoriewechsel). */
export function loesen(b: Bestand, p: Position, jetzt = new Date().toISOString()): Position[] {
  const geaendert: Position[] = [];
  for (const x of b.positionen) {
    if ((x === p && x.pressluftatmer) || (x !== p && x.pressluftatmer === p.id)) {
      x.pressluftatmer = '';
      x.geaendert = jetzt;
      geaendert.push(x);
    }
  }
  return geaendert;
}

/** Alle Paare Pressluftatmer – Lungenautomat */
export function paare(b: Bestand): { pa: Position; la: Position }[] {
  return b.positionen
    .filter((x) => lebt(x) && x.kategorie === KAT_LA)
    .map((la) => ({ la, pa: partner(b, la) }))
    .filter((x): x is { pa: Position; la: Position } => !!x.pa);
}

/** Kurzbezeichnung eines Geräts für Listen */
export const kurz = (p: Position): string => [p.kennung || '(ohne Inventar-Nr.)', p.serie].filter(Boolean).join(' · ');
