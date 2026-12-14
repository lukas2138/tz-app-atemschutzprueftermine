import './style.css';
import { PRUEF_TEXT, gleich, neuePosition, neuerBestand, pruefungEintragen, zusammenfuehren } from './bestand';
import { PDF_DATEN_PRUEFTERMINE, TeileSammler, dateiInhalt, dateiLesen, linkFuer, lesen, qrInhalte, type Teil } from './codec';
import { excelErzeugen, excelLesen } from './excel';
import { empfangen, scannerAdresse, scannerKennungAusAdresse, verbinden, type Empfaenger, type Sender } from './fernscanner';
import {
  STATUS_REIHENFOLGE,
  aktive,
  alleAuswerten,
  auswerten,
  datumDe,
  heute,
  nachDringlichkeit,
  uebersicht,
  zaehlen,
  type Auswertung,
  type Status,
  type Teilfrist,
  type Zaehlung,
} from './fristen';
import * as ordner from './ordner';
import { dateiName, pdfErzeugen } from './pdf';
import { datenAuslesen } from './pdfdaten';
import { herunterladen, qrPdf, qrPngSpeichern, qrSvg } from './qr';
import { KameraLeser, codeAusDatei, kameraVerfuegbar } from './qrleser';
import * as speicher from './speicher';
import './thema';
import type { Bestand, Kategorie, Position, PruefArt } from './typen';
import { KAT_LA, KAT_PA, kurz, loesen, partner, verknuepfbar, verknuepfen } from './verknuepfung';
import { FRISTEN_GRUNDLAGE, GRUNDLAGEN, KATEGORIEN_VORGABE, LAGERART_HINWEIS } from './vorgaben';

// ---------- Hilfen ----------

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Element #${id} fehlt`);
  return el as T;
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[z] ?? z);

let toastZeit = 0;
function melden(text: string, dauer = 3500): void {
  const m = $('toast');
  m.textContent = text;
  m.classList.add('sichtbar');
  clearTimeout(toastZeit);
  toastZeit = window.setTimeout(() => m.classList.remove('sichtbar'), dauer);
}

function fehler(e: unknown): void {
  melden(e instanceof Error ? e.message : String(e), 6000);
}

/** Führt eine Aktion aus, sperrt dabei den Knopf und meldet Fehler. */
async function mitKnopf(knopf: HTMLButtonElement, f: () => Promise<void>): Promise<void> {
  if (knopf.disabled) return;
  knopf.disabled = true;
  try {
    await f();
  } catch (e) {
    fehler(e);
  } finally {
    knopf.disabled = false;
  }
}

/** Zweistufiges Bestätigen ohne Browser-Dialog: erster Klick fragt nach, zweiter führt aus. */
function bestaetigen(knopf: HTMLButtonElement, frage: string): boolean {
  if (knopf.dataset.frage === '1') {
    delete knopf.dataset.frage;
    knopf.textContent = knopf.dataset.text ?? knopf.textContent;
    return true;
  }
  knopf.dataset.text = knopf.textContent ?? '';
  knopf.dataset.frage = '1';
  knopf.textContent = frage;
  setTimeout(() => {
    if (knopf.dataset.frage === '1') {
      delete knopf.dataset.frage;
      knopf.textContent = knopf.dataset.text ?? '';
    }
  }, 4000);
  return false;
}

const STATUS_KLASSE: Record<Status, string> = { OK: 'st-ok', 'Bald fällig': 'st-bald', Überfällig: 'st-ueber', 'Angaben fehlen': 'st-fehlt' };
const statusChip = (s: Status | ''): string => (s ? `<span class="st ${STATUS_KLASSE[s]}">${esc(s)}</span>` : '');

const TEIL_TEXT = { regel: 'Regelprüfung', revision: '6-Jahres-Revision', filter: 'Filter-Haltbarkeit', tuev: 'TÜV-Prüfung' } as const;
const FEHLT_TEXT = { regel: 'letzte Regelprüfung', revision: 'Herstelldatum oder letzte Revision', filter: 'Verfalldatum', tuev: 'letzte TÜV-Prüfung' } as const;
type TeilName = keyof typeof TEIL_TEXT;
const TEILE: TeilName[] = ['regel', 'revision', 'filter', 'tuev'];

/** Welche Frist ist die nächste? bzw. was fehlt? */
function faelligText(a: Auswertung): string {
  if (!a.kategorie) return 'Kategorie fehlt';
  if (a.status === 'Angaben fehlen') return 'fehlt: ' + TEILE.filter((t) => a[t].status === 'Angaben fehlen').map((t) => FEHLT_TEXT[t]).join(', ');
  const t = TEILE.find((x) => a[x].datum && a[x].datum === a.naechste);
  return t ? TEIL_TEXT[t] : '';
}

// ---------- Zustand ----------

const AKTIV_SCHLUESSEL = 'tz-prueftermine-aktiv';
const REITER_SCHLUESSEL = 'tz-prueftermine-reiter';
const PRUEFER_SCHLUESSEL = 'tz-prueftermine-pruefer';

let aktiv: Bestand = neuerBestand();
type Reiter = 'uebersicht' | 'bestand' | 'einstellungen';
let reiter: Reiter = 'uebersicht';
const filter = { einheit: '', kategorie: '', status: '', sortierung: 'dringlichkeit', suche: '' };
const auswahl = new Set<string>();
let stand = heute();

const katName = (id: string): string => aktiv.einstellungen.kategorien.find((k) => k.id === id)?.name ?? '';

function bezeichnung(b: Bestand): string {
  return b.name.trim() || 'Bestand ohne Bezeichnung';
}

function speichern(): void {
  try {
    speicher.speichere(aktiv);
  } catch (e) {
    fehler(e);
  }
  listeRendern();
  ordnerPlanen();
  teilenVorbereiten();
}

// ---------- Liste der Bestände ----------

function listeRendern(): void {
  const ul = $('bestaende');
  ul.innerHTML = '';
  const liste = speicher.alle().sort((a, b) => bezeichnung(a).localeCompare(bezeichnung(b), 'de'));
  for (const b of liste) {
    const z = zaehlen(alleAuswerten(b, stand));
    const li = document.createElement('li');
    li.innerHTML = `<button class="eintrag-liste${b.id === aktiv.id ? ' aktiv' : ''}">
      <span class="liste-symbol">${z.gesamt}</span>
      <span class="liste-text"><strong>${esc(bezeichnung(b))}</strong>
      <small class="${z.Überfällig ? 'rot' : ''}">${z.gesamt} Positionen${z.Überfällig ? ` · ${z.Überfällig} überfällig` : ''}${z['Bald fällig'] ? ` · ${z['Bald fällig']} bald fällig` : ''}</small></span></button>`;
    li.querySelector('button')?.addEventListener('click', () => {
      laden(b.id);
      document.body.classList.remove('liste-offen');
    });
    ul.appendChild(li);
  }
}

function laden(id: string): void {
  const b = speicher.hole(id);
  if (!b) return;
  aktiv = b;
  auswahl.clear();
  filter.einheit = filter.kategorie = filter.status = filter.suche = '';
  $<HTMLInputElement>('flt-suche').value = '';
  try {
    localStorage.setItem(AKTIV_SCHLUESSEL, id);
  } catch {
    /* egal */
  }
  $<HTMLInputElement>('f-name').value = b.name;
  listeRendern();
  render();
  teilenVorbereiten();
}

// ---------- Darstellung ----------

function render(): void {
  stand = heute();
  $('f-stand').textContent = datumDe(stand);
  $('reiter-zahl').textContent = `(${aktive(aktiv).length})`;
  document.querySelectorAll<HTMLButtonElement>('.reiter-knopf').forEach((k) => k.classList.toggle('aktiv', k.dataset.reiter === reiter));
  $('ansicht-uebersicht').hidden = reiter !== 'uebersicht';
  $('ansicht-bestand').hidden = reiter !== 'bestand';
  $('ansicht-einstellungen').hidden = reiter !== 'einstellungen';
  if (reiter === 'uebersicht') uebersichtRendern();
  if (reiter === 'bestand') bestandRendern();
  if (reiter === 'einstellungen') einstellungenRendern();
}

function reiterWechseln(r: Reiter): void {
  reiter = r;
  try {
    localStorage.setItem(REITER_SCHLUESSEL, r);
  } catch {
    /* egal */
  }
  render();
  window.scrollTo({ top: 0 });
}

/** Bestand gefiltert öffnen (aus der Übersicht) */
function bestandZeigen(f: Partial<typeof filter>): void {
  filter.einheit = f.einheit ?? '';
  filter.kategorie = f.kategorie ?? '';
  filter.status = f.status ?? '';
  filter.suche = '';
  filter.sortierung = 'dringlichkeit';
  $<HTMLInputElement>('flt-suche').value = '';
  auswahl.clear();
  reiterWechseln('bestand');
}

// ---------- Übersicht ----------

function zahlZellen(z: Zaehlung): string {
  const zelle = (n: number, klasse: string): string => `<td class="${n ? klasse : ''}">${n}</td>`;
  return `<td>${z.gesamt}</td><td>${z.OK}</td>${zelle(z['Bald fällig'], 'zahl-bald')}${zelle(z.Überfällig, 'zahl-warn')}${zelle(z['Angaben fehlen'], 'zahl-fehlt')}`;
}
const ZAHL_KOPF = '<th>Gesamt</th><th>OK</th><th>Bald fällig</th><th>Überfällig</th><th>Angaben fehlen</th>';

