/*
 * Geräteenergie-Karte für Home Assistant  –  v1.2.0
 * Zeigt den heutigen Verbrauch jedes Geräts aus den Energie-Einstellungen („Geräteverbrauch“)
 * als waagrechten Balken. Der senkrechte Strich markiert, wie viel das Gerät in den letzten
 * N Tagen im Schnitt bis zur gleichen Uhrzeit verbraucht hat; was heute darüber liegt, ist rot.
 * Die blasse Fläche reicht bis zum Ø eines ganzen Tages. Ein Tipp auf ein Gerät öffnet seinen Verlauf.
 * Alle Einstellungen gehen auch im Bearbeiten-Dialog der Karte.
 *
 * type: custom:geraeteenergie-card
 * title: Geräteenergie      # optional, Überschrift
 * days: 30                  # optional, Standard-Zeitraum in Tagen (1–90, Standard 30)
 * day_options: [7, 10, 30]  # optional, Zeiträume im Umschalter (Auswahl wird je Gerät gemerkt); [] blendet ihn aus
 * compare: time             # optional, time = Ø bis zur gleichen Uhrzeit, day = Ø ganzer Tage
 * scale: shared             # optional, shared = gemeinsame kWh-Achse, device = jeder Balken auf eigener Skala
 * hide_zero: false          # optional, Geräte ohne Verbrauch heute und ohne Ø ausblenden
 * max_devices: 12           # optional, höchstens so viele Geräte zeigen
 * decimals: 2               # optional, feste Nachkommastellen (sonst automatisch)
 *
 * Quelle: https://github.com/bryce2071/peBs-ha-geraeteenergie-card (MIT-Lizenz)
 */
