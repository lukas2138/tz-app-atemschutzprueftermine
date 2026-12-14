// Ablage in einem Ordner auf dem PC (File System Access API – Chrome und Edge am PC).
// Jeder Bestand wird nach jeder Änderung als App-Datei „Prueftermine <Name>.prueftermine.json“ in den gewählten Ordner
// geschrieben. Beim Start werden die Dateien im Ordner gelesen und mit den Daten im Browser zusammengeführt – so kann
// der Ordner auch ein gemeinsam genutzter Ordner (z. B. Netzlaufwerk, OneDrive) sein, den mehrere PCs verwenden.
// Der Ordner-Zugriff (Handle) wird in IndexedDB gemerkt; der Browser fragt ggf. nach einem Neustart erneut nach.

import { dateiInhalt, dateiLesen, dateiStamm } from './codec';
import type { Bestand } from './typen';

export const ENDUNG = '.prueftermine.json';

type Erlaubnis = 'granted' | 'denied' | 'prompt';
interface OrdnerHandle extends FileSystemDirectoryHandle {
  queryPermission(o: { mode: 'readwrite' }): Promise<Erlaubnis>;
  requestPermission(o: { mode: 'readwrite' }): Promise<Erlaubnis>;
}
type Waehler = (o: { mode: 'readwrite'; id?: string }) => Promise<OrdnerHandle>;

const waehler = (): Waehler | undefined => (globalThis as unknown as { showDirectoryPicker?: Waehler }).showDirectoryPicker;

/** Kann dieser Browser in einen Ordner schreiben? */
export const ordnerMoeglich = (): boolean => typeof waehler() === 'function' && typeof indexedDB !== 'undefined';

// ---------- Handle in IndexedDB merken ----------

const DB_NAME = 'tz-prueftermine';
const STORE = 'ordner';
const SCHLUESSEL = 'handle';

function db(): Promise<IDBDatabase> {
  return new Promise((ok, fehler) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fehler(r.error);
  });
}

async function idb<T>(modus: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise<T>((ok, fehler) => {
    const t = d.transaction(STORE, modus);
    const r = f(t.objectStore(STORE));
    t.oncomplete = () => ok(r.result as T);
    t.onerror = () => fehler(t.error);
  });
}

let handle: OrdnerHandle | null = null;

export async function gemerkterOrdner(): Promise<OrdnerHandle | null> {
  if (!ordnerMoeglich()) return null;
  try {
    handle = (await idb<OrdnerHandle | undefined>('readonly', (s) => s.get(SCHLUESSEL))) ?? null;
  } catch {
    handle = null;
  }
  return handle;
}

export const ordnerName = (): string => handle?.name ?? '';

export type OrdnerStatus = 'keiner' | 'verbunden' | 'erneut-erlauben' | 'verweigert';

export async function status(): Promise<OrdnerStatus> {
  if (!handle) return 'keiner';
  try {
    const e = await handle.queryPermission({ mode: 'readwrite' });
    return e === 'granted' ? 'verbunden' : e === 'prompt' ? 'erneut-erlauben' : 'verweigert';
  } catch {
    return 'verweigert';
  }
}

/** Ordner wählen (muss aus einem Klick kommen). */
export async function waehlen(): Promise<boolean> {
  const w = waehler();
  if (!w) throw new Error('Dieser Browser kann nicht in einen Ordner schreiben. Bitte Chrome oder Edge am PC verwenden.');
  try {
    handle = await w({ mode: 'readwrite', id: 'tz-prueftermine' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return false;
    throw e;
  }
  await idb('readwrite', (s) => s.put(handle, SCHLUESSEL));
  return true;
}

/** Zugriff nach einem Neustart erneut erlauben (muss aus einem Klick kommen). */
export async function erlauben(): Promise<boolean> {
  if (!handle) return false;
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}

export async function trennen(): Promise<void> {
  handle = null;
  await idb('readwrite', (s) => s.delete(SCHLUESSEL));
}

// ---------- Lesen und Schreiben ----------

export const dateiName = (b: Bestand): string => dateiStamm(b) + ENDUNG;

/** Merkt, unter welchem Dateinamen ein Bestand zuletzt geschrieben wurde (für Umbenennen und Löschen). */
const NAMEN_SCHLUESSEL = 'tz-prueftermine-ordnerdateien';
function namen(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(NAMEN_SCHLUESSEL) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}
function namenMerken(m: Record<string, string>): void {
  try {
    localStorage.setItem(NAMEN_SCHLUESSEL, JSON.stringify(m));
  } catch {
    /* nicht wichtig */
  }
}

async function entfernen(name: string): Promise<void> {
  try {
    await handle?.removeEntry(name);
  } catch {
    /* schon weg */
  }
}

/** Schreibt einen Bestand in den Ordner. Liefert false, wenn kein Ordner verbunden ist. */
export async function schreiben(b: Bestand): Promise<boolean> {
  if (!handle || (await status()) !== 'verbunden') return false;
  const name = dateiName(b);
  const datei = await handle.getFileHandle(name, { create: true });
  const w = await datei.createWritable();
  await w.write(dateiInhalt([b]));
  await w.close();
  const m = namen();
  const alt = m[b.id];
  if (alt && alt !== name) await entfernen(alt);
  m[b.id] = name;
  namenMerken(m);
  return true;
}

/** Entfernt die Datei eines Bestands aus dem Ordner. */
export async function loeschen(b: Bestand): Promise<void> {
  if (!handle || (await status()) !== 'verbunden') return;
  const m = namen();
  await entfernen(m[b.id] ?? dateiName(b));
  delete m[b.id];
  namenMerken(m);
}

export interface Gelesen {
  bestaende: Bestand[];
  fehler: string[];
}

/** Liest alle App-Dateien im Ordner. */
export async function lesen(): Promise<Gelesen> {
  const aus: Gelesen = { bestaende: [], fehler: [] };
  if (!handle || (await status()) !== 'verbunden') return aus;
  const m = namen();
  for await (const eintrag of handle.values()) {
    if (eintrag.kind !== 'file' || !eintrag.name.endsWith(ENDUNG)) continue;
    try {
      const text = await (await (eintrag as FileSystemFileHandle).getFile()).text();
      for (const b of dateiLesen(text)) {
        aus.bestaende.push(b);
        m[b.id] ??= eintrag.name;
      }
    } catch (e) {
      aus.fehler.push(`${eintrag.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  namenMerken(m);
  return aus;
}