function uebersichtRendern(): void {
  const u = uebersicht(aktiv, stand);
  const kacheln: [string, number, string, string][] = [
    ['Gesamt', u.gesamt.gesamt, '', ''],
    ['OK', u.gesamt.OK, 'st-ok', 'OK'],
    ['Bald fällig', u.gesamt['Bald fällig'], 'st-bald', 'Bald fällig'],
    ['Überfällig', u.gesamt.Überfällig, 'st-ueber', 'Überfällig'],
    ['Angaben fehlen', u.gesamt['Angaben fehlen'], 'st-fehlt', 'Angaben fehlen'],
  ];
  const k = $('kacheln');
  if (!u.gesamt.gesamt) {
    k.innerHTML = `<p class="hinweis" style="grid-column:1/-1">Noch keine Positionen. Unter „Bestand“ mit <strong>„+ Position“</strong> anlegen oder links mit <strong>„⤒ Excel einlesen“</strong> die bisherige Excel-Vorlage übernehmen.</p>`;
  } else {
    k.innerHTML = kacheln
      .map(([t, n, kl, st]) => `<button class="kachel ${kl}${n ? '' : ' leer'}" data-status="${esc(st)}"><strong>${n}</strong><span>${esc(t)}</span></button>`)
      .join('');
  }
  const warn = $('ohne-einheit');
  warn.hidden = !u.ohneEinheit;
  warn.textContent = `⚠ ${u.ohneEinheit} Position(en) ohne gültige Einheit – bitte im Bestand die Einheit ergänzen.`;

  const summe = zaehlen(alleAuswerten(aktiv, stand).filter((a) => aktiv.einstellungen.einheiten.includes(a.position.einheit)));
  $('tab-einheit').innerHTML =
    `<thead><tr><th>Einheit</th>${ZAHL_KOPF}</tr></thead><tbody>` +
    u.nachEinheit.map((e) => `<tr><td><button class="link-knopf" data-einheit="${esc(e.einheit)}">${esc(e.einheit)}</button></td>${zahlZellen(e.z)}</tr>`).join('') +
    `<tr class="summe"><td>Summe</td>${zahlZellen(summe)}</tr></tbody>`;
  $('tab-kategorie').innerHTML =
    `<thead><tr><th>Kategorie</th>${ZAHL_KOPF}</tr></thead><tbody>` +
    u.nachKategorie.map((x) => `<tr><td><button class="link-knopf" data-kategorie="${esc(x.kategorie.id)}">${esc(x.kategorie.name)}</button></td>${zahlZellen(x.z)}</tr>`).join('') +
    '</tbody>';
  $('tab-dringend').innerHTML =
    '<thead><tr><th class="rechts">Nr.</th><th>Einheit</th><th>Inventar-Nr.</th><th>Kategorie</th><th>Hersteller / Typ</th><th>Nächste Fälligkeit</th><th class="rechts">Tage</th><th>Status</th></tr></thead><tbody>' +
    (u.dringendste.length
      ? u.dringendste
          .map(
            (a, i) => `<tr class="klickbar" data-id="${a.position.id}"><td class="rechts">${i + 1}</td><td>${esc(a.position.einheit)}</td><td class="mono">${esc(a.position.kennung)}</td>
          <td>${esc(a.kategorie?.name ?? '')}</td><td>${esc(a.position.typ)}</td>
          <td><span class="mono">${datumDe(a.naechste)}</span><span class="klein-grau">${esc(faelligText(a))}</span></td>
          <td class="rechts">${a.tage ?? ''}</td><td>${statusChip(a.status)}</td></tr>`
          )
          .join('')
      : `<tr><td colspan="8" class="hinweis">Keine Positionen.</td></tr>`) +
    '</tbody>';
}

$('kacheln').addEventListener('click', (ev) => {
  const k = (ev.target as HTMLElement).closest<HTMLElement>('.kachel');
  if (k) bestandZeigen({ status: k.dataset.status ?? '' });
});
$('tab-einheit').addEventListener('click', (ev) => {
  const k = (ev.target as HTMLElement).closest<HTMLElement>('[data-einheit]');
  if (k) bestandZeigen({ einheit: k.dataset.einheit ?? '' });
});
$('tab-kategorie').addEventListener('click', (ev) => {
  const k = (ev.target as HTMLElement).closest<HTMLElement>('[data-kategorie]');
  if (k) bestandZeigen({ kategorie: k.dataset.kategorie ?? '' });
});
$('tab-dringend').addEventListener('click', (ev) => {
  const z = (ev.target as HTMLElement).closest<HTMLElement>('tr[data-id]');
  const p = aktiv.positionen.find((x) => x.id === z?.dataset.id);
  if (p) positionOeffnen(p, false);
});

// ---------- Bestand ----------

function optionen(sel: HTMLSelectElement, werte: [string, string][], wert: string): void {
  sel.innerHTML = werte.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
  sel.value = werte.some(([v]) => v === wert) ? wert : (werte[0]?.[0] ?? '');
}

function gefiltert(): Auswertung[] {
  let liste = alleAuswerten(aktiv, stand);
  const { einheiten } = aktiv.einstellungen;
  if (filter.einheit === '∅') liste = liste.filter((a) => !einheiten.includes(a.position.einheit));
  else if (filter.einheit) liste = liste.filter((a) => a.position.einheit === filter.einheit);
  if (filter.kategorie) liste = liste.filter((a) => a.position.kategorie === filter.kategorie);
  if (filter.status) liste = liste.filter((a) => a.status === filter.status);
  const s = filter.suche.trim().toLowerCase();
  if (s) {
    liste = liste.filter((a) =>
      [a.position.kennung, a.position.typ, a.position.serie, a.position.bemerkung, a.kategorie?.name ?? '', a.position.einheit, partner(aktiv, a.position)?.kennung ?? ''].some((t) =>
        t.toLowerCase().includes(s)
      )
    );
  }
  if (filter.sortierung === 'dringlichkeit') return nachDringlichkeit(liste);
  if (filter.sortierung === 'kennung') return [...liste].sort((a, b) => a.position.kennung.localeCompare(b.position.kennung, 'de', { numeric: true }));
  return liste;
}

/** „↔ LA 0028-…“ unter der Inventar-Nr. (Issue #2) */
function partnerHinweis(p: Position): string {
  const x = partner(aktiv, p);
  if (!x) return '';
  return `<span class="klein-grau" title="zusammengehörig">↔ ${p.kategorie === KAT_PA ? 'LA' : 'PA'} ${esc(x.kennung || '(ohne Inventar-Nr.)')}</span>`;
}

function bestandRendern(): void {
  const { einheiten, kategorien } = aktiv.einstellungen;
  const ohne = alleAuswerten(aktiv, stand).some((a) => !einheiten.includes(a.position.einheit));
  optionen(
    $<HTMLSelectElement>('flt-einheit'),
    [['', 'alle'], ...einheiten.map((e): [string, string] => [e, e]), ...(ohne ? [['∅', 'ohne gültige Einheit'] as [string, string]] : [])],
    filter.einheit
  );
  optionen($<HTMLSelectElement>('flt-kategorie'), [['', 'alle'], ...kategorien.map((k): [string, string] => [k.id, k.name])], filter.kategorie);
  optionen($<HTMLSelectElement>('flt-status'), [['', 'alle'], ...STATUS_REIHENFOLGE.map((s): [string, string] => [s, s])], filter.status);
  $<HTMLSelectElement>('flt-sortierung').value = filter.sortierung;

  const liste = gefiltert();
  const sichtbar = new Set(liste.map((a) => a.position.id));
  for (const id of [...auswahl]) if (!sichtbar.has(id)) auswahl.delete(id);
  const gesamt = aktive(aktiv).length;
  const z = zaehlen(liste);
  $('bestand-info').textContent =
    (liste.length === gesamt ? `${gesamt} Positionen` : `${liste.length} von ${gesamt} Positionen angezeigt`) +
    ` · ${z.Überfällig} überfällig · ${z['Angaben fehlen']} Angaben fehlen · ${z['Bald fällig']} bald fällig · Zeile antippen öffnet die Position, Kästchen wählen für „Prüfung eintragen“.`;
  $('positionen').innerHTML = liste.length
    ? liste
        .map((a) => {
          const p = a.position;
          const gew = auswahl.has(p.id);
          return `<tr class="klickbar${gew ? ' gewaehlt' : ''}" data-id="${p.id}">
        <td class="sp-wahl"><input type="checkbox" data-wahl${gew ? ' checked' : ''} aria-label="auswählen"></td>
        <td class="mono">${esc(p.kennung) || '<span class="klein-grau">–</span>'}${partnerHinweis(p)}</td>
        <td>${esc(a.kategorie?.name ?? '') || '<span class="klein-grau">Kategorie fehlt</span>'}</td>
        <td>${esc(p.einheit)}${einheiten.includes(p.einheit) ? '' : ' <span class="st st-ueber" title="nicht in der Liste der Einheiten">!</span>'}</td>
        <td>${esc(p.typ)}${p.bemerkung ? `<span class="klein-grau">${esc(p.bemerkung)}</span>` : ''}</td>
        <td class="nur-breit-zelle mono">${esc(p.serie)}</td>
        <td><span class="mono">${datumDe(a.naechste)}</span><span class="klein-grau">${esc(faelligText(a))}</span></td>
        <td class="rechts">${a.tage ?? ''}</td>
        <td>${statusChip(a.status)}</td></tr>`;
        })
        .join('')
    : `<tr><td colspan="9" class="hinweis">${gesamt ? 'Keine Position passt zum Filter.' : 'Noch keine Positionen – „+ Position“ tippen oder links „⤒ Excel einlesen“.'}</td></tr>`;
  const alle = $<HTMLInputElement>('alle-waehlen');
  alle.checked = liste.length > 0 && liste.every((a) => auswahl.has(a.position.id));
  alle.indeterminate = !alle.checked && liste.some((a) => auswahl.has(a.position.id));
  const btn = $<HTMLButtonElement>('btn-pruefung');
  btn.disabled = !auswahl.size;
  btn.textContent = auswahl.size ? `✓ Prüfung eintragen (${auswahl.size})` : '✓ Prüfung eintragen';
}