(() => {
  const TAG = "geraeteenergie-card";
  const EDITOR_TAG = `${TAG}-editor`;
  const VERSION = "1.4.3";
  if (customElements.get(TAG)) return;

  const DEFAULT_DAYS = 30;
  const DEFAULT_OPTIONS = [7, 10, 30];
  const MAX_DAYS = 90;
  const STEP_MS = 5 * 60 * 1000; // Home Assistant schreibt alle 5 Minuten Statistiken
  const STORE_KEY = `${TAG}:days`;
  const EPS = 0.001; // 1 Wh – weniger gilt nicht als „über Ø“
  const WIDE = "minmax(120px, 190px) minmax(0, 1fr) 172px";

  const STYLE = `
    :host {
      display: block;
      --ge-base: var(--energy-grid-consumption-color, #488fc2);
      --ge-over: var(--error-color, #db4437);
      --ge-mark: var(--primary-text-color, #212121);
      --ge-band: rgba(var(--rgb-primary-text-color, 33, 33, 33), 0.08);
      --ge-grid: var(--divider-color, rgba(127, 127, 127, 0.25));
    }
    [hidden] { display: none !important; }
    ha-card { height: 100%; box-sizing: border-box; }
    .head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 4px 12px; padding: 16px 16px 6px; }
    .titles { flex: 1 1 170px; min-width: 0; }
    .title {
      font-family: var(--ha-card-header-font-family, inherit);
      font-size: var(--ha-card-header-font-size, 24px);
      color: var(--ha-card-header-color, var(--primary-text-color));
      line-height: 32px; letter-spacing: -0.012em;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .sub { color: var(--secondary-text-color); font-size: 13px; line-height: 18px; }
    .toggle-wrap { flex: none; display: inline-flex; align-items: center; gap: 6px; margin-top: 4px; }
    .toggle-unit { color: var(--secondary-text-color); font-size: 12px; }
    .toggle {
      display: inline-flex; overflow: hidden;
      border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3)); border-radius: 999px;
    }
    .toggle button {
      font: inherit; font-size: 12px; line-height: 16px; min-width: 34px; padding: 4px 9px; margin: 0; border: 0;
      background: none; color: var(--secondary-text-color); cursor: pointer; white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .toggle button + button { border-left: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3)); }
    .toggle button.on { background: var(--primary-color); color: var(--text-primary-color, #fff); }
    .content { padding: 4px 16px 14px; container-type: inline-size; }
    .msg { color: var(--secondary-text-color); font-size: 14px; padding: 6px 0 4px; }
    .msg.error { color: var(--ge-over); }
    .rows { display: flex; flex-direction: column; --grid-n: 4; }
    .row {
      display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "name val" "bar bar";
      column-gap: 12px; row-gap: 6px; align-items: baseline;
      padding: 6px 8px; margin: 0 -8px; border-radius: 8px; cursor: pointer; outline: none;
      --inset: 0px;
    }
    .row:hover, .row:focus-visible { background: rgba(var(--rgb-primary-text-color, 0, 0, 0), 0.05); }
    .row.static { cursor: default; }
    .name {
      grid-area: name; min-width: 0; color: var(--primary-text-color); font-size: 14px;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .val {
      grid-area: val; color: var(--secondary-text-color); font-size: 13px; white-space: nowrap;
      font-variant-numeric: tabular-nums; text-align: right;
    }
    .val .now { color: var(--primary-text-color); font-weight: 500; }
    .row.over .val .now { color: var(--ge-over); }
    .val .delta { color: var(--ge-over); font-size: 12px; margin-left: 4px; }
    .val .delta:empty { display: none; }
    .track {
      grid-area: bar; position: relative; height: 14px; align-self: center;
      background-image: linear-gradient(to right, var(--ge-grid) 1px, transparent 1px);
      background-size: calc(100% / var(--grid-n)) 100%;
      box-shadow: inset -1px 0 0 var(--ge-grid);
    }
    .rows.nogrid .track { background-image: none; box-shadow: none; }
    .track > div { position: absolute; top: var(--inset); bottom: var(--inset); left: 0; width: 0; }
    .track > .band { background: var(--ge-band); border-radius: 0 3px 3px 0; transition: width 0.6s ease; }
    .track > .seg { transition: left 0.6s ease, width 0.6s ease; }
    .track > .base { background: var(--ge-base); border-radius: 0 3px 3px 0; }
    .track > .base.has { min-width: 2px; }
    .row.over .track > .base { border-radius: 0; }
    .track > .over { background: var(--ge-over); border-radius: 0 3px 3px 0; }
    .track > .mark {
      width: 2px; margin-left: -1px; top: calc(var(--inset) - 4px); bottom: calc(var(--inset) - 4px);
      background: var(--ge-mark); border-radius: 1px; transition: left 0.6s ease;
    }
    .axis { position: relative; height: 16px; margin-top: 4px; }
    .ticks span {
      position: absolute; top: 0; transform: translateX(-50%); color: var(--secondary-text-color);
      font-size: 11px; line-height: 16px; white-space: nowrap; font-variant-numeric: tabular-nums;
    }
    .ticks span.first { transform: none; }
    .ticks span.last { transform: translateX(-100%); }
    .legend {
      display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin-top: 10px;
      color: var(--secondary-text-color); font-size: 12px; line-height: 16px;
    }
    .lg { display: inline-flex; align-items: center; gap: 6px; }
    .sw { display: inline-block; width: 12px; height: 10px; border-radius: 2px; }
    .sw.base { background: var(--ge-base); }
    .sw.over { background: var(--ge-over); }
    .sw.band { background: var(--ge-band); box-shadow: inset 0 0 0 1px var(--ge-grid); }
    .sw.mark { width: 2px; height: 14px; border-radius: 1px; background: var(--ge-mark); margin: 0 5px; }
    .stamp { margin-left: auto; }
    .stamp.error { color: var(--ge-over); }
    @container (min-width: 560px) {
      .row { grid-template-columns: ${WIDE}; grid-template-areas: "name bar val"; row-gap: 0; padding: 0 8px; align-items: center; --inset: 10px; }
      .name { text-align: right; }
      .val { text-align: left; }
      .track { height: 38px; }
      .axis-row { display: grid; grid-template-columns: ${WIDE}; grid-template-areas: ". bar ."; column-gap: 12px; }
      .axis-row .axis { grid-area: bar; }
    }
  `;

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const toMs = (v) => (typeof v === "number" ? v : Date.parse(v));
  const startOfDay = (d) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  };
  const addDays = (d, n) => {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  };
  const sumChange = (rows) => rows.reduce((a, r) => a + (Number.isFinite(r.change) ? r.change : 0), 0);
  const lastEnd = (sets, from) => {
    let t = from;
    sets.forEach((set) =>
      Object.values(set).forEach((rows) =>
        rows.forEach((r) => {
          t = Math.max(t, toMs(r.end));
        }),
      ),
    );
    return t;
  };

  // Achse mit runden Schritten (1, 2, 2,5, 5 × 10ⁿ) und etwas Luft nach oben
  const niceScale = (peak) => {
    if (!(peak > 0)) return { max: 1, step: 0.25 };
    const rough = peak / 4;
    const mag = 10 ** Math.floor(Math.log10(rough));
    const n = rough / mag;
    const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
    return { max: Math.ceil((peak * 1.04) / step - 1e-9) * step, step };
  };
  const decimalsOf = (x) => {
    for (let d = 0; d < 4; d += 1) if (Math.abs(Math.round(x * 10 ** d) - x * 10 ** d) < 1e-6) return d;
    return 4;
  };
  const validDays = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_DAYS;
  const cleanOptions = (list) =>
    [...new Set(list.map((x) => Number(String(x).trim())).filter(validDays))].sort((a, b) => a - b);

  // ------------------------------------------------------------------ Position halten (gleich in allen peBs-Karten)
  // Was man antippt, bleibt beim Neuzeichnen der Karte genau an seiner Stelle auf dem Bildschirm – auch wenn sie kurz
  // nachlädt (solange hält die Karte ihre Höhe). Verschwindet es (z. B. ein erledigter Eintrag), rückt das Nächste an
  // seine Stelle. Zeichnet die Karte ohne Tippen neu (neue Daten), bleibt stehen, was oben im Bild ist. Rollt man selbst
  // (Wischen, Mausrad, Tasten), tippt man außerhalb der Karte oder ändert sich die Größe des Bildes (Tastatur auf dem
  // Handy), hält der Baustein nichts mehr fest; Elemente in einem Fenster über der Seite hält er nie. Von selbst rollt
  // eine Karte nie mehr ganz nach oben: PebsPosition.zeigen(el) bringt Aufgeklapptes nur so weit ins Bild, dass sein
  // Anfang zu sehen ist ({ ganz: true }: das ganze Element, wenn es passt); nur Sprünge aus einer anderen Karte dürfen
  // mit { oben: true } an den oberen Rand. Erkannt werden Elemente am Merkmal (data-…, id, name, for, href; sonst Tag und
  // Klassen) und ihrer Nummer darunter – so übersteht der Halt das Neuzeichnen (innerHTML).
  // „Weitere zeigen“ (Attribut data-pebs-weiter am Knopf, bei Umschaltern nur im zugeklappten Zustand): gehalten wird,
  // was über dem Knopf steht, nicht der Knopf oder das Nächste – neue Zeilen wachsen nach unten, die Ansicht bleibt stehen.
  // Einbinden: PebsPosition.anbinden(this.shadowRoot) direkt nach attachShadow; mehrfaches Anbinden schadet nicht.
  class PebsPosition {
    static anbinden(wurzel) {
      if (!wurzel || typeof MutationObserver === "undefined" || typeof wurzel.addEventListener !== "function") return null;
      let p = PebsPosition.gebunden.get(wurzel);
      if (!p) {
        try {
          p = new PebsPosition(wurzel);
        } catch (_e) {
          return null; // Tests ohne echtes DOM: ohne Halt
        }
        PebsPosition.gebunden.set(wurzel, p);
      }
      return p;
    }

    // Element ins Bild bringen, ohne zu springen: nur wenn sein Anfang nicht zu sehen ist, und nur so weit wie nötig.
    static zeigen(el, { oben = false, ganz = false, glatt = true } = {}) {
      if (!el?.isConnected || typeof el.getBoundingClientRect !== "function") return;
      for (const w of [el.shadowRoot, el.getRootNode?.()]) {
        const p = w && PebsPosition.gebunden.get(w);
        if (!p) continue;
        p.loslassen(); // die Karte will selbst dorthin – nichts mehr festhalten …
        p.frei = Date.now() + 1200; // … auch nicht beim gleich folgenden Neuzeichnen
      }
      const r = el.getBoundingClientRect();
      if (!r.height && !r.width) return;
      const kopf = PebsPosition.kopf(el);
      const hoehe = window.innerHeight || document.documentElement.clientHeight || 0;
      let dy = 0;
      if (oben || r.top < kopf) dy = r.top - kopf - 8;
      else {
        // so viel vom Anfang soll zu sehen sein: ein Drittel des Bildes – mit ganz das ganze Element, wenn es passt
        const passt = ganz && r.height <= hoehe - kopf - 16;
        const anfang = passt ? r.height : Math.min(r.height, Math.max(80, (hoehe - kopf) * 0.33));
        if (r.top + anfang > hoehe) dy = Math.min(r.top + anfang - hoehe + 8, r.top - kopf - 8);
      }
      if (Math.abs(dy) >= 1) PebsPosition.rollen(el, dy, glatt);
    }

    // Unterkante der Kopfleiste von Home Assistant (Titel und Tabs) – darunter beginnt das Sichtbare
    static kopf(start) {
      let n = start;
      for (let i = 0; i < 40 && n; i += 1) {
        const host = n.getRootNode?.()?.host;
        if (!host) break;
        if (host.localName === "hui-root") {
          const r = host.shadowRoot?.querySelector(".header")?.getBoundingClientRect();
          if (r) return r.height > 0 ? Math.max(0, r.bottom) : 0;
          break;
        }
        n = host;
      }
      try {
        const h = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height"));
        return Number.isFinite(h) && h > 0 ? h : 56;
      } catch (_e) {
        return 56;
      }
    }

    // Der Bereich, in dem die Karte rollt (in Home Assistant meist die ganze Seite)
    static rollbar(start) {
      for (let n = start; n;) {
        n = n.assignedSlot || n.parentElement || n.parentNode?.host || null;
        if (!n || n === document.body || n === document.documentElement) break;
        let oy = "";
        try {
          oy = getComputedStyle(n).overflowY;
        } catch (_e) {
          oy = "";
        }
        if (["auto", "scroll", "overlay"].includes(oy) && n.scrollHeight > n.clientHeight + 1) return n;
      }
      return document.scrollingElement || document.documentElement;
    }

    // Rollen; gibt den Bereich zurück und wie weit er sich (sofort) bewegt hat
    static rollen(start, dy, glatt = false) {
      const s = PebsPosition.rollbar(start);
      const vorher = s.scrollTop;
      let ruhig = false;
      try {
        ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
      } catch (_e) {
        ruhig = false;
      }
      try {
        s.scrollBy({ top: dy, behavior: glatt && !ruhig ? "smooth" : "instant" });
      } catch (_e) {
        s.scrollTop += dy;
      }
      return { s, bewegt: s.scrollTop - vorher };
    }

    // Merkmal eines Elements, das das Neuzeichnen übersteht (leer: keins)
    static merkmal(el) {
      if (!el || el.nodeType !== 1 || !el.attributes) return "";
      const teile = [];
      for (const a of el.attributes) {
        const stark = (a.name.startsWith("data-") && !a.name.startsWith("data-pebs")) ||
          ["id", "name", "for", "href"].includes(a.name);
        if (stark && a.value.length <= 300) teile.push(`[${a.name}="${window.CSS.escape(a.value)}"]`);
      }
      if (teile.length) return el.localName + teile.join("");
      const klassen = [...(el.classList || [])].filter((k) => !/^(auf|zu|offen|aktiv|an|aus|busy|laeuft|neu|gewaehlt|markiert)$/.test(k));
      return klassen.length ? el.localName + klassen.map((k) => `.${window.CSS.escape(k)}`).join("") : "";
    }

    static global() {
      if (PebsPosition.angemeldet) return;
      PebsPosition.angemeldet = true;
      const nutzer = () => {
        const t = Date.now();
        for (const p of PebsPosition.alle) {
          if (!p.wurzel.host?.isConnected) PebsPosition.alle.delete(p); // kommt beim nächsten Tippen wieder dazu
          p.bewegt = t;
          p.loslassen();
        }
      };
      let startY = null;
      window.addEventListener("wheel", nutzer, { passive: true, capture: true });
      window.addEventListener("touchstart", (ev) => { startY = ev.touches?.[0]?.clientY ?? null; }, { passive: true, capture: true });
      window.addEventListener("touchmove", (ev) => {
        const y = ev.touches?.[0]?.clientY;
        if (startY === null || y === undefined || Math.abs(y - startY) > 10) nutzer(); // kleines Zittern beim Tippen zählt nicht
      }, { passive: true, capture: true });
      window.addEventListener("keydown", (ev) => {
        const t = ev.composedPath?.()[0];
        if (t && (t.isContentEditable || ["input", "textarea", "select"].includes(t.localName))) return;
        if (["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(ev.key)) nutzer();
      }, true);
      // Ein Tipp außerhalb einer Karte (auch auf die Bildlaufleiste) beendet ihren Halt
      window.addEventListener("pointerdown", (ev) => {
        const pfad = ev.composedPath?.() || [];
        for (const p of PebsPosition.alle) if (!pfad.includes(p.wurzel)) p.loslassen();
      }, { passive: true, capture: true });
      // Tastatur auf dem Handy, Drehen, anderes Fenster: das Bild ändert sich – der Browser rollt dann selbst
      window.addEventListener("resize", nutzer, { passive: true });
      window.visualViewport?.addEventListener("resize", nutzer, { passive: true });
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.halt = null; // nach dem Tippen: { kette, seit, ende, max, hoehe }
      this.oben = null; // ohne Tippen: was oben im Bild ist
      this.bewegt = 0;
      this.gerollt = 0;
      this.min = null;
      this.box = null;
      this.uhr = null;
      this.bild = 0;
      this.frei = 0; // bis dahin hält der Baustein nichts fest (die Karte rollt selbst, zeigen)
      const merken = (ev) => this.tippen(ev);
      wurzel.addEventListener("pointerdown", merken, true);
      wurzel.addEventListener("click", merken, true);
      wurzel.addEventListener("change", merken, true);
      wurzel.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") merken(ev); }, true);
      PebsPosition.global();
      this.zeichnenAbfangen();
      this.beob = new MutationObserver(() => this.neu());
      this.beob.observe(wurzel, { childList: true, subtree: true });
    }

    // Zeichnet die Karte alles neu (wurzel.innerHTML = …), ist die neue ha-card einen Moment lang leer. Der Browser
    // rollte dann ganz nach oben. Deshalb vorher die Höhe festhalten; neu() gibt sie wieder frei.
    zeichnenAbfangen() {
      const art = typeof ShadowRoot === "undefined" ? null : Object.getOwnPropertyDescriptor(ShadowRoot.prototype, "innerHTML")
        || Object.getOwnPropertyDescriptor(window.Element?.prototype || {}, "innerHTML");
      if (!art?.set || !(this.wurzel instanceof ShadowRoot)) return;
      const p = this;
      Object.defineProperty(this.wurzel, "innerHTML", {
        configurable: true,
        get() { return art.get.call(this); },
        set(html) {
          const host = this.host;
          if (!p.min && host?.isConnected && host.style) {
            const h = host.getBoundingClientRect().height;
            if (h && PebsPosition.rollbar(host).scrollTop >= 1) {
              p.min = { alt: host.style.minHeight };
              host.style.minHeight = `${Math.round(h)}px`;
            }
          }
          art.set.call(this, html);
        },
      });
    }

    // Die neue ha-card, solange sie ihren Inhalt noch nicht zeigt (Lit zeichnet erst im nächsten Schritt)
    unfertig() {
      const k = this.wurzel.querySelector("ha-card");
      return k?.shadowRoot && !k.shadowRoot.querySelector("slot") ? k : null;
    }

    tippen(ev) {
      const jetzt = Date.now();
      if (ev.type !== "pointerdown" && this.halt && jetzt - this.halt.seit < 800) return; // schon gemerkt
      const host = this.wurzel.host;
      if (!host?.isConnected) return;
      const pfad = ev.composedPath?.() || [];
      const ziel = pfad.find((n) => n?.nodeType === 1 && n.getRootNode?.() === this.wurzel);
      const kette = [];
      for (let el = ziel; el && kette.length < 8; el = el.parentElement) {
        const k = this.eintrag(el);
        if (k) kette.push(k);
      }
      // Eindeutige Merkmale (data-…, id) zuerst: Klassen allein treffen nach dem Aufklappen leicht die nächste Zeile
      kette.sort((a, b) => b.sel.includes("[") - a.sel.includes("["));
      const oben = this.obenFinden();
      if (oben) kette.push(oben); // zur Not: was oben im Bild ist
      const weiter = pfad.find((n) => n?.nodeType === 1 && n.hasAttribute?.("data-pebs-weiter"));
      const fest = weiter ? this.darueber(weiter) : null;
      if (fest) kette.splice(0, kette.length, fest);
      if (!kette.length) return;
      PebsPosition.alle.add(this);
      this.anschliessen();
      this.mindestEnde();
      this.halt = { kette, seit: jetzt, ende: jetzt + PebsPosition.FENSTER, max: jetzt + PebsPosition.MAX,
        hoehe: host.getBoundingClientRect().height || 0 };
      this.wecker();
    }

    // Was über einem Knopf „Weitere zeigen“ steht (am Knopf hochsteigen, bis davor etwas mit Merkmal kommt)
    darueber(knopf) {
      for (let n = knopf; n && n.getRootNode?.() === this.wurzel; n = n.parentElement) {
        const oben = n.getBoundingClientRect().top;
        for (let v = n.previousElementSibling; v; v = v.previousElementSibling) {
          const k = v.getBoundingClientRect().bottom <= oben + 1 ? this.eintrag(v) : null;
          if (k) return { ...k, danach: null, davor: null };
        }
      }
      return null;
    }

    eintrag(el) {
      const sel = PebsPosition.merkmal(el);
      if (!sel) return null;
      const r = el.getBoundingClientRect();
      if (!r.height && !r.width) return null;
      return { sel, nr: this.nummer(el, sel), top: r.top, danach: this.nachbar(el, "nextElementSibling"),
        davor: this.nachbar(el, "previousElementSibling") };
    }

    nachbar(el, richtung) {
      let n = el[richtung];
      for (let i = 0; n && i < 6; i += 1, n = n[richtung]) {
        const sel = PebsPosition.merkmal(n);
        const r = n.getBoundingClientRect();
        if (sel && (r.height || r.width)) return { sel, nr: this.nummer(n, sel), top: r.top };
      }
      return null;
    }

    nummer(el, sel) {
      try {
        return Math.max(0, [...this.wurzel.querySelectorAll(sel)].indexOf(el));
      } catch (_e) {
        return 0;
      }
    }

    finden(sel, nr) {
      try {
        return this.wurzel.querySelectorAll(sel)[nr] || null;
      } catch (_e) {
        return null;
      }
    }

    // Nach dem Neuzeichnen (MutationObserver – noch vor dem nächsten Bild)
    neu(versuch = 0) {
      const jetzt = Date.now();
      if (this.halt && jetzt > this.halt.ende) this.loslassen(false);
      const host = this.wurzel.host;
      if (!host?.isConnected) {
        this.mindestEnde();
        return;
      }
      const karte = versuch < 5 ? this.unfertig() : null;
      if (karte) { // erst messen, wenn die ha-card fertig ist – noch vor dem nächsten Bild, notfalls im nächsten
        const weiter = () => this.neu(versuch + 1);
        if (versuch < 4) Promise.resolve(karte.updateComplete).then(weiter, weiter);
        else requestAnimationFrame(weiter);
        return;
      }
      PebsPosition.alle.add(this);
      this.anschliessen(); // ab jetzt merkt sich der Baustein beim Rollen, was oben im Bild ist
      if (jetzt < this.frei) {
        // die Karte rollt gerade selbst (zeigen) – nichts festhalten
      } else if (this.halt) {
        this.halt.ende = Math.min(this.halt.max, Math.max(this.halt.ende, jetzt + PebsPosition.NACHLAUF));
        this.mindestHalten(); // erst die Höhe halten, dann messen – sonst rollt der Browser schon nach oben
        if (this.halten(this.halt.kette, true)) this.mindestEnde();
        this.wecker();
      } else if (this.oben && jetzt - this.bewegt > 400 && jetzt - this.gerollt > 200) {
        this.halten([this.oben], false); // nicht, während die Seite noch rollt (Schwung nach dem Wischen)
      }
      if (!this.halt) this.mindestEnde();
      this.oben = this.obenFinden();
    }

    halten(kette, tipp) {
      for (const k of kette) {
        let el = this.finden(k.sel, k.nr);
        let soll = k.top;
        if (!el && k.danach) el = this.finden(k.danach.sel, k.danach.nr); // das Nächste rückt an die Stelle
        if (!el && k.davor) {
          el = this.finden(k.davor.sel, k.davor.nr);
          soll = k.davor.top;
        }
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (!r.height && !r.width) continue;
        const dy = r.top - soll;
        if (Math.abs(dy) < 1) return true;
        const { s, bewegt } = PebsPosition.rollen(this.wurzel.host, dy, false);
        if (Math.abs(bewegt) >= 1 && Math.abs(el.getBoundingClientRect().top - r.top) < 0.5) {
          // bleibt beim Rollen stehen (z. B. in einem Fenster über der Seite): zurück, das Nächste versuchen
          try {
            s.scrollBy({ top: -bewegt, behavior: "instant" });
          } catch (_e) {
            s.scrollTop -= bewegt;
          }
          continue;
        }
        return true;
      }
      return !tipp;
    }

    // Was oben im Bild ist (nur wenn die Karte oben aus dem Bild ragt)
    obenFinden() {
      const host = this.wurzel.host;
      if (!host?.isConnected || typeof this.wurzel.elementFromPoint !== "function") return null;
      const kopf = PebsPosition.kopf(host);
      const h = host.getBoundingClientRect();
      if (h.top >= kopf || h.bottom <= kopf + 20) return null;
      const x = Math.min(Math.max(h.left + h.width / 2, 1), (window.innerWidth || 1) - 1);
      let el = this.wurzel.elementFromPoint(x, kopf + 12);
      for (; el && el.getRootNode?.() === this.wurzel; el = el.parentElement) {
        const k = this.eintrag(el);
        if (k) return k;
      }
      return null;
    }

    anschliessen() {
      const s = PebsPosition.rollbar(this.wurzel.host);
      if (s === this.box) return;
      const auf = s === document.scrollingElement || s === document.documentElement ? window : s;
      if (this.box) (this.box === document.scrollingElement || this.box === document.documentElement ? window : this.box)
        .removeEventListener("scroll", this.beimRollen);
      this.beimRollen = this.beimRollen || (() => {
        this.gerollt = Date.now();
        if (this.bild) return;
        this.bild = requestAnimationFrame(() => {
          this.bild = 0;
          if (!this.halt) this.oben = this.obenFinden();
        });
      });
      auf.addEventListener("scroll", this.beimRollen, { passive: true });
      this.box = s;
    }

    mindestHalten() {
      const host = this.wurzel.host;
      if (this.min || !host?.style || !this.halt?.hoehe) return;
      this.min = { alt: host.style.minHeight };
      host.style.minHeight = `${Math.round(this.halt.hoehe)}px`;
    }

    mindestEnde() {
      const host = this.wurzel.host;
      if (!this.min) return;
      if (host?.style) host.style.minHeight = this.min.alt;
      this.min = null;
    }

    wecker() {
      clearTimeout(this.uhr);
      const h = this.halt;
      if (!h) return;
      this.uhr = setTimeout(() => {
        if (this.halt === h && Date.now() >= h.ende) this.loslassen();
        else if (this.halt === h) this.wecker();
      }, Math.max(50, h.ende - Date.now() + 20));
    }

    loslassen(freigeben = true) {
      this.halt = null;
      clearTimeout(this.uhr);
      if (freigeben) this.mindestEnde();
    }
  }
  PebsPosition.gebunden = new WeakMap();
  PebsPosition.alle = new Set();
  PebsPosition.angemeldet = false;
  PebsPosition.FENSTER = 2500; // so lange nach dem Tippen hält der Baustein fest …
  PebsPosition.NACHLAUF = 1500; // … und nach jedem Neuzeichnen noch so lange (die Antwort des Diensts kommt später) …
  PebsPosition.MAX = 10000; // … höchstens aber so lange

  // ------------------------------------------------------------------ Markieren und kopieren (gleich in allen peBs-Karten)
  // Home Assistant sperrt im Dashboard das Markieren (hui-root: user-select:none). Der Baustein macht Texte und Zahlen der
  // Karte wieder markierbar (am Handy lange drücken, am Rechner ziehen oder doppelklicken); Knöpfe, Reiter und Schalter
  // bleiben ausgenommen. Solange etwas markiert oder ein Zettel offen ist, hält halten() das Neuzeichnen an und holt es
  // danach nach. Der Klick am Ende einer Markierung löst nichts aus. In Diagrammen öffnet ein Tipp auf einen Teil mit
  // data-tip (HTML) oder SVG-<title> einen Zettel mit den Werten: Er bleibt stehen, bis woanders getippt wird, lässt sich
  // markieren und kopiert mit „Kopieren“ alles. zeigen(html|{text}, ereignis, element[, behaelter]) öffnet ihn auch für eigene Tooltips.
  // Optionen: nurIn = nur diese Teile markierbar, tips = eigene Tooltips der Karte (bei offenem Zettel ausgeblendet),
  // aktionen = weitere Teile, die selbst etwas tun (dort kein Zettel), titel = auch der Hinweistext (title) von HTML-Teilen.
  class PebsMarkieren {
    constructor(wurzel, optionen = {}) {
      this.wurzel = wurzel;
      this.opt = optionen;
      this.wartet = new Map(); // aufgeschobenes Neuzeichnen, je Aufruf nur das letzte
      this.zettelEl = null;
      this.tippsBlatt = null;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsMarkieren.stil(optionen));
        const neu = [blatt];
        if (optionen.tips) {
          this.tippsBlatt = new CSSStyleSheet();
          this.tippsBlatt.replaceSync(`${optionen.tips} { visibility:hidden !important; }`);
          this.tippsBlatt.disabled = true;
          neu.push(this.tippsBlatt);
        }
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), ...neu];
      } catch (e) {
        /* ältere Browser: ohne eigenen Stil */
      }
      if (!wurzel || typeof wurzel.addEventListener !== "function") return; // ohne echtes DOM (Tests)
      wurzel.addEventListener("pointerdown", (e) => this._runter(e), true);
      wurzel.addEventListener("click", (e) => this._klickVorher(e), true);
      wurzel.addEventListener("click", (e) => this._klickNachher(e));
      PebsMarkieren.global();
    }

    static stil(o) {
      return `${o.nurIn || ":host"} { -webkit-user-select:text; user-select:text; -webkit-touch-callout:default; }
      ${PebsMarkieren.NICHT_MARKIERBAR} { -webkit-user-select:none; user-select:none; }
      input, textarea, [contenteditable]:not([contenteditable="false"]) { -webkit-user-select:text; user-select:text; }
      .pebs-mk-zettel { position:absolute; z-index:30; box-sizing:border-box; min-width:130px; max-width:min(300px, calc(100% - 8px));
        padding:8px 10px 6px; border-radius:10px; border:1px solid var(--divider-color, #ddd); text-align:left; white-space:normal;
        background:var(--card-background-color, var(--ha-card-background, #fff)); color:var(--primary-text-color, #212121);
        box-shadow:0 4px 14px rgba(0,0,0,.22); font-size:.82rem; line-height:1.4; font-weight:normal; letter-spacing:normal;
        -webkit-user-select:text; user-select:text; pointer-events:auto; cursor:auto; }
      .pebs-mk-inhalt { overflow-wrap:anywhere; }
      .pebs-mk-inhalt.pebs-mk-text { white-space:pre-line; }
      .pebs-mk-leiste { display:flex; justify-content:flex-end; gap:6px; margin-top:6px; }
      .pebs-mk-zettel button { all:unset; display:inline-flex; align-items:center; box-sizing:border-box; padding:3px 10px; min-height:26px;
        border-radius:13px; border:1px solid var(--divider-color, #ddd); font:inherit; font-size:.78rem; line-height:1.2;
        color:var(--primary-color, #03a9f4); background:transparent; cursor:pointer; -webkit-user-select:none; user-select:none; }
      .pebs-mk-zettel button:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
      .pebs-mk-zettel button.pebs-mk-zu { color:var(--secondary-text-color, #727272); }`;
    }

    // Markierter Text in dieser Karte?
    markiert() {
      let s = null;
      try {
        s = this.wurzel.getSelection ? this.wurzel.getSelection() : document.getSelection();
      } catch (e) {
        s = null;
      }
      if (!s || s.isCollapsed || !s.rangeCount || !String(s).trim()) return false;
      const drin = (n) => !!n && (n === this.wurzel.host || this.wurzel.contains(n));
      if (drin(s.anchorNode) || drin(s.focusNode)) return true;
      try {
        const r = s.getComposedRanges ? s.getComposedRanges({ shadowRoots: [this.wurzel] })[0] : null;
        return !!r && (drin(r.startContainer) || drin(r.endContainer));
      } catch (e) {
        return false;
      }
    }

    belegt() {
      if (this.zettelEl && !this.zettelEl.isConnected) this.zettelZu(false);
      return !!this.zettelEl || this.markiert();
    }

    // Am Anfang des Neuzeichnens: if (this._mk.halten(() => this._render())) return; – später kommt jeder Aufruf einmal dran
    halten(weiter) {
      if (!this.belegt()) return false;
      const k = String(weiter);
      this.wartet.delete(k);
      this.wartet.set(k, weiter);
      PebsMarkieren.wartende.add(this);
      return true;
    }

    nachholen() {
      if (PebsMarkieren.unten || this.belegt()) return;
      PebsMarkieren.wartende.delete(this);
      const alle = [...this.wartet.values()];
      this.wartet.clear();
      alle.forEach((f) => {
        try {
          f();
        } catch (e) {
          console.error(e);
        }
      });
    }

    // Knopf antippen beendet die Markierung, damit er wirkt; in Text tippen erledigt der Browser selbst
    _runter(e) {
      if (e.button || !this.markiert()) return;
      let weg = !!this.opt.nurIn;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.matches(PebsMarkieren.STEUERUNG)) {
          weg = true;
          break;
        }
        const st = getComputedStyle(el);
        const us = st.userSelect || st.webkitUserSelect;
        if (us && us !== "auto") {
          weg = us === "none";
          break;
        }
      }
      if (weg) {
        try {
          document.getSelection().removeAllRanges();
        } catch (e2) {
          /* nichts */
        }
      }
    }

    // Ende einer Markierung (ziehen, doppelt oder dreifach klicken): nicht auf- und zuklappen oder auswählen
    _klickVorher(e) {
      if (e.button || !this.markiert()) return;
      let zusammenfassung = false;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.matches(PebsMarkieren.STEUERUNG)) return;
        if (el.localName === "summary") zusammenfassung = true;
      }
      e.stopImmediatePropagation();
      e.stopPropagation();
      if (zusammenfassung) e.preventDefault();
    }

    _klickNachher(e) {
      if (e.button || this.markiert()) return;
      let quelle = null;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.classList.contains("pebs-mk-zettel") || el.matches(PebsMarkieren.AKTION)) return;
        if (this.opt.aktionen && el.matches(this.opt.aktionen)) return;
        if (!quelle) quelle = PebsMarkieren.quelle(el, this.opt.titel);
      }
      if (!quelle) return;
      // erst nach den Klick-Handlern der Karte: zeichnet sie dabei neu, war es eine Aktion – dann kein Zettel
      const pfad = e.composedPath();
      const ort = { clientX: e.clientX, clientY: e.clientY, composedPath: () => pfad };
      setTimeout(() => {
        if (quelle.el.isConnected && !this.markiert()) {
          this.zeigen(quelle.html != null ? quelle.html : { text: quelle.text }, ort, quelle.el);
        }
      }, 0);
    }

    static quelle(el, mitTitel) {
      const tip = el.getAttribute("data-tip");
      if (tip && tip.trim()) return { el, html: tip };
      if (typeof SVGElement !== "undefined" && el instanceof SVGElement) {
        const t = [...el.children].find((k) => k.localName === "title");
        const text = t ? t.textContent.trim() : "";
        if (text) return { el, text };
      }
      const titel = mitTitel ? (el.getAttribute("title") || "").trim() : "";
      return titel ? { el, text: titel } : null;
    }

    // Zettel mit den Werten (html: Text mit HTML der Karte, sonst { text }); behaelter: wohin (auch die Wurzel selbst)
    zeigen(inhaltWert, ereignis, el, behaelter) {
      this.zettelZu(false);
      const pfad = ereignis && ereignis.composedPath ? ereignis.composedPath() : [];
      // Kind ohne eigenes Schatten-DOM (dort würde der Zettel nicht gezeigt), sonst die Wurzel selbst
      const ohne = (x) => x && x.nodeType === 1 && !x.shadowRoot && !/^(style|link|script|template)$/.test(x.localName);
      behaelter = behaelter
        || pfad.find((x) => x && x.localName === "ha-card" && this.wurzel.contains(x))
        || (el && el.closest && el.closest("ha-card"))
        || this.wurzel.querySelector("ha-card")
        || [...this.wurzel.children].find(ohne)
        || this.wurzel;
      const mass = behaelter.host || behaelter; // an der Wurzel selbst: an der Karte messen
      const z = document.createElement("div");
      z.className = "pebs-mk-zettel";
      z.setAttribute("role", "dialog");
      z.setAttribute("aria-label", "Werte");
      z.innerHTML = '<div class="pebs-mk-inhalt"></div><div class="pebs-mk-leiste">'
        + '<button type="button" class="pebs-mk-kopieren">Kopieren</button>'
        + '<button type="button" class="pebs-mk-zu" title="Schließen" aria-label="Schließen">✕</button></div>';
      const inhalt = z.firstElementChild;
      if (typeof inhaltWert === "string") inhalt.innerHTML = inhaltWert;
      else {
        inhalt.textContent = (inhaltWert && inhaltWert.text) || "";
        inhalt.classList.add("pebs-mk-text");
      }
      z.querySelector(".pebs-mk-kopieren").addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const k = ev.currentTarget;
        const ok = await PebsMarkieren.kopieren(inhalt.innerText.trim());
        k.textContent = ok ? "✓ Kopiert" : "✗ Nicht kopiert";
        clearTimeout(k._uhr);
        k._uhr = setTimeout(() => { k.textContent = "Kopieren"; }, 1800);
      });
      z.querySelector(".pebs-mk-zu").addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.zettelZu();
      });
      if (getComputedStyle(mass).position === "static") mass.style.position = "relative";
      behaelter.appendChild(z);
      this.zettelEl = z;
      PebsMarkieren.offen.add(this);
      if (this.tippsBlatt) this.tippsBlatt.disabled = false;
      this._legen(z, mass, ereignis, el);
    }

    _legen(z, b, e, el) {
      const er = el && el.getBoundingClientRect ? el.getBoundingClientRect() : b.getBoundingClientRect();
      const x = e && e.clientX ? e.clientX : er.left + er.width / 2;
      const y = e && e.clientY ? e.clientY : er.top + er.height / 2;
      const br = b.getBoundingClientRect();
      const ox = br.left + b.clientLeft;
      const oy = br.top + b.clientTop;
      const zb = z.offsetWidth;
      const zh = z.offsetHeight;
      const bb = b.clientWidth;
      const bh = b.clientHeight;
      const links = Math.max(4, Math.min(x - ox - zb / 2, bb - zb - 4));
      let oben = y - oy + 16;
      if (oben + zh > bh - 4 && y - oy - zh - 16 >= 4) oben = y - oy - zh - 16;
      const st = getComputedStyle(b);
      const schneidet = st.overflowX !== "visible" || st.overflowY !== "visible";
      if (schneidet && (oben + zh > bh - 2 || oben < 2 || zb > bb - 8)) {
        // Karte zu klein und schneidet ab: über allem am Bildschirm festmachen
        z.style.position = "fixed";
        const fl = Math.max(4, Math.min(x - zb / 2, window.innerWidth - zb - 4));
        const fo = y + 16 + zh > window.innerHeight - 4 ? Math.max(4, y - zh - 16) : y + 16;
        z.style.left = `${fl}px`;
        z.style.top = `${fo}px`;
        const ist = z.getBoundingClientRect(); // ein Vorfahr mit transform verschiebt „fixed“ – ausgleichen
        z.style.left = `${2 * fl - ist.left}px`;
        z.style.top = `${2 * fo - ist.top}px`;
        return;
      }
      z.style.left = `${links}px`;
      z.style.top = `${oben}px`;
    }

    zettelZu(nachholen = true) {
      if (this.zettelEl) this.zettelEl.remove();
      this.zettelEl = null;
      PebsMarkieren.offen.delete(this);
      if (this.tippsBlatt) this.tippsBlatt.disabled = true;
      if (nachholen) PebsMarkieren.spaeter();
    }

    static async kopieren(text) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (e) {
        /* weiter mit dem alten Weg */
      }
      const feld = document.createElement("textarea");
      feld.value = text;
      feld.setAttribute("readonly", "");
      feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      document.body.appendChild(feld);
      feld.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      feld.remove();
      return ok;
    }

    static spaeter(ms = 150) {
      clearTimeout(PebsMarkieren.uhr);
      PebsMarkieren.uhr = setTimeout(() => [...PebsMarkieren.wartende].forEach((m) => m.nachholen()), ms);
    }

    static global() {
      if (PebsMarkieren.bereit || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
      PebsMarkieren.bereit = true;
      document.addEventListener("selectionchange", () => PebsMarkieren.spaeter());
      window.addEventListener("pointerdown", (e) => {
        PebsMarkieren.unten = true;
        const pfad = e.composedPath();
        [...PebsMarkieren.offen].forEach((m) => {
          if (!pfad.includes(m.zettelEl)) m.zettelZu();
        });
        // Tipp außerhalb einer wartenden Karte beendet deren Markierung – wo nichts markierbar ist, hebt der Browser
        // sie sonst nicht auf und die Karte bliebe angehalten
        if (!e.button) {
          [...PebsMarkieren.wartende].forEach((m) => {
            if (!pfad.includes(m.wurzel.host) && m.markiert()) {
              try {
                document.getSelection().removeAllRanges();
              } catch (e2) {
                /* nichts */
              }
            }
          });
        }
      }, true);
      const hoch = () => {
        PebsMarkieren.unten = false;
        PebsMarkieren.spaeter(300);
      };
      window.addEventListener("pointerup", hoch, true);
      window.addEventListener("pointercancel", hoch, true);
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") [...PebsMarkieren.offen].forEach((m) => m.zettelZu());
      }, true);
    }
  }
  PebsMarkieren.wartende = new Set();
  PebsMarkieren.offen = new Set();
  PebsMarkieren.unten = false;
  PebsMarkieren.LEER = { halten: () => false, zeigen() {}, zettelZu() {}, markiert: () => false };
  PebsMarkieren.STEUERUNG = "button, a[href], input, select, textarea, label, option, [role=tab], [role=link], [role=menuitem], "
    + "[role=option], [role=checkbox], [role=switch], [role=slider], [contenteditable]:not([contenteditable=false]), ha-icon-button, "
    + "ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-select, ha-textfield, ha-slider, ha-formfield";
  PebsMarkieren.AKTION = `${PebsMarkieren.STEUERUNG}, summary, [role=button], [data-aktion], [data-action], [data-a], [data-tab], [data-pick], [onclick]`;
  PebsMarkieren.NICHT_MARKIERBAR = "button, label, select, option, [role=tab], [role=switch], [role=checkbox], [draggable=true], "
    + "ha-icon, ha-svg-icon, ha-state-icon, ha-icon-button, ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-slider, ha-select";
  // ------------------------------------------------------------------ Ende „Markieren und kopieren“

  class GeraeteenergieCard extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      PebsPosition.anbinden(this.shadowRoot);
      this._mk = new PebsMarkieren(this.shadowRoot);
      this._rows = new Map();
      this._onVisible = () => {
        if (document.visibilityState === "visible" && this._connected && this._isStale()) this._refresh();
      };
    }

    setConfig(config) {
      const cfg = { ...(config || {}) };
      const days = cfg.days === undefined ? DEFAULT_DAYS : Number(cfg.days);
      if (!validDays(days)) throw new Error(`'days' muss eine ganze Zahl zwischen 1 und ${MAX_DAYS} sein.`);
      const raw = cfg.day_options === undefined ? DEFAULT_OPTIONS : cfg.day_options;
      if (!Array.isArray(raw)) throw new Error("'day_options' muss eine Liste sein, z. B. [7, 10, 30].");
      const options = cleanOptions(raw);
      if (options.length && !options.includes(days)) options.push(days);
      options.sort((a, b) => a - b);
      if (cfg.compare !== undefined && cfg.compare !== "time" && cfg.compare !== "day") {
        throw new Error("'compare' muss 'time' (gleiche Uhrzeit) oder 'day' (ganze Tage) sein.");
      }
      const max = Number(cfg.max_devices);
      const dec = Number(cfg.decimals);
      this._config = {
        ...cfg,
        title: cfg.title === undefined ? "Geräteenergie" : cfg.title,
        days,
        day_options: options,
        compare: cfg.compare === "day" ? "day" : "time",
        scale: cfg.scale === "device" ? "device" : "shared",
        hide_zero: cfg.hide_zero === true,
        max_devices: Number.isInteger(max) && max > 0 ? max : 0,
        decimals: Number.isInteger(dec) && dec >= 0 && dec <= 3 ? dec : null,
      };
      this._days = this._storedDays() || days;
      this._built = false;
      this._rows = new Map();
      this._histKey = null;
      this._loadedAt = 0;
      if (this._hass) {
        this._render();
        this._kick();
      }
    }

    set hass(hass) {
      const first = !this._hass;
      this._hass = hass;
      if (first && this._config) {
        this._render();
        this._kick();
      }
    }

    connectedCallback() {
      this._connected = true;
      document.addEventListener("visibilitychange", this._onVisible);
      this._kick();
    }

    disconnectedCallback() {
      this._connected = false;
      document.removeEventListener("visibilitychange", this._onVisible);
      clearTimeout(this._timer);
      this._timer = null;
    }

    getCardSize() {
      const n = this._data ? this._data.items.length : 10;
      return Math.max(4, Math.ceil((n * 40 + 130) / 50));
    }

    getGridOptions() {
      return { columns: 12, min_columns: 6 };
    }

    static getStubConfig() {
      return { title: "Geräteenergie", days: DEFAULT_DAYS, day_options: DEFAULT_OPTIONS.slice() };
    }

    static async getConfigElement() {
      await loadHaForm();
      return document.createElement(EDITOR_TAG);
    }

    // ---------- Daten ----------

    // Die Auswahl im Umschalter gilt nur, solange der Standard-Zeitraum derselbe ist
    _storedDays() {
      const opts = this._config.day_options;
      if (opts.length < 2) return null;
      try {
        const s = JSON.parse(window.localStorage.getItem(STORE_KEY) || "null");
        return s && s.base === this._config.days && opts.includes(s.days) ? s.days : null;
      } catch (e) {
        return null;
      }
    }

    _isStale() {
      return !this._loadedAt || Date.now() - this._loadedAt > 2 * 60 * 1000;
    }

    _kick() {
      if (!this._hass || !this._config || !this._connected || this._loading) return;
      if (this._isStale() || !this._data) this._refresh();
      else this._schedule();
    }

    _schedule() {
      clearTimeout(this._timer);
      this._timer = null;
      if (!this._connected) return;
      const now = Date.now();
      // kurz nach jedem 5-Minuten-Raster, dann sind die neuen Statistiken geschrieben
      const next = Math.floor(now / STEP_MS) * STEP_MS + STEP_MS + 20 * 1000;
      this._timer = setTimeout(() => {
        this._timer = null;
        this._refresh();
      }, Math.max(10 * 1000, next - now));
    }

    async _refresh() {
      if (this._loading) {
        this._again = true;
        return;
      }
      this._loading = true;
      clearTimeout(this._timer);
      try {
        await this._load();
        this._error = null;
      } catch (err) {
        this._error = (err && (err.message || err.code)) || String(err);
        console.warn(`${TAG}:`, err);
      }
      this._loading = false;
      this._loadedAt = Date.now();
      this._render();
      if (this._again) {
        this._again = false;
        this._refresh();
        return;
      }
      this._schedule();
    }

    _stats(start, end, ids, period) {
      if (!ids.length || end <= start) return Promise.resolve({});
      return this._hass.callWS({
        type: "recorder/statistics_during_period",
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        statistic_ids: ids,
        period,
        units: { energy: "kWh" },
        types: ["change"],
      });
    }

    async _load() {
      const hass = this._hass;
      if (!this._devices || Date.now() - this._devicesAt > 30 * 60 * 1000) {
        const prefs = await hass.callWS({ type: "energy/get_prefs" });
        this._devices = ((prefs && prefs.device_consumption) || [])
          .filter((d) => d && d.stat_consumption)
          .map((d, idx) => ({ id: d.stat_consumption, name: String(d.name || "").trim(), idx }));
        this._devicesAt = Date.now();
      }
      const ids = this._devices.map((d) => d.id);
      const now = new Date();
      const today = startOfDay(now);

      // Heute: volle Stunden aus der Langzeitstatistik, dazu die laufende Stunde aus der 5-Minuten-Statistik
      const hourly = (await this._stats(today, now, ids, "hour")) || {};
      const covered = lastEnd([hourly], today.getTime());
      const recent =
        covered < now.getTime() - 60 * 1000 ? (await this._stats(new Date(covered), now, ids, "5minute")) || {} : {};
      // so weit reichen die heutigen Daten – bis zu dieser Uhrzeit wird mit den Vortagen verglichen
      const cutoff = new Date(Math.min(lastEnd([hourly, recent], today.getTime()), now.getTime()));

      // Stundenwerte der letzten N vollen Tage – nur neu laden bei neuem Tag, anderen Geräten
      // oder wenn mehr Tage gebraucht werden als schon geladen sind (kürzere Zeiträume nutzen dieselben Daten)
      const days = this._days;
      const histKey = `${today.getTime()}|${ids.join(",")}`;
      if (this._histKey !== histKey || this._histDays < days) {
        this._hist = (await this._stats(addDays(today, -days), today, ids, "hour")) || {};
        this._histKey = histKey;
        this._histDays = days;
      }
      const bounds = [];
      for (let k = 1; k <= days; k += 1) {
        const start = addDays(today, -k);
        const end = addDays(today, 1 - k);
        const target = new Date(start);
        target.setHours(cutoff.getHours(), cutoff.getMinutes(), 0, 0);
        bounds.push({ start: start.getTime(), end: end.getTime(), target: Math.min(target.getTime(), end.getTime()) });
      }

      const items = this._devices.map((d) => {
        const rows = [...(hourly[d.id] || []), ...(recent[d.id] || [])];
        const st = hass.states[d.id];
        const ref = this._reference(this._hist[d.id] || [], bounds);
        return {
          id: d.id,
          idx: d.idx,
          name: d.name || (st && st.attributes.friendly_name) || d.id,
          today: Math.max(0, sumChange(rows)),
          part: ref ? ref.part : null,
          full: ref ? ref.full : null,
          n: ref ? ref.n : 0,
          entity: !!st,
        };
      });
      this._data = { items, days, at: now, cutoff };
    }

    // Ø je Tag – ganzer Tag und bis zur gleichen Uhrzeit wie heute (angebrochene Stunde anteilig)
    _reference(rows, bounds) {
      const acc = bounds.map(() => ({ full: 0, part: 0, has: false }));
      rows.forEach((r) => {
        if (!Number.isFinite(r.change)) return;
        const s = toMs(r.start);
        const e = toMs(r.end);
        const k = bounds.findIndex((b) => s >= b.start && s < b.end);
        if (k < 0) return;
        const a = acc[k];
        const t = bounds[k].target;
        a.has = true;
        a.full += r.change;
        if (e <= t) a.part += r.change;
        else if (s < t) a.part += (r.change * (t - s)) / (e - s);
      });
      const used = acc.filter((a) => a.has);
      if (!used.length) return null;
      const mean = (key) => Math.max(0, used.reduce((x, a) => x + a[key], 0) / used.length);
      return { full: mean("full"), part: mean("part"), n: used.length };
    }

    // ---------- Darstellung ----------

    _numberLocale() {
      const loc = (this._hass && this._hass.locale) || {};
      switch (loc.number_format) {
        case "comma_decimal":
          return ["en-US", "en"];
        case "decimal_comma":
          return ["de", "es", "it"];
        case "space_comma":
          return ["fr", "sv", "cs"];
        case "system":
          return undefined;
        default:
          return loc.language || (this._hass && this._hass.language) || "de";
      }
    }

    _fmt(value, decimals) {
      try {
        return new Intl.NumberFormat(this._numberLocale(), {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        }).format(value);
      } catch (e) {
        return value.toFixed(decimals);
      }
    }

    _kwh(v) {
      if (this._config.decimals !== null) return this._fmt(v, this._config.decimals);
      if (Math.abs(v) < 0.0005) return "0";
      if (v < 0.005) return `< ${this._fmt(0.01, 2)}`;
      return this._fmt(v, v >= 100 ? 0 : v >= 10 ? 1 : 2);
    }

    _time(date) {
      try {
        const lang = (this._hass.locale && this._hass.locale.language) || this._hass.language || "de";
        return new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit" }).format(date);
      } catch (e) {
        return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
      }
    }

    _build() {
      const cfg = this._config;
      const toggle =
        cfg.day_options.length > 1
          ? `<div class="toggle-wrap"><div class="toggle" role="group" aria-label="Zeitraum für den Durchschnitt">${cfg.day_options
              .map((d) => `<button type="button" data-days="${d}" aria-label="${d} Tage">${d}</button>`)
              .join("")}</div><span class="toggle-unit">Tage</span></div>`
          : "";
      this.shadowRoot.innerHTML = `
        <style>${STYLE}</style>
        <ha-card>
          <div class="head">
            <div class="titles">
              ${cfg.title ? `<div class="title">${esc(cfg.title)}</div>` : ""}
              <div class="sub"></div>
            </div>
            ${toggle}
          </div>
          <div class="content">
            <div class="msg"></div>
            <div class="chart" hidden>
              <div class="rows"></div>
              <div class="axis-row"><div class="axis"><div class="ticks"></div></div></div>
              <div class="legend">
                <span class="lg"><i class="sw base"></i>heute</span>
                <span class="lg"><i class="sw over"></i>über Ø</span>
                <span class="lg"><i class="sw mark"></i><span class="lg-mark"></span></span>
                <span class="lg lg-band"><i class="sw band"></i>Ø ganzer Tag</span>
                <span class="stamp"></span>
              </div>
            </div>
          </div>
        </ha-card>`;
      this.shadowRoot.querySelectorAll(".toggle button").forEach((b) => {
        b.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const d = Number(b.dataset.days);
          if (d === this._days) return;
          this._days = d;
          try {
            window.localStorage.setItem(STORE_KEY, JSON.stringify({ days: d, base: this._config.days }));
          } catch (e) {
            /* ohne Speicher gilt die Auswahl bis zum Neuladen */
          }
          this._render();
          this._refresh();
        });
      });
      this._rows = new Map();
      this._built = true;
    }

    _makeRow(item) {
      const row = document.createElement("div");
      row.className = "row";
      row.innerHTML = `
        <div class="name"></div>
        <div class="val"><span class="now"></span><span class="delta"></span><span class="avg"></span></div>
        <div class="track"><div class="band"></div><div class="seg base"></div><div class="seg over"></div><div class="mark"></div></div>`;
      if (item.entity) {
        row.setAttribute("role", "button");
        row.tabIndex = 0;
        row.addEventListener("click", () => this._moreInfo(item.id));
        row.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            this._moreInfo(item.id);
          }
        });
      } else {
        row.classList.add("static");
      }
      return row;
    }

    _model() {
      const cfg = this._config;
      let items = this._data.items.map((it) => ({ ...it, ref: cfg.compare === "day" ? it.full : it.part }));
      if (cfg.hide_zero) items = items.filter((it) => it.today > EPS || (it.full !== null && it.full > EPS));
      const fullOf = (it) => (it.full === null ? -1 : it.full);
      items.sort((a, b) => b.today - a.today || fullOf(b) - fullOf(a) || a.idx - b.idx);
      if (cfg.max_devices) items = items.slice(0, cfg.max_devices);
      const peak = items.reduce((m, it) => Math.max(m, it.today, it.ref || 0, it.full || 0), 0);
      return { items, scale: niceScale(peak) };
    }

    _render() {
      if (!this._config || !this._hass) return;
      if (this._mk.halten(() => this._render())) return;
      if (!this._built) this._build();
      const root = this.shadowRoot;
      const cfg = this._config;
      const byTime = cfg.compare === "time";
      const days = this._data ? this._data.days : this._days;
      const until = this._data ? this._time(this._data.cutoff) : "";

      root.querySelector(".sub").textContent = byTime
        ? until
          ? `Heute bis ${until} · Ø der letzten ${days} Tage bis ${until}`
          : `Heute · Ø der letzten ${days} Tage bis zur gleichen Uhrzeit`
        : `Heute im Vergleich zum Ø der letzten ${days} Tage`;
      root.querySelectorAll(".toggle button").forEach((b) => b.classList.toggle("on", Number(b.dataset.days) === this._days));

      const msg = root.querySelector(".msg");
      const chart = root.querySelector(".chart");
      if (!this._data || !this._data.items.length) {
        msg.hidden = false;
        msg.classList.toggle("error", !!this._error);
        msg.textContent = this._error
          ? `Daten konnten nicht geladen werden: ${this._error}`
          : this._data
            ? "Im Energie-Dashboard sind keine Geräte eingetragen."
            : "Lade Verbrauchsdaten …";
        chart.hidden = true;
        return;
      }
      msg.hidden = true;
      chart.hidden = false;

      const { items, scale } = this._model();
      const rowsEl = root.querySelector(".rows");
      const steps = Math.max(1, Math.round(scale.max / scale.step));
      rowsEl.style.setProperty("--grid-n", String(steps));
      rowsEl.classList.toggle("nogrid", cfg.scale === "device");

      // neue Zeilen erst anlegen, dann füllen – so wachsen die Balken beim ersten Mal aus 0 heraus
      const wanted = new Set(items.map((it) => it.id));
      for (const [id, row] of this._rows) {
        if (!wanted.has(id)) {
          row.remove();
          this._rows.delete(id);
        }
      }
      let added = false;
      items.forEach((it) => {
        if (!this._rows.has(it.id)) {
          const row = this._makeRow(it);
          rowsEl.appendChild(row);
          this._rows.set(it.id, row);
          added = true;
        }
      });
      if (added) void rowsEl.offsetWidth;
      items.forEach((it, i) => {
        const max = cfg.scale === "device" ? niceScale(Math.max(it.today, it.ref || 0, it.full || 0)).max : scale.max;
        this._fillRow(this._rows.get(it.id), it, i, max, days, byTime ? until : "");
      });

      // Achse
      const axisRow = root.querySelector(".axis-row");
      axisRow.hidden = cfg.scale === "device";
      if (!axisRow.hidden) {
        const dec = decimalsOf(scale.step);
        root.querySelector(".ticks").innerHTML = Array.from({ length: steps + 1 }, (_, k) => {
          const cls = k === 0 ? "first" : k === steps ? "last" : "";
          return `<span class="${cls}" style="left:${(k / steps) * 100}%">${this._fmt(k * scale.step, dec)}${k === steps ? " kWh" : ""}</span>`;
        }).join("");
      }

      root.querySelector(".lg-mark").textContent = byTime ? `Ø bis ${until}` : `Ø ${days} Tage`;
      root.querySelector(".lg-band").hidden = !byTime;
      const stamp = root.querySelector(".stamp");
      stamp.textContent = [byTime ? "" : `Stand ${this._time(this._data.at)}`, this._error ? "Aktualisierung fehlgeschlagen" : ""]
        .filter(Boolean)
        .join(" · ");
      stamp.classList.toggle("error", !!this._error);
    }

    _fillRow(row, it, order, max, days, until) {
      const pct = (v) => Math.max(0, Math.min(100, (v / max) * 100));
      const hasRef = it.ref !== null;
      const over = hasRef ? it.today - it.ref : 0;
      const isOver = hasRef && over >= EPS;
      const base = hasRef ? Math.min(it.today, it.ref) : it.today;

      row.style.order = String(order);
      row.classList.toggle("over", isOver);
      row.querySelector(".name").textContent = it.name;
      row.querySelector(".now").textContent = `${this._kwh(it.today)} kWh`;
      let delta = "";
      if (isOver && it.ref > EPS) {
        const p = Math.round((it.today / it.ref - 1) * 100);
        delta = p > 999 ? "> +999 %" : `+${this._fmt(p, 0)} %`;
      }
      row.querySelector(".delta").textContent = delta;
      row.querySelector(".avg").textContent = ` · Ø ${hasRef ? this._kwh(it.ref) : "–"}`;

      row.querySelector(".band").style.width = it.full !== null ? `${pct(it.full)}%` : "0";
      const b = row.querySelector(".seg.base");
      b.style.width = `${pct(base)}%`;
      b.classList.toggle("has", base >= EPS);
      const o = row.querySelector(".seg.over");
      o.style.left = `${pct(hasRef ? it.ref : 0)}%`;
      o.style.width = isOver ? `${pct(it.today) - pct(it.ref)}%` : "0";
      const m = row.querySelector(".mark");
      m.hidden = !hasRef;
      m.style.left = `${pct(hasRef ? it.ref : 0)}%`;

      const fewer = it.n && it.n < days ? ` (nur ${it.n} Tage mit Daten)` : "";
      let refTxt = "noch kein Durchschnitt";
      if (hasRef && until) {
        refTxt = `Ø der letzten ${days} Tage bis ${until}: ${this._kwh(it.ref)} kWh, ganzer Tag: ${this._kwh(it.full)} kWh${fewer}`;
      } else if (hasRef) {
        refTxt = `Ø der letzten ${days} Tage ${this._kwh(it.ref)} kWh${fewer}`;
      }
      const overTxt = isOver ? `, ${this._kwh(over)} kWh darüber` : "";
      row.title = `${it.name}: heute${until ? ` bis ${until}` : ""} ${this._kwh(it.today)} kWh – ${refTxt}${overTxt}`;
      row.setAttribute("aria-label", row.title);
    }

    _moreInfo(entityId) {
      const ev = new Event("hass-more-info", { bubbles: true, composed: true });
      ev.detail = { entityId };
      this.dispatchEvent(ev);
    }
  }

  // ---------- Bearbeiten-Dialog ----------

  // ha-form lädt Home Assistant erst bei Bedarf – notfalls über den Editor einer eingebauten Karte nachladen
  const loadHaForm = async () => {
    if (customElements.get("ha-form")) return;
    try {
      const helpers = window.loadCardHelpers ? await window.loadCardHelpers() : null;
      const card = helpers ? await helpers.createCardElement({ type: "button" }) : null;
      if (card && card.constructor.getConfigElement) await card.constructor.getConfigElement();
    } catch (e) {
      /* dann bleibt der Code-Editor */
    }
  };

  const EDITOR_SCHEMA = [
    { name: "title", selector: { text: {} } },
    { name: "days", required: true, selector: { number: { min: 1, max: MAX_DAYS, step: 1, mode: "box", unit_of_measurement: "Tage" } } },
    {
      name: "day_options",
      selector: {
        select: {
          multiple: true,
          custom_value: true,
          options: [7, 10, 14, 30, 60, 90].map((d) => ({ value: String(d), label: `${d} Tage` })),
        },
      },
    },
    {
      name: "compare",
      selector: {
        select: {
          options: [
            { value: "time", label: "bis zur gleichen Uhrzeit" },
            { value: "day", label: "ganze Tage" },
          ],
        },
      },
    },
    {
      name: "scale",
      selector: {
        select: {
          options: [
            { value: "shared", label: "gemeinsame kWh-Achse" },
            { value: "device", label: "jeder Balken eigene Skala" },
          ],
        },
      },
    },
    { name: "hide_zero", selector: { boolean: {} } },
  ];
  const EDITOR_LABELS = {
    title: "Überschrift",
    days: "Standard-Zeitraum",
    day_options: "Zeiträume im Umschalter",
    compare: "Vergleich",
    scale: "Skala",
    hide_zero: "Geräte ohne Verbrauch ausblenden",
  };
  const EDITOR_HELPERS = {
    days: `Mit diesem Zeitraum startet die Karte (1–${MAX_DAYS} Tage).`,
    day_options: "Eigene Zahl eintippen und mit Enter hinzufügen; ein leerer Umschalter wird ausgeblendet.",
    compare: "Womit der heutige Verbrauch verglichen wird.",
  };

  class GeraeteenergieCardEditor extends HTMLElement {
    setConfig(config) {
      this._config = { ...(config || {}) };
      this._render();
    }

    set hass(hass) {
      this._hass = hass;
      if (this._form) this._form.hass = hass;
    }

    _render() {
      if (!this._form) {
        this._form = document.createElement("ha-form");
        this._form.computeLabel = (s) => EDITOR_LABELS[s.name] || s.name;
        this._form.computeHelper = (s) => EDITOR_HELPERS[s.name] || "";
        this._form.addEventListener("value-changed", (ev) => this._changed(ev));
        this.appendChild(this._form);
      }
      const c = this._config;
      this._form.hass = this._hass;
      this._form.schema = EDITOR_SCHEMA;
      this._form.data = {
        title: c.title === undefined ? "Geräteenergie" : c.title,
        days: c.days === undefined ? DEFAULT_DAYS : c.days,
        day_options: (Array.isArray(c.day_options) ? c.day_options : DEFAULT_OPTIONS).map(String),
        compare: c.compare || "time",
        scale: c.scale || "shared",
        hide_zero: c.hide_zero === true,
      };
    }

    _changed(ev) {
      ev.stopPropagation();
      const v = (ev.detail && ev.detail.value) || {};
      const config = { ...this._config, ...v, day_options: cleanOptions(Array.isArray(v.day_options) ? v.day_options : []) };
      if (v.days === undefined || v.days === null || v.days === "") delete config.days;
      else config.days = Number(v.days);
      if (!config.hide_zero) delete config.hide_zero;
      this._config = config;
      this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
    }
  }

  customElements.define(EDITOR_TAG, GeraeteenergieCardEditor);
  customElements.define(TAG, GeraeteenergieCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: TAG,
    name: "peBs Geräteenergie mit Durchschnitt",
    description: "Verbrauch heute je Gerät, mit Strich für den Ø der letzten Tage bis zur gleichen Uhrzeit; was darüber liegt, ist rot.",
  });
  console.info(`%c GERAETEENERGIE-CARD %c ${VERSION} `, "color:#fff;background:#488fc2;font-weight:600", "color:#488fc2");
})();