(['einheit', 'kategorie', 'status', 'sortierung'] as const).forEach((f) =>
  $<HTMLSelectElement>('flt-' + f).addEventListener('change', (ev) => {
    filter[f] = (ev.target as HTMLSelectElement).value;
    bestandRendern();
  })
);
$<HTMLInputElement>('flt-suche').addEventListener('input', (ev) => {
  filter.suche = (ev.target as HTMLInputElement).value;
  bestandRendern();
});
$('positionen').addEventListener('click', (ev) => {
  const ziel = ev.target as HTMLElement;
  const z = ziel.closest<HTMLElement>('tr[data-id]');
  const id = z?.dataset.id;
  if (!id) return;
  if (ziel.matches('[data-wahl]') || ziel.closest('.sp-wahl')) {
    if (auswahl.has(id)) auswahl.delete(id);
    else auswahl.add(id);
    bestandRendern();
    return;
  }
  const p = aktiv.positionen.find((x) => x.id === id);
  if (p) positionOeffnen(p, false);
});
$<HTMLInputElement>('alle-waehlen').addEventListener('change', (ev) => {
  const an = (ev.target as HTMLInputElement).checked;
  for (const a of gefiltert()) {
    if (an) auswahl.add(a.position.id);
    else auswahl.delete(a.position.id);
  }
  bestandRendern();
});

// ---------- Position bearbeiten ----------

const dlgPos = $<HTMLDialogElement>('dlg-position');
const pf = {
  kennung: $<HTMLInputElement>('p-kennung'),
  kategorie: $<HTMLSelectElement>('p-kategorie'),
  einheit: $<HTMLSelectElement>('p-einheit'),
  typ: $<HTMLInputElement>('p-typ'),
  serie: $<HTMLInputElement>('p-serie'),
  herstellung: $<HTMLInputElement>('p-herstellung'),
  lagerart: $<HTMLSelectElement>('p-lagerart'),
  regel: $<HTMLInputElement>('p-regel'),
  revision: $<HTMLInputElement>('p-revision'),
  filterVerfall: $<HTMLInputElement>('p-filter'),
  tuev: $<HTMLInputElement>('p-tuev'),
  bemerkung: $<HTMLInputElement>('p-bemerkung'),
};
let bearbeitet: Position | null = null;
let istNeu = false;

/** Werte aus dem Formular als (ungespeicherte) Position */
function formularPosition(): Position {
  const p = structuredClone(bearbeitet ?? neuePosition());
  p.kennung = pf.kennung.value.trim();
  p.kategorie = pf.kategorie.value;
  p.einheit = pf.einheit.value;
  p.typ = pf.typ.value.trim();
  p.serie = pf.serie.value.trim();
  p.herstellung = pf.herstellung.value ? pf.herstellung.value + '-01' : '';
  p.lagerart = pf.lagerart.value === 'stationär' ? 'stationär' : 'mobil';
  p.regel = pf.regel.value;
  p.revision = pf.revision.value;
  p.filterVerfall = pf.filterVerfall.value;
  p.tuev = pf.tuev.value;
  p.bemerkung = pf.bemerkung.value.trim();
  return p;
}

function teilKarte(titel: string, t: Teilfrist): string {
  if (!t.status) return '';
  return `<div><small>${esc(titel)}</small><strong class="mono">${datumDe(t.datum) || '–'}</strong>${statusChip(t.status)}</div>`;
}

const pPartner = $<HTMLSelectElement>('p-partner');

/** Auswahl des zugehörigen Pressluftatmers bzw. Lungenautomaten je nach gewählter Kategorie */
function partnerAuswahl(p: Position): void {
  const reihe = $('p-partner-reihe');
  reihe.hidden = !verknuepfbar(p);
  if (reihe.hidden) return;
  const istLa = p.kategorie === KAT_LA;
  $('p-partner-text').textContent = istLa ? 'Gehört zu Pressluftatmer' : 'Zugehöriger Lungenautomat';
  const gegen = istLa ? KAT_PA : KAT_LA;
  const vorher = pPartner.dataset.kategorie === p.kategorie ? pPartner.value : (bearbeitet ? (partner(aktiv, bearbeitet)?.id ?? '') : '');
  const kandidaten = aktive(aktiv)
    .filter((x) => x.kategorie === gegen && x.id !== p.id)
    .sort((a, b) => Number(b.einheit === p.einheit) - Number(a.einheit === p.einheit) || a.kennung.localeCompare(b.kennung, 'de', { numeric: true }));
  optionen(
    pPartner,
    [
      ['', '– keiner –'],
      ...kandidaten.map((x): [string, string] => {
        const belegt = partner(aktiv, x);
        const frei = !belegt || belegt.id === p.id;
        return [x.id, `${kurz(x)}${x.einheit ? ' · ' + x.einheit : ''}${frei ? '' : ` (bisher mit ${belegt.kennung || 'ohne Inventar-Nr.'})`}`];
      }),
    ],
    vorher
  );
  pPartner.dataset.kategorie = p.kategorie;
}

function formularAktualisieren(): void {
  const p = formularPosition();
  partnerAuswahl(p);
  const k = aktiv.einstellungen.kategorien.find((x) => x.id === p.kategorie);
  const zeigen = (feld: string, an: boolean): void => {
    $(feld).hidden = !an;
  };
  // Felder je Kategorie wie in der Vorlage; schon ausgefüllte Felder bleiben sichtbar
  zeigen('p-regel-feld', !k || k.regelMobil > 0 || k.regelStationaer > 0 || !!p.regel);
  zeigen('p-revision-feld', !k || k.revision > 0 || !!p.revision);
  zeigen('p-filter-feld', !k || k.verfall || !!p.filterVerfall);
  zeigen('p-tuev-feld', !k || k.tuev > 0 || !!p.tuev);
  zeigen('p-lagerart-feld', !k || k.regelMobil > 0 || k.regelStationaer > 0);
  $('p-hinweis').textContent = k?.hinweis ?? 'Bitte eine Kategorie wählen.';
  const a = auswerten(p, aktiv.einstellungen.kategorien, stand);
  $('p-berechnet').innerHTML =
    teilKarte(`Nächste Regelprüfung${a.regelIntervall ? ` (alle ${a.regelIntervall} Monate, ${p.lagerart})` : ''}`, a.regel) +
    teilKarte(`Nächste 6-Jahres-Revision${p.revision ? '' : ' (ab Herstelldatum)'}`, a.revision) +
    teilKarte('Filter haltbar bis', a.filter) +
    teilKarte('Nächste TÜV-Prüfung', a.tuev) +
    `<div class="gesamt"><small>Nächste Fälligkeit${a.tage === null ? '' : a.tage < 0 ? ` · seit ${-a.tage} Tagen überschritten` : a.tage === 0 ? ' · heute' : ` · in ${a.tage} Tagen`}</small><strong class="mono">${datumDe(a.naechste) || '–'}</strong>${statusChip(a.status)}<small>${esc(faelligText(a))}</small></div>`;
}

function positionOeffnen(p: Position, neu: boolean): void {
  bearbeitet = structuredClone(p);
  istNeu = neu;
  const { kategorien, einheiten } = aktiv.einstellungen;
  optionen(pf.kategorie, [['', '– bitte wählen –'], ...kategorien.map((k): [string, string] => [k.id, k.name])], p.kategorie);
  const einh: [string, string][] = [['', '–'], ...einheiten.map((e): [string, string] => [e, e])];
  if (p.einheit && !einheiten.includes(p.einheit)) einh.push([p.einheit, `${p.einheit} (nicht in der Liste)`]);
  optionen(pf.einheit, einh, p.einheit);
  pf.kennung.value = p.kennung;
  pf.typ.value = p.typ;
  pf.serie.value = p.serie;
  pf.herstellung.value = p.herstellung.slice(0, 7);
  pf.lagerart.value = p.lagerart;
  pf.regel.value = p.regel;
  pf.revision.value = p.revision;
  pf.filterVerfall.value = p.filterVerfall;
  pf.tuev.value = p.tuev;
  pf.bemerkung.value = p.bemerkung;
  delete pPartner.dataset.kategorie;
  $('typen').innerHTML = [...new Set(aktive(aktiv).map((x) => x.typ).filter(Boolean))].sort().map((t) => `<option value="${esc(t)}">`).join('');
  $('pos-titel').textContent = neu ? 'Neue Position' : `Position ${p.kennung || ''}`.trim();
  $('pos-loeschen').hidden = neu;
  $('pos-pruefung').hidden = neu;
  const box = $<HTMLDetailsElement>('p-verlauf-box');
  box.hidden = !p.verlauf.length;
  $('p-verlauf-zahl').textContent = `(${p.verlauf.length})`;
  $('p-verlauf').innerHTML = [...p.verlauf]
    .reverse()
    .map((v) => `<li><strong>${datumDe(v.datum)}</strong> ${esc(PRUEF_TEXT[v.art])}${v.pruefer ? ` – ${esc(v.pruefer)}` : ''}${v.bemerkung ? ` · ${esc(v.bemerkung)}` : ''}<span class="klein-grau">erfasst ${new Date(v.erfasst).toLocaleString('de-DE')}</span></li>`)
    .join('');
  formularAktualisieren();
  dlgPos.showModal();
  if (neu) pf.kennung.focus();
}

Object.values(pf).forEach((el) => el.addEventListener('input', formularAktualisieren));
Object.values(pf).forEach((el) => el.addEventListener('change', formularAktualisieren));

/** Wendet die gewählte Verknüpfung (Issue #2) auf die gespeicherte Position an. Liefert true bei Änderungen. */
function verknuepfungAnwenden(pos: Position): boolean {
  const wahl = $('p-partner-reihe').hidden ? '' : pPartner.value;
  const jetzt = new Date().toISOString();
  const geaendert: Position[] = [];
  if (pos.kategorie !== KAT_LA && pos.pressluftatmer) {
    pos.pressluftatmer = '';
    pos.geaendert = jetzt;
    geaendert.push(pos);
  }
  if (pos.kategorie === KAT_LA) geaendert.push(...verknuepfen(aktiv, pos.id, wahl, jetzt));
  else if (pos.kategorie === KAT_PA) {
    const bisher = partner(aktiv, pos);
    if ((bisher?.id ?? '') !== wahl) {
      if (bisher) geaendert.push(...verknuepfen(aktiv, bisher.id, '', jetzt));
      if (wahl) geaendert.push(...verknuepfen(aktiv, wahl, pos.id, jetzt));
    }
  } else geaendert.push(...loesen(aktiv, pos, jetzt));
  return geaendert.length > 0;
}

/** Übernimmt das Formular in den Bestand. Liefert die gespeicherte Position oder null. */
function positionSpeichern(): Position | null {
  const p = formularPosition();
  if (!p.kategorie) {
    fehler(new Error('Bitte eine Kategorie wählen.'));
    pf.kategorie.focus();
    return null;
  }
  const alt = aktiv.positionen.find((x) => x.id === p.id);
  let geaendert = false;
  if (!alt || JSON.stringify({ ...alt, geaendert: '' }) !== JSON.stringify({ ...p, geaendert: '' })) {
    p.geaendert = new Date().toISOString();
    if (alt) Object.assign(alt, p);
    else aktiv.positionen.push(p);
    geaendert = true;
  }
  const pos = alt ?? p;
  if (verknuepfungAnwenden(pos)) geaendert = true;
  if (geaendert) {
    speichern();
    render();
  }
  return pos;
}

$('pos-ok').addEventListener('click', () => {
  const p = positionSpeichern();
  if (!p) return;
  dlgPos.close();
  melden(istNeu ? `Position ${p.kennung} angelegt.` : 'Gespeichert.');
});
$('pos-abbrechen').addEventListener('click', () => dlgPos.close());
$('pos-loeschen').addEventListener('click', (ev) => {
  const knopf = ev.currentTarget as HTMLButtonElement;
  if (!bearbeitet || !bestaetigen(knopf, 'Wirklich löschen?')) return;
  const p = aktiv.positionen.find((x) => x.id === bearbeitet?.id);
  if (p) {
    const jetzt = new Date().toISOString();
    loesen(aktiv, p, jetzt);
    p.geloescht = jetzt;
    p.geaendert = jetzt;
    auswahl.delete(p.id);
    speichern();
    render();
  }
  dlgPos.close();
  melden('Position gelöscht.');
});
$('pos-kopie').addEventListener('click', () => {
  const p = positionSpeichern();
  if (!p) return;
  const { id: _id, verlauf: _v, geaendert: _g, geloescht: _l, kennung: _k, serie: _s, pressluftatmer: _pl, ...rest } = p;
  dlgPos.close();
  positionOeffnen(neuePosition(rest), true);
  melden('Kopie: Inventar-Nr. und Serien-Nr. eintragen, dann „Speichern“.');
});
$('pos-pruefung').addEventListener('click', () => {
  const p = positionSpeichern();
  if (!p) return;
  dlgPos.close();
  pruefungOeffnen([p.id]);
});
$('btn-position-neu').addEventListener('click', () => {
  const vorlage: Partial<Position> = {};
  if (filter.einheit && filter.einheit !== '∅') vorlage.einheit = filter.einheit;
  if (filter.kategorie) vorlage.kategorie = filter.kategorie;
  positionOeffnen(neuePosition(vorlage), true);
});

// ---------- Prüfung eintragen ----------

const dlgPr = $<HTMLDialogElement>('dlg-pruefung');
let pruefZiel: string[] = [];

function anwendbar(p: Position, art: PruefArt): boolean {
  const k = aktiv.einstellungen.kategorien.find((x) => x.id === p.kategorie);
  if (!k) return false;
  if (art === 'regel') return (p.lagerart === 'stationär' ? k.regelStationaer : k.regelMobil) > 0;
  if (art === 'revision') return k.revision > 0;
  if (art === 'filter') return k.verfall;
  return k.tuev > 0;
}

function pruefungOeffnen(ids: string[]): void {
  pruefZiel = ids;
  const ps = aktiv.positionen.filter((p) => ids.includes(p.id));
  const arten = (['regel', 'revision', 'tuev', 'filter'] as PruefArt[]).filter((a) => ps.some((p) => anwendbar(p, a)));
  if (!arten.length) {
    fehler(new Error('Für die gewählten Positionen ist keine Prüfung anzuwenden (Kategorie prüfen).'));
    return;
  }
  optionen(
    $<HTMLSelectElement>('pr-art'),
    arten.map((a): [string, string] => {
      const n = ps.filter((p) => anwendbar(p, a)).length;
      return [a, PRUEF_TEXT[a] + (n < ps.length ? ` (gilt für ${n} von ${ps.length})` : '')];
    }),
    arten[0] ?? ''
  );
  $('pr-umfang').textContent =
    ps.length === 1 ? `Position ${ps[0]?.kennung || katName(ps[0]?.kategorie ?? '')}` : `${ps.length} Positionen: ${ps.map((p) => p.kennung || '–').slice(0, 12).join(', ')}${ps.length > 12 ? ' …' : ''}`;
  $<HTMLInputElement>('pr-pruefer').value = localStorage.getItem(PRUEFER_SCHLUESSEL) ?? '';
  $<HTMLInputElement>('pr-bemerkung').value = '';
  artGewaehlt();
  dlgPr.showModal();
}

function artGewaehlt(): void {
  const filterArt = $<HTMLSelectElement>('pr-art').value === 'filter';
  $('pr-datum-text').textContent = filterArt ? 'Neues Verfalldatum des Filters' : 'Datum der Prüfung';
  $<HTMLInputElement>('pr-datum').value = filterArt ? '' : heute();
}
$('pr-art').addEventListener('change', artGewaehlt);
$('pr-abbrechen').addEventListener('click', () => dlgPr.close());
$('pr-ok').addEventListener('click', () => {
  const art = $<HTMLSelectElement>('pr-art').value as PruefArt;
  const datum = $<HTMLInputElement>('pr-datum').value;
  const pruefer = $<HTMLInputElement>('pr-pruefer').value;
  if (!datum) {
    fehler(new Error('Bitte ein Datum eintragen.'));
    return;
  }
  if (art !== 'filter' && datum > heute()) {
    fehler(new Error('Das Datum der Prüfung liegt in der Zukunft.'));
    return;
  }
  let n = 0;
  let aelter = 0;
  const jetzt = new Date();
  for (const p of aktiv.positionen) {
    if (!pruefZiel.includes(p.id) || p.geloescht || !anwendbar(p, art)) continue;
    if (!pruefungEintragen(p, art, datum, pruefer, $<HTMLInputElement>('pr-bemerkung').value, jetzt)) aelter++;
    n++;
  }
  try {
    localStorage.setItem(PRUEFER_SCHLUESSEL, pruefer.trim());
  } catch {
    /* egal */
  }
  auswahl.clear();
  speichern();
  render();
  dlgPr.close();
  melden(
    `${PRUEF_TEXT[art]} am ${datumDe(datum)} für ${n} Position${n === 1 ? '' : 'en'} eingetragen.` +
      (aelter ? ` Bei ${aelter} war bereits ein jüngeres Datum eingetragen – nur im Prüfverlauf vermerkt.` : ''),
    6000
  );
});
$('btn-pruefung').addEventListener('click', () => pruefungOeffnen([...auswahl]));

// ---------- Einstellungen ----------

function einstellungenGeaendert(): void {
  aktiv.einstellungen.geaendert = new Date().toISOString();
  speichern();
}

function einstellungenRendern(): void {
  $('fristen-grundlage').textContent = FRISTEN_GRUNDLAGE;
  $('lagerart-hinweis').textContent = LAGERART_HINWEIS;
  $('grundlagen').innerHTML = GRUNDLAGEN.map((g) => `<li>${esc(g)}</li>`).join('');
  const benutzt = (id: string): number => aktive(aktiv).filter((p) => p.kategorie === id).length;
  const zahl = (k: Kategorie, feld: keyof Kategorie): string =>
    `<input type="number" min="0" step="1" data-feld="${feld}" value="${(k[feld] as number) || ''}" aria-label="${feld}">`;
  $('fristen').innerHTML = aktiv.einstellungen.kategorien
    .map((k) => {
      const n = benutzt(k.id);
      return `<tr data-id="${k.id}">
      <td><input type="text" data-feld="name" value="${esc(k.name)}" aria-label="Kategorie"><textarea data-feld="hinweis" rows="2" placeholder="Hinweis">${esc(k.hinweis)}</textarea><span class="klein-grau">${n} Position${n === 1 ? '' : 'en'}</span></td>
      <td>${zahl(k, 'regelMobil')}</td><td>${zahl(k, 'regelStationaer')}</td><td>${zahl(k, 'revision')}</td><td>${zahl(k, 'tuev')}</td>
      <td>${zahl(k, 'vorwarnRegel')}</td><td>${zahl(k, 'vorwarnSonst')}</td>
      <td><input type="checkbox" data-feld="verfall"${k.verfall ? ' checked' : ''} aria-label="Verfalldatum überwachen"></td>
      <td><button class="knopf-flach gefahr" data-weg title="${n ? 'Wird noch verwendet' : 'Kategorie entfernen'}"${n ? ' disabled' : ''}>✕</button></td></tr>`;
    })
    .join('');
  const einh = aktiv.einstellungen.einheiten;
  $('einheiten').innerHTML = einh
    .map((e, i) => {
      const n = aktive(aktiv).filter((p) => p.einheit === e).length;
      return `<li data-i="${i}"><input value="${esc(e)}" aria-label="Einheit"><small>${n} Position${n === 1 ? '' : 'en'}</small>
      <button class="knopf-flach" data-hoch title="nach oben"${i ? '' : ' disabled'}>▲</button>
      <button class="knopf-flach gefahr" data-weg title="${n ? 'Wird noch verwendet' : 'Einheit entfernen'}"${n ? ' disabled' : ''}>✕</button></li>`;
    })
    .join('');
}

$('fristen').addEventListener('change', (ev) => {
  const el = ev.target as HTMLInputElement | HTMLTextAreaElement;
  const id = el.closest<HTMLElement>('tr')?.dataset.id;
  const k = aktiv.einstellungen.kategorien.find((x) => x.id === id);
  const feld = el.dataset.feld as keyof Kategorie | undefined;
  if (!k || !feld) return;
  if (feld === 'name') {
    const name = el.value.trim();
    if (!name || aktiv.einstellungen.kategorien.some((x) => x !== k && x.name === name)) {
      fehler(new Error('Der Name fehlt oder ist schon vergeben.'));
      el.value = k.name;
      return;
    }
    k.name = name;
  } else if (feld === 'hinweis') k.hinweis = el.value.trim();
  else if (feld === 'verfall') k.verfall = (el as HTMLInputElement).checked;
  else {
    const n = Math.max(0, Math.round(Number(el.value) || 0));
    (k[feld] as number) = n;
    el.value = n ? String(n) : '';
  }
  einstellungenGeaendert();
});
$('fristen').addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-weg]');
  const id = b?.closest<HTMLElement>('tr')?.dataset.id;
  if (!b || !id || !bestaetigen(b, 'Entfernen?')) return;
  aktiv.einstellungen.kategorien = aktiv.einstellungen.kategorien.filter((k) => k.id !== id);
  einstellungenGeaendert();
  einstellungenRendern();
});
$('btn-kategorie-neu').addEventListener('click', () => {
  let name = 'Neue Kategorie';
  for (let i = 2; aktiv.einstellungen.kategorien.some((k) => k.name === name); i++) name = `Neue Kategorie ${i}`;
  aktiv.einstellungen.kategorien.push({
    id: Math.random().toString(36).slice(2, 10),
    name,
    regelMobil: 0,
    regelStationaer: 0,
    revision: 0,
    tuev: 0,
    vorwarnRegel: 30,
    vorwarnSonst: 90,
    verfall: false,
    hinweis: '',
  });
  einstellungenGeaendert();
  einstellungenRendern();
});
$('btn-vorgaben').addEventListener('click', (ev) => {
  if (!bestaetigen(ev.currentTarget as HTMLButtonElement, 'Wirklich zurücksetzen?')) return;
  for (const v of KATEGORIEN_VORGABE) {
    const k = aktiv.einstellungen.kategorien.find((x) => x.id === v.id);
    if (k) Object.assign(k, { ...v });
    else aktiv.einstellungen.kategorien.push({ ...v });
  }
  einstellungenGeaendert();
  einstellungenRendern();
  melden('Fristen, Vorwarnzeiten und Hinweise der Vorlage wiederhergestellt.');
});

$('einheiten').addEventListener('change', (ev) => {
  const el = ev.target as HTMLInputElement;
  const i = Number(el.closest<HTMLElement>('li')?.dataset.i);
  const alt = aktiv.einstellungen.einheiten[i];
  const neu = el.value.trim();
  if (alt === undefined) return;
  if (!neu || aktiv.einstellungen.einheiten.some((e, j) => j !== i && e === neu)) {
    fehler(new Error('Der Name fehlt oder ist schon vergeben.'));
    el.value = alt;
    return;
  }
  aktiv.einstellungen.einheiten[i] = neu;
  const jetzt = new Date().toISOString();
  let n = 0;
  for (const p of aktive(aktiv)) {
    if (p.einheit !== alt) continue;
    p.einheit = neu;
    p.geaendert = jetzt;
    n++;
  }
  einstellungenGeaendert();
  einstellungenRendern();
  if (n) melden(`Einheit umbenannt – ${n} Position${n === 1 ? '' : 'en'} angepasst.`);
});
$('einheiten').addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button');
  const i = Number(b?.closest<HTMLElement>('li')?.dataset.i);
  const liste = aktiv.einstellungen.einheiten;
  if (!b || Number.isNaN(i)) return;
  if (b.hasAttribute('data-hoch') && i > 0) {
    [liste[i - 1], liste[i]] = [liste[i] as string, liste[i - 1] as string];
  } else if (b.hasAttribute('data-weg')) {
    if (!bestaetigen(b, 'Entfernen?')) return;
    liste.splice(i, 1);
  } else return;
  einstellungenGeaendert();
  einstellungenRendern();
});
function einheitHinzu(): void {
  const el = $<HTMLInputElement>('einheit-neu');
  const name = el.value.trim();
  if (!name) return;
  if (aktiv.einstellungen.einheiten.includes(name)) {
    fehler(new Error('Diese Einheit gibt es schon.'));
    return;
  }
  aktiv.einstellungen.einheiten.push(name);
  el.value = '';
  einstellungenGeaendert();
  einstellungenRendern();
}
$('btn-einheit-neu').addEventListener('click', einheitHinzu);
$<HTMLInputElement>('einheit-neu').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') einheitHinzu();
});

// ---------- Kopf ----------

$<HTMLInputElement>('f-name').addEventListener('input', (ev) => {
  aktiv.name = (ev.target as HTMLInputElement).value;
  speichern();
});
document.querySelectorAll<HTMLButtonElement>('.reiter-knopf').forEach((k) => k.addEventListener('click', () => reiterWechseln(k.dataset.reiter as Reiter)));


$('btn-neu').addEventListener('click', () => {
  if (istLeer(aktiv)) {
    $<HTMLInputElement>('f-name').focus();
    return;
  }
  const b = neuerBestand();
  speicher.speichere(b);
  laden(b.id);
  reiterWechseln('uebersicht');
  $<HTMLInputElement>('f-name').focus();
});
$('btn-liste').addEventListener('click', () => document.body.classList.toggle('liste-offen'));

// ---------- Einlesen (Link, QR-Code, App-Datei, PDF, Excel) ----------

function istLeer(b: Bestand): boolean {
  return !b.name.trim() && !b.positionen.length;
}

/** Ein noch leerer, unbenannter Bestand (z. B. beim ersten Start angelegt) wird beim Einlesen nicht gebraucht. */
function leerenEntfernen(ausser: string): void {
  if (aktiv.id !== ausser && istLeer(aktiv)) speicher.loesche(aktiv.id);
}

/** Übernimmt einen eingelesenen Bestand: neu anlegen oder mit der vorhandenen Fassung zusammenführen. */
function uebernehmen(ein: Bestand, zeigen = true): string {
  const hier = speicher.hole(ein.id);
  let text: string;
  if (!hier) {
    speicher.speichere(ein, false);
    text = `„${bezeichnung(ein)}“ übernommen (${aktive(ein).length} Positionen).`;
  } else {
    const r = zusammenfuehren(hier, ein);
    if (gleich(r.bestand, hier)) text = `„${bezeichnung(hier)}“ ist bereits auf dem neuesten Stand.`;
    else {
      speicher.speichere(r.bestand, false);
      text = `„${bezeichnung(r.bestand)}“ zusammengeführt: ${r.neu} neu, ${r.aktualisiert} aktualisiert.`;
    }
  }
  if (zeigen) {
    leerenEntfernen(ein.id);
    laden(ein.id);
    ordnerPlanen();
  } else if (ein.id === aktiv.id) {
    const b = speicher.hole(ein.id);
    if (b) aktiv = b;
  }
  return text;
}

async function dateiEinlesen(datei: File): Promise<void> {
  const bytes = new Uint8Array(await datei.arrayBuffer());
  const istPdf = datei.type === 'application/pdf' || /\.pdf$/i.test(datei.name) || new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
  let text: string | null;
  if (istPdf) {
    text = await datenAuslesen(bytes, PDF_DATEN_PRUEFTERMINE);
    if (!text) throw new Error('Diese PDF enthält keine Daten der App Atemschutz-Prüftermine (nur PDFs aus dieser App lassen sich einlesen).');
  } else if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    throw new Error('Das ist eine Excel-Datei – bitte über „⤒ Excel einlesen“ übernehmen.');
  } else text = new TextDecoder().decode(bytes);
  const liste = dateiLesen(text);
  const texte = liste.map((b, i) => uebernehmen(b, i === liste.length - 1));
  melden(texte.join(' '), 8000);
}

async function excelEinlesen(datei: File): Promise<void> {
  melden('Excel-Datei wird gelesen …');
  const name = datei.name.replace(/\.xlsx$/i, '').replace(/[_]+/g, ' ').trim();
  const r = await excelLesen(await datei.arrayBuffer(), name);
  speicher.speichere(r.bestand);
  leerenEntfernen(r.bestand.id);
  laden(r.bestand.id);
  ordnerPlanen();
  reiterWechseln('uebersicht');
  melden(
    `Excel übernommen: ${r.bestand.positionen.length} Positionen als neuer Bestand „${name}“.` +
      (r.unbekannteKategorien.length ? ` Unbekannte Kategorien (Positionen ohne Kategorie): ${r.unbekannteKategorien.join(', ')}.` : '') +
      ' Bezeichnung oben bei Bedarf anpassen.',
    9000
  );
}

$<HTMLInputElement>('datei-import').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const datei = input.files?.[0];
  input.value = '';
  if (datei) dateiEinlesen(datei).catch(fehler);
});
$<HTMLInputElement>('excel-import').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const datei = input.files?.[0];
  input.value = '';
  if (datei) excelEinlesen(datei).catch(fehler);
});

// ---------- Ausgabe: PDF, Excel, App-Datei ----------

async function pdfBlob(b = aktiv): Promise<Blob> {
  const bytes = await pdfErzeugen(b);
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}

const btnPdf = $<HTMLButtonElement>('btn-pdf');
btnPdf.addEventListener('click', () => void mitKnopf(btnPdf, async () => herunterladen(await pdfBlob(), dateiName(aktiv, '.pdf'))));
const btnDrucken = $<HTMLButtonElement>('btn-drucken');
btnDrucken.addEventListener('click', () => {
  // Fenster sofort öffnen (sonst blockiert der Browser das Pop-up), PDF danach hineinladen
  const w = window.open('', '_blank');
  void mitKnopf(btnDrucken, async () => {
    try {
      const blob = await pdfBlob();
      const url = URL.createObjectURL(blob);
      if (w) w.location.href = url;
      else herunterladen(blob, dateiName(aktiv, '.pdf'));
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch (e) {
      w?.close();
      throw e;
    }
  });
});

const btnExcel = $<HTMLButtonElement>('btn-excel');
btnExcel.addEventListener('click', () => void mitKnopf(btnExcel, async () => herunterladen(await excelErzeugen(aktiv), dateiName(aktiv, '.xlsx'))));

const appDatei = (b = aktiv): Blob => new Blob([dateiInhalt([b])], { type: 'application/json' });
$('btn-datei').addEventListener('click', () => herunterladen(appDatei(), dateiName(aktiv, ordner.ENDUNG)));

// Teilen über das Teilen-Menü des Geräts (Web Share API): navigator.share() muss unmittelbar aus dem Klick heraus
// aufgerufen werden – deshalb wird die PDF vorab im Hintergrund erzeugt. Chrome & Co. teilen nur bestimmte
// Dateitypen; .json gehört nicht dazu, Text (.txt) schon. Der Inhalt ist in beiden Fällen dieselbe App-Datei.
const teilenMoeglich = typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
function teilbar(f: File): boolean {
  try {
    return teilenMoeglich && navigator.canShare({ files: [f] });
  } catch {
    return false;
  }
}
const pdfTeilbar = teilbar(new File(['%PDF'], 'test.pdf', { type: 'application/pdf' }));
function teilbareAppDatei(blob: Blob, basis: string): File | null {
  for (const f of [new File([blob], basis + ordner.ENDUNG, { type: 'application/json' }), new File([blob], basis + '.prueftermine.txt', { type: 'text/plain' })]) {
    if (teilbar(f)) return f;
  }
  return null;
}
const appDateiTeilbar = !!teilbareAppDatei(new Blob(['{}']), 'test');

const standSchluessel = (b: Bestand): string => `${b.id}:${b.geaendert}:${heute()}`;
let fertigePdf: { schluessel: string; blob: Blob } | null = null;
let teilenZeit = 0;

function teilenVorbereiten(): void {
  if (!pdfTeilbar) return;
  clearTimeout(teilenZeit);
  teilenZeit = window.setTimeout(() => {
    const b = aktiv;
    const schluessel = standSchluessel(b);
    if (fertigePdf?.schluessel === schluessel) return;
    pdfBlob(b)
      .then((blob) => {
        if (standSchluessel(aktiv) === schluessel) fertigePdf = { schluessel, blob };
      })
      .catch(() => undefined);
  }, 800);
}

function teilenAbgelehnt(e: unknown, blob: Blob, name: string, was: string): void {
  if ((e as Error).name === 'AbortError') return;
  herunterladen(blob, name);
  melden(`Teilen wurde vom Browser abgelehnt – ${was} gespeichert.`, 6000);
}

const btnPdfTeilen = $<HTMLButtonElement>('btn-pdf-teilen');
btnPdfTeilen.hidden = !pdfTeilbar;
btnPdfTeilen.addEventListener('click', () => {
  const bereit = fertigePdf?.schluessel === standSchluessel(aktiv) ? fertigePdf.blob : null;
  const name = dateiName(aktiv, '.pdf');
  if (bereit) {
    // ohne vorheriges await – sonst verfällt die Nutzeraktion
    navigator.share({ files: [new File([bereit], name, { type: 'application/pdf' })], title: `Prüftermine ${bezeichnung(aktiv)}` }).catch((e: unknown) => teilenAbgelehnt(e, bereit, name, 'PDF'));
    return;
  }
  void mitKnopf(btnPdfTeilen, async () => {
    herunterladen(await pdfBlob(), name);
    melden('Die PDF war noch nicht fertig vorbereitet – sie wurde gespeichert.', 6000);
  });
});

const btnDateiTeilen = $<HTMLButtonElement>('btn-datei-teilen');
btnDateiTeilen.hidden = !appDateiTeilbar;
btnDateiTeilen.addEventListener('click', () => {
  const blob = appDatei();
  const datei = teilbareAppDatei(blob, dateiName(aktiv, ''));
  if (!datei) {
    herunterladen(blob, dateiName(aktiv, ordner.ENDUNG));
    return;
  }
  navigator.share({ files: [datei], title: `Prüftermine ${bezeichnung(aktiv)}` }).catch((e: unknown) => teilenAbgelehnt(e, blob, dateiName(aktiv, ordner.ENDUNG), 'App-Datei'));
});

// ---------- Link & QR ----------

let qrCodes: string[] = [];
let qrIndex = 0;

function qrZeigen(): void {
  $('qr').innerHTML = qrSvg(qrCodes[qrIndex] ?? '');
  $('qr-blaettern').hidden = qrCodes.length < 2;
  $('qr-stand').textContent = `Code ${qrIndex + 1} von ${qrCodes.length}`;
}

$('btn-teilen').addEventListener('click', () => {
  try {
    qrCodes = qrInhalte(aktiv);
    qrIndex = 0;
    $<HTMLTextAreaElement>('link').value = linkFuer(aktiv);
    $('teilen-umfang').textContent =
      (qrCodes.length > 1 ? `QR-Code: verteilt auf ${qrCodes.length} Codes – alle nacheinander einlesen.` : 'QR-Code: der ganze Bestand in einem Code.') +
      ' Der Prüfverlauf ist nur im Link und in App-Datei/PDF enthalten, nicht im QR-Code. Stand jetzt – spätere Änderungen bitte erneut weitergeben.';
    qrZeigen();
    $<HTMLDialogElement>('dlg-teilen').showModal();
  } catch (e) {
    fehler(e);
  }
});
$('qr-zurueck').addEventListener('click', () => {
  qrIndex = (qrIndex - 1 + qrCodes.length) % qrCodes.length;
  qrZeigen();
});
$('qr-weiter').addEventListener('click', () => {
  qrIndex = (qrIndex + 1) % qrCodes.length;
  qrZeigen();
});
$('btn-link-kopieren').addEventListener('click', () => {
  const t = $<HTMLTextAreaElement>('link').value;
  navigator.clipboard.writeText(t).then(
    () => melden('Link kopiert.'),
    () => {
      $<HTMLTextAreaElement>('link').select();
      melden('Bitte den markierten Link kopieren.');
    }
  );
});
const btnLinkTeilen = $<HTMLButtonElement>('btn-link-teilen');
btnLinkTeilen.hidden = !('share' in navigator);
btnLinkTeilen.addEventListener('click', () => {
  navigator.share({ title: `Prüftermine ${bezeichnung(aktiv)}`, url: $<HTMLTextAreaElement>('link').value }).catch(() => undefined);
});
const btnQrPng = $<HTMLButtonElement>('btn-qr-png');
btnQrPng.addEventListener('click', () =>
  void mitKnopf(btnQrPng, () => qrPngSpeichern(qrCodes[qrIndex] ?? '', dateiName(aktiv, qrCodes.length > 1 ? ` QR ${qrIndex + 1} von ${qrCodes.length}.png` : ' QR.png')))
);
const btnQrPdf = $<HTMLButtonElement>('btn-qr-pdf');
btnQrPdf.addEventListener('click', () =>
  void mitKnopf(btnQrPdf, async () => {
    const bytes = await qrPdf(qrCodes, `Prüftermine ${bezeichnung(aktiv)}`);
    herunterladen(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), dateiName(aktiv, ' QR-Codes.pdf'));
  })
);

// ---------- Löschen und Sicherung ----------

$('btn-loeschen').addEventListener('click', () => {
  $('loeschen-name').textContent = bezeichnung(aktiv);
  void ordner.status().then((s) => ($('loeschen-ordner').hidden = s !== 'verbunden'));
  $<HTMLDialogElement>('dlg-loeschen').showModal();
});
$('loeschen-abbrechen').addEventListener('click', () => $<HTMLDialogElement>('dlg-loeschen').close());
$('loeschen-sichern').addEventListener('click', () => $('btn-datei').click());
$('loeschen-ok').addEventListener('click', () => {
  const weg = aktiv;
  speicher.loesche(weg.id);
  void ordner.loeschen(weg).catch(() => undefined);
  $<HTMLDialogElement>('dlg-loeschen').close();
  let b = speicher.alle()[0];
  if (!b) {
    b = neuerBestand();
    speicher.speichere(b);
  }
  laden(b.id);
  melden('Bestand gelöscht.');
});

$('btn-alle-sichern').addEventListener('click', () => {
  herunterladen(new Blob([dateiInhalt(speicher.alle())], { type: 'application/json' }), `Prueftermine Sicherung ${heute()}${ordner.ENDUNG}`);
});

// ---------- Ordner auf dem PC ----------

let ordnerZeit = 0;
let letzterAbgleich = 0;
let zuletztGeschrieben = '';

async function ordnerUi(): Promise<void> {
  if (!ordner.ordnerMoeglich()) {
    $('ordner-status').textContent = 'Ablage in einem Ordner auf dem PC ist nur in Chrome oder Edge am PC möglich. Bitte regelmäßig „Alle als Datei sichern“.';
    ['btn-ordner', 'btn-ordner-erlauben', 'btn-ordner-abgleich', 'btn-ordner-trennen'].forEach((id) => ($(id).hidden = true));
    return;
  }
  const s = await ordner.status();
  const name = ordner.ordnerName() || 'Ordner';
  $('btn-ordner').hidden = s === 'verbunden' || s === 'erneut-erlauben';
  $('btn-ordner-erlauben').hidden = s !== 'erneut-erlauben';
  $('btn-ordner-abgleich').hidden = s !== 'verbunden';
  $('btn-ordner-trennen').hidden = s === 'keiner';
  $('ordner-status').textContent =
    s === 'verbunden'
      ? `📁 Ordner „${name}“ verbunden – jede Änderung wird dort als App-Datei gespeichert.${zuletztGeschrieben ? ` Zuletzt gespeichert ${zuletztGeschrieben}.` : ''}`
      : s === 'erneut-erlauben'
        ? `📁 Ordner „${name}“: Zugriff nach dem Neustart bitte wieder erlauben.`
        : s === 'verweigert'
          ? `📁 Zugriff auf „${name}“ wurde verweigert – Ordner neu wählen.`
          : 'Kein Ordner gewählt. Optional: Ordner auf dem PC wählen, in dem jeder Bestand automatisch als Datei gespeichert wird.';
  $('kopf-hinweis').textContent = s === 'verbunden' ? `Daten lokal und im Ordner „${name}“` : 'Daten bleiben lokal auf diesem Gerät';
}

function ordnerPlanen(): void {
  clearTimeout(ordnerZeit);
  ordnerZeit = window.setTimeout(() => {
    const b = speicher.hole(aktiv.id);
    if (!b || istLeer(b)) return;
    ordner
      .schreiben(b)
      .then((ok) => {
        if (!ok) return;
        zuletztGeschrieben = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        void ordnerUi();
      })
      .catch((e: unknown) => {
        $('ordner-status').textContent = '⚠ Speichern im Ordner fehlgeschlagen: ' + (e instanceof Error ? e.message : String(e));
      });
  }, 800);
}

/** Dateien im Ordner einlesen, mit dem Browser zusammenführen und den Stand zurückschreiben. */
async function ordnerAbgleich(still = false): Promise<void> {
  if ((await ordner.status()) !== 'verbunden') return;
  letzterAbgleich = Date.now();
  const { bestaende, fehler: f } = await ordner.lesen();
  const texte: string[] = [];
  for (const b of bestaende) {
    const vorher = speicher.hole(b.id);
    const t = uebernehmen(b, false);
    if (!vorher || !gleich(vorher, speicher.hole(b.id) ?? vorher)) texte.push(t);
  }
  // Ein leerer, unbenannter Bestand (Start ohne Daten) wird durch die Bestände aus dem Ordner ersetzt
  if (bestaende.length && istLeer(aktiv) && !bestaende.some((b) => b.id === aktiv.id)) {
    speicher.loesche(aktiv.id);
    const erster = speicher.hole(bestaende[0]?.id ?? '');
    if (erster) aktiv = erster;
  }
  const imOrdner = new Map(bestaende.map((b) => [b.id, b]));
  for (const b of speicher.alle()) {
    const datei = imOrdner.get(b.id);
    if (!istLeer(b) && (!datei || !gleich(datei, b))) await ordner.schreiben(b);
  }
  zuletztGeschrieben = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  laden(aktiv.id);
  await ordnerUi();
  if (texte.length || f.length) melden(['Aus dem Ordner: ' + (texte.join(' ') || 'nichts Neues.'), ...f.map((x) => '⚠ ' + x)].join(' '), 9000);
  else if (!still) melden('Ordner abgeglichen – alles auf dem neuesten Stand.');
}

const btnOrdner = $<HTMLButtonElement>('btn-ordner');
btnOrdner.addEventListener('click', () =>
  void mitKnopf(btnOrdner, async () => {
    if (!(await ordner.waehlen())) return;
    await ordnerAbgleich(true);
    melden(`Ordner „${ordner.ordnerName()}“ verbunden – die Bestände werden dort gespeichert.`, 6000);
  })
);
const btnErlauben = $<HTMLButtonElement>('btn-ordner-erlauben');
btnErlauben.addEventListener('click', () =>
  void mitKnopf(btnErlauben, async () => {
    if (await ordner.erlauben()) await ordnerAbgleich();
    else await ordnerUi();
  })
);
const btnAbgleich = $<HTMLButtonElement>('btn-ordner-abgleich');
btnAbgleich.addEventListener('click', () => void mitKnopf(btnAbgleich, () => ordnerAbgleich()));
$('btn-ordner-trennen').addEventListener('click', (ev) => {
  if (!bestaetigen(ev.currentTarget as HTMLButtonElement, 'Wirklich trennen?')) return;
  void ordner.trennen().then(() => {
    zuletztGeschrieben = '';
    void ordnerUi();
    melden('Ordner getrennt. Die Dateien im Ordner bleiben erhalten.');
  });
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - letzterAbgleich > 30_000) void ordnerAbgleich(true).catch(() => undefined);
});

// ---------- QR-Code einlesen ----------

const sammler = new TeileSammler();
const gefunden = new Map<string, Bestand>();
const teilStand = new Map<string, string>();
const leser = new KameraLeser($<HTMLVideoElement>('qrl-video'), (t) => codeVerarbeiten(t));
let letzterCode = '';

function qrlStatus(text: string, istFehler = false): void {
  const s = $('qrl-status');
  s.textContent = text;
  s.classList.toggle('fehler', istFehler);
}

function qrlListe(): void {
  const ul = $('qrl-liste');
  ul.innerHTML = '';
  for (const [, t] of teilStand) ul.insertAdjacentHTML('beforeend', `<li>▦ <span>${esc(t)}</span></li>`);
  for (const b of gefunden.values()) ul.insertAdjacentHTML('beforeend', `<li>✓ <span>${esc(bezeichnung(b))} (${aktive(b).length} Positionen)</span></li>`);
  $<HTMLButtonElement>('qrl-uebernehmen').disabled = !gefunden.size;
}

function teilAufnehmen(t: Teil): void {
  const r = sammler.hinzu(t);
  if (r.bestand) {
    teilStand.delete(t.kennung);
    gefunden.set(r.bestand.id, r.bestand);
    qrlStatus(`Alle ${r.n} Codes gelesen: ${bezeichnung(r.bestand)}.`);
    if (leser.aktiv) leserStoppen();
  } else {
    teilStand.set(t.kennung, `Mehrteiliger Code: ${r.vorhanden} von ${r.n} gelesen`);
    qrlStatus(`Code ${t.i} von ${t.n} gelesen – weiter mit dem nächsten.`);
  }
  qrlListe();
}

function codeVerarbeiten(text: string): void {
  if (text === letzterCode) return;
  letzterCode = text;
  try {
    const g = lesen(text);
    if (g.art === 'bestand') {
      gefunden.set(g.bestand.id, g.bestand);
      qrlStatus(`Gelesen: ${bezeichnung(g.bestand)}.`);
      if (leser.aktiv) leserStoppen();
      qrlListe();
    } else teilAufnehmen(g.teil);
  } catch {
    qrlStatus('Kein Code der App Atemschutz-Prüftermine.', true);
  }
}

function leserStoppen(): void {
  leser.stoppen();
  $('qrl-kamera').hidden = true;
  $('qrl-kamera-btn').textContent = '📷 Kamera starten';
}

function qrLesenOeffnen(): void {
  gefunden.clear();
  teilStand.clear();
  letzterCode = '';
  qrlStatus('');
  qrlListe();
  $('qrl-kamera-btn').hidden = !kameraVerfuegbar();
  $<HTMLDialogElement>('dlg-qr-lesen').showModal();
}

$('btn-qr-lesen').addEventListener('click', qrLesenOeffnen);
$('qrl-kamera-btn').addEventListener('click', () => {
  if (leser.aktiv) {
    leserStoppen();
    return;
  }
  $('qrl-kamera').hidden = false;
  $('qrl-kamera-btn').textContent = '■ Kamera stoppen';
  leser.starten().catch((e: unknown) => {
    leserStoppen();
    qrlStatus('Kamera nicht verfügbar: ' + (e instanceof Error ? e.message : String(e)), true);
  });
});
$<HTMLInputElement>('qrl-datei').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const dateien = [...(input.files ?? [])];
  input.value = '';
  void (async () => {
    for (const d of dateien) {
      const t = await codeAusDatei(d).catch(() => null);
      if (t) codeVerarbeiten(t);
      else qrlStatus(`In „${d.name}“ wurde kein QR-Code gefunden.`, true);
    }
  })();
});

// ---------- Handy als Scanner (PC-Seite) ----------

let empfaenger: Empfaenger | null = null;

function handyStatus(text: string, art: 'ok' | 'fehler' | '' = ''): void {
  const s = $('qrl-handy-status');
  s.textContent = text;
  s.className = 'qrl-status' + (art ? ' ' + art : '');
}

function handyBeenden(): void {
  empfaenger?.beenden();
  empfaenger = null;
  $('qrl-handy').hidden = true;
  $('qrl-handy-btn').hidden = false;
}

async function handyKoppeln(): Promise<void> {
  if (leser.aktiv) leserStoppen();
  $('qrl-handy').hidden = false;
  $('qrl-handy-btn').hidden = true;
  $('qrl-handy-qr').innerHTML = '';
  handyStatus('Verbindung wird vorbereitet …');
  try {
    empfaenger = await empfangen({
      verbunden: (geraet) => handyStatus(`✓ Handy verbunden (${geraet}) – QR-Codes jetzt mit dem Handy scannen.`, 'ok'),
      getrennt: () => handyStatus('Handy getrennt. Zum erneuten Verbinden den Code noch einmal scannen.'),
      fehler: (t) => handyStatus(t, 'fehler'),
      code: (text) => {
        letzterCode = '';
        codeVerarbeiten(text);
        const st = $('qrl-status');
        return { ok: !st.classList.contains('fehler'), text: st.textContent || 'Übertragen.' };
      },
    });
    $('qrl-handy-qr').innerHTML = qrSvg(scannerAdresse(empfaenger.kennung));
    handyStatus('Warte auf das Handy …');
  } catch (e) {
    handyStatus(e instanceof Error ? e.message : String(e), 'fehler');
  }
}

$('qrl-handy-btn').addEventListener('click', () => void handyKoppeln());
$('qrl-handy-ende').addEventListener('click', handyBeenden);

// ---------- Scanner-Modus (Handy-Seite) ----------

let sender: Sender | null = null;
let fsLeser: KameraLeser | null = null;
let fsLetzter = '';

function fsStatus(text: string, art: 'ok' | 'fehler' | '' = ''): void {
  const s = $('fs-status');
  s.textContent = text;
  s.className = 'qrl-status' + (art ? ' ' + art : '');
}

function fsKameraStarten(): void {
  if (!fsLeser || fsLeser.aktiv) return;
  $('fs-kamera').hidden = false;
  $('fs-kamera-btn').hidden = true;
  fsLeser.starten().catch((e: unknown) => {
    $('fs-kamera').hidden = true;
    $('fs-kamera-btn').hidden = false;
    fsStatus('Kamera nicht verfügbar: ' + (e instanceof Error ? e.message : String(e)), 'fehler');
  });
}

function scannerModus(kennung: string): void {
  $<HTMLDialogElement>('dlg-fernscanner').showModal();
  fsLeser = new KameraLeser($<HTMLVideoElement>('fs-video'), (text) => {
    if (text === fsLetzter || !sender) return;
    fsLetzter = text;
    sender.senden(text);
    fsStatus('Gesendet – warte auf den PC …');
  });
  verbinden(kennung, {
    verbunden: () => {
      fsStatus('✓ Mit dem PC verbunden – QR-Code vor die Kamera halten.', 'ok');
      fsKameraStarten();
    },
    getrennt: () => {
      fsStatus('Verbindung zum PC beendet.', 'fehler');
      fsLeser?.stoppen();
    },
    fehler: (t) => fsStatus(t, 'fehler'),
    antwort: (ok, text) => {
      fsStatus(`${ok ? '✓' : '⚠'} PC: ${text}`, ok ? 'ok' : 'fehler');
      $('fs-liste').insertAdjacentHTML('afterbegin', `<li>${ok ? '✓' : '⚠'} <span>${esc(text)}</span></li>`);
      if (navigator.vibrate) navigator.vibrate(ok ? 80 : [60, 60, 60]);
      if (!ok) setTimeout(() => (fsLetzter = ''), 2500);
    },
  })
    .then((s) => (sender = s))
    .catch((e: unknown) => fsStatus(e instanceof Error ? e.message : String(e), 'fehler'));
}

$('fs-kamera-btn').addEventListener('click', fsKameraStarten);
$('fs-ende').addEventListener('click', () => {
  fsLeser?.stoppen();
  sender?.beenden();
  sender = null;
  history.replaceState(null, '', location.pathname + location.search);
  $<HTMLDialogElement>('dlg-fernscanner').close();
});
$<HTMLDialogElement>('dlg-fernscanner').addEventListener('cancel', (ev) => ev.preventDefault());

const dlgQr = $<HTMLDialogElement>('dlg-qr-lesen');
dlgQr.addEventListener('close', () => {
  leserStoppen();
  handyBeenden();
});
$('qrl-abbrechen').addEventListener('click', () => dlgQr.close());
$('qrl-uebernehmen').addEventListener('click', () => {
  const liste = [...gefunden.values()];
  const texte = liste.map((b, i) => uebernehmen(b, i === liste.length - 1));
  dlgQr.close();
  melden(texte.join(' '), 7000);
});

// ---------- Start ----------

async function speicherHinweis(): Promise<void> {
  const d = await speicher.dauerhaftAnfordern();
  $('speicher-dauerhaft').textContent =
    d === 'ja'
      ? '💾 Browser-Speicher: dauerhaft – der Browser löscht die Daten nicht von sich aus.'
      : d === 'nein'
        ? '💾 Browser-Speicher: nicht dauerhaft zugesagt. Zusätzlich einen Ordner wählen oder regelmäßig als Datei sichern.'
        : '💾 Daten im Browser-Speicher. Zusätzlich einen Ordner wählen oder regelmäßig als Datei sichern.';
}

function start(): void {
  const liste = speicher.alle();
  const gemerkt = localStorage.getItem(AKTIV_SCHLUESSEL);
  const r = localStorage.getItem(REITER_SCHLUESSEL);
  if (r === 'bestand' || r === 'einstellungen' || r === 'uebersicht') reiter = r;
  let b = liste.find((e) => e.id === gemerkt) ?? liste[0];
  if (!b) {
    b = neuerBestand();
    speicher.speichere(b);
  }
  laden(b.id);

  // Handy als Scanner für einen PC: #scanner=…
  const scannerKennung = scannerKennungAusAdresse(location.hash);
  if (scannerKennung) scannerModus(scannerKennung);

  // Weitergabe per Link: #b=… (komplett) oder #q=… (Teil eines mehrteiligen QR-Codes)
  const hash = location.hash;
  if (/#[bq]=/.test(hash)) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const g = lesen(hash);
      if (g.art === 'bestand') melden(uebernehmen(g.bestand), 7000);
      else {
        qrLesenOeffnen();
        teilAufnehmen(g.teil);
      }
    } catch (e) {
      fehler(e);
    }
  }

  void speicherHinweis();
  void ordner
    .gemerkterOrdner()
    .then(() => ordnerUi())
    .then(() => ordnerAbgleich(true))
    .catch((e: unknown) => ($('ordner-status').textContent = '⚠ ' + (e instanceof Error ? e.message : String(e))));

  // Tageswechsel: Fristen neu berechnen
  setInterval(() => {
    if (heute() !== stand) {
      listeRendern();
      render();
    }
  }, 60_000);
}

start();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => undefined);
}
