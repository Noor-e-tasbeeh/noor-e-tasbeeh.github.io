/* Noor-e-Tasbeeh — application logic (plain JavaScript, no framework)
 * Interface language: Urdu (default) or English. Only the interface changes;
 * Quran, Hadith and Azkar texts always stay in Arabic + Urdu. */
(function () {
  "use strict";

  const C = APP_CONFIG;
  const DAY = 86400000;

  /* ================= storage (local only) ================= */
  const mem = {};
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem("nt." + k); return v == null ? (k in mem ? mem[k] : d) : JSON.parse(v); }
      catch (e) { return k in mem ? mem[k] : d; }
    },
    set(k, v) {
      mem[k] = v;
      try { localStorage.setItem("nt." + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ }
    },
    del(k) { delete mem[k]; try { localStorage.removeItem("nt." + k); } catch (e) {} }
  };

  /* ================= language ================= */
  let LANG = store.get("lang", "ur") === "en" ? "en" : "ur";
  const t = (ur, en) => (LANG === "en" ? en : ur);
  const N = (n) => (LANG === "en" ? String(n) : String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]));
  const LOCALE = () => (LANG === "en" ? "en-GB" : "ur-PK");
  // Urdu content (translations, notes, references from the card) keeps RTL + Urdu font in both modes
  const U = 'dir="rtl" lang="ur"';

  function applyLang() {
    const root = document.documentElement;
    root.lang = LANG; root.dir = LANG === "en" ? "ltr" : "rtl";
    const app = document.getElementById("app"); if (app) { app.dir = root.dir; app.lang = LANG; }
    const nav = document.getElementById("nav"); if (nav) nav.dir = root.dir;
    const labels = { home: t("ہوم", "Home"), quran: t("قرآن", "Quran"), tasbeeh: t("تسبیح", "Tasbeeh"), hadith: t("حدیث", "Hadith"), saved: t("محفوظ", "Saved") };
    document.querySelectorAll("[data-nl]").forEach((s) => (s.textContent = labels[s.dataset.nl]));
    document.querySelectorAll(".nav button").forEach((b) => b.setAttribute("aria-label", labels[b.dataset.go]));
    if (nav) nav.setAttribute("aria-label", t("بنیادی مینو", "Main menu"));
  }
  function setLang(l) {
    if (l === LANG) return;
    LANG = l; store.set("lang", l); applyLang(); render();
  }
  function langSwitch(extra = "") {
    return `<div class="langsw ${extra}" role="group" aria-label="${t("زبان", "Language")}" dir="ltr">
      <button type="button" data-lang="ur" aria-pressed="${LANG === "ur"}" lang="ur">اردو</button>
      <button type="button" data-lang="en" aria-pressed="${LANG === "en"}">English</button>
      <span class="thumb" aria-hidden="true"></span>
    </div>`;
  }

  /* ================= Android app bridge (only inside the APK) ================= */
  const NATIVE = (typeof window !== "undefined" && window.AndroidShare) ? window.AndroidShare : null;
  // 1 = first APK, 2 = v1.2 (voice, Qibla), 3 = v1.2.8 (recitation in the background, earbud buttons)
  const APK_VER = NATIVE ? (() => { try { return NATIVE.appVersion ? +NATIVE.appVersion() || 1 : 1; } catch (e) { return 1; } })() : 0;
  const blobToB64 = (blob) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1] || "");
    r.onerror = rej; r.readAsDataURL(blob);
  });

  /* ================= helpers ================= */
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function localDayKey(d = new Date()) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function dayNumber(d = new Date()) { return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); }
  function fmtDate(ts) {
    try { return new Intl.DateTimeFormat(LOCALE(), { day: "numeric", month: "long", year: "numeric" }).format(new Date(ts)); }
    catch (e) { return new Date(ts).toLocaleDateString(); }
  }
  function fmtDateTime(ts) {
    try { return new Intl.DateTimeFormat(LOCALE(), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(ts)); }
    catch (e) { return new Date(ts).toLocaleString(); }
  }
  /* Islamic date: the built-in calendar is Saudi (Umm al-Qura). Pakistan, India, Bangladesh etc. start the month
     after their own moon sighting, usually 1 day later — so each country has a starting shift, and the person can
     fine-tune it by ±1 day when the local announcement differs. Saved on the device. */
  const HIJRI_COUNTRIES = [
    ["pk", "پاکستان", "Pakistan", -1], ["in", "انڈیا", "India", -1], ["bd", "بنگلہ دیش", "Bangladesh", -1],
    ["sa", "سعودی عرب", "Saudi Arabia", 0], ["ae", "امارات", "UAE", 0], ["qa", "قطر", "Qatar", 0],
    ["kw", "کویت", "Kuwait", 0], ["tr", "ترکی", "Turkey", 0], ["eg", "مصر", "Egypt", 0],
    ["my", "ملائیشیا", "Malaysia", 0], ["id", "انڈونیشیا", "Indonesia", 0],
    ["gb", "برطانیہ", "United Kingdom", -1], ["us", "امریکہ", "USA", 0]
  ];
  /* Month / weekday names are kept here (not taken from the phone), because the Android WebView on some phones
     has no Islamic-calendar names and printed things like "6 July 1448 BC". Only the day/month/year NUMBERS come
     from the phone's Umm al-Qura calendar; if those look wrong too, a built-in tabular calendar is used instead. */
  const HIJRI_MONTHS = [
    ["محرم", "Muharram"], ["صفر", "Safar"], ["ربیع الاول", "Rabi' al-Awwal"], ["ربیع الثانی", "Rabi' al-Thani"],
    ["جمادی الاول", "Jumada al-Awwal"], ["جمادی الثانی", "Jumada al-Thani"], ["رجب", "Rajab"], ["شعبان", "Sha'ban"],
    ["رمضان", "Ramadan"], ["شوال", "Shawwal"], ["ذوالقعدہ", "Dhu al-Qi'dah"], ["ذوالحجہ", "Dhu al-Hijjah"]
  ];
  const GREG_MONTHS = [
    ["جنوری", "January"], ["فروری", "February"], ["مارچ", "March"], ["اپریل", "April"], ["مئی", "May"], ["جون", "June"],
    ["جولائی", "July"], ["اگست", "August"], ["ستمبر", "September"], ["اکتوبر", "October"], ["نومبر", "November"], ["دسمبر", "December"]
  ];
  const WEEKDAYS = [["اتوار", "Sunday"], ["پیر", "Monday"], ["منگل", "Tuesday"], ["بدھ", "Wednesday"], ["جمعرات", "Thursday"], ["جمعہ", "Friday"], ["ہفتہ", "Saturday"]];
  function civilHijri(y, m, d) {
    const jd = Math.floor(Date.UTC(y, m - 1, d) / DAY) + 2440588;
    let l = jd - 1948440 + 10632;
    const n = Math.floor((l - 1) / 10631);
    l = l - 10631 * n + 354;
    const j = Math.floor((10985 - l) / 5316) * Math.floor((50 * l) / 17719) + Math.floor(l / 5670) * Math.floor((43 * l) / 15238);
    l = l - Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) - Math.floor(j / 16) * Math.floor((15238 * j) / 43) + 29;
    const mo = Math.floor((24 * l) / 709);
    return { d: l - Math.floor((709 * mo) / 24), m: mo, y: 30 * n + j - 30 };
  }
  /* Umm al-Qura month lengths (0 = 29 days, 1 = 30 days) from 1 Muharram 1440 to 1520 AH — exact backup when the phone's own calendar is broken */
  const UQ_START = 17785, UQ_LENS = "010111010100101011011010010101011010101010101011010110010101011101001001011101100100101110101010010110110101001010110110101001010110111001001101101100100101101101010010101101101010010110101101001010101110100100101111010010010111011001001011011010100101011010101100101011010110010101011101010010011101101001001101110100010110110110010101010110101010010110110101001011011010100101011011010010101101010110010101011011001010011011100100101011101010010011110101001010110110100101010110101010101010101101010100101111010010010111011001001011101010100101101101010010101101101010010101101101001010101110100101010110110010100110110101010011010110101010010111010101000111011010010011011101001001101101010101010101101010101001101011010100101011101010001011110101000110110110100011010111001010101011010110010011011011001001101011100101001011101010100101101101010010101101101001010101110101000101110110100010110111001001011011010100101011010101100101010110110100100111011010010011101101";
  function tableHijri(x) {
    let n = Math.floor(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / DAY) - UQ_START;
    if (n < 0 || n > 972 * 30) return civilHijri(x.getFullYear(), x.getMonth() + 1, x.getDate());
    for (let i = 0; i < UQ_LENS.length; i++) {
      const len = UQ_LENS[i] === "1" ? 30 : 29;
      if (n < len) return { d: n + 1, m: (i % 12) + 1, y: 1440 + Math.floor(i / 12) };
      n -= len;
    }
    return civilHijri(x.getFullYear(), x.getMonth() + 1, x.getDate());
  }
  function hijriParts(x) {
    try {
      const parts = new Intl.DateTimeFormat("en-US-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "numeric", year: "numeric", era: "short" }).formatToParts(x);
      const g = (ty) => { const q = parts.find((o) => o.type === ty); return q ? q.value : ""; };
      const r = { d: parseInt(g("day"), 10), m: parseInt(g("month"), 10), y: parseInt(g("year"), 10) };
      if (r.d >= 1 && r.d <= 30 && r.m >= 1 && r.m <= 12 && r.y >= 1400 && r.y <= 1600 && !/BC|BCE|AD|CE/.test(g("era").replace(/AH/g, ""))) return r;
    } catch (e) { /* fall through */ }
    return tableHijri(x);
  }
  const toDigits = (v) => (LANG === "en" ? String(v) : String(v).replace(/\d/g, (c) => "۰۱۲۳۴۵۶۷۸۹"[c]));
  const hijriCfg = () => {
    const c = store.get("hijri", null) || {};
    const k = HIJRI_COUNTRIES.find((x) => x[0] === c.c) || HIJRI_COUNTRIES[0];
    const adj = Math.max(-2, Math.min(2, parseInt(c.adj, 10) || 0));
    return { k, adj, shift: k[3] + adj };
  };
  function hijri(d = new Date()) {
    try {
      const { shift } = hijriCfg();
      const r = hijriParts(new Date(+d + shift * DAY));
      const mn = HIJRI_MONTHS[r.m - 1][LANG === "en" ? 1 : 0];
      return LANG === "en" ? `${r.d} ${mn} ${r.y} AH` : `${toDigits(r.d)} ${mn} ${toDigits(r.y)} ہجری`;
    }
    catch (e) { return ""; }
  }
  /* for the share picture: left plaque = day + English date, right plaque = Islamic date */
  function dateParts(d = new Date()) {
    const L = LANG === "en" ? 1 : 0;
    const sh = hijriCfg().shift, r = hijriParts(new Date(+d + sh * DAY));
    return {
      g: [WEEKDAYS[d.getDay()][L], `${toDigits(d.getDate())} ${GREG_MONTHS[d.getMonth()][L]} ${toDigits(d.getFullYear())}`],
      h: [`${toDigits(r.d)} ${HIJRI_MONTHS[r.m - 1][L]}`, L ? `${r.y} AH · ${hijriCountryName()}` : `${toDigits(r.y)} ہجری · ${hijriCountryName()}`]
    };
  }
  /* "Wednesday, 16 December 2026 · 6 Rajab 1448 AH (Pakistan)" — same date the app shows on the home screen */
  function fullDateLine(d = new Date(), sep = " · ") {
    const L = LANG === "en" ? 1 : 0;
    const g = `${WEEKDAYS[d.getDay()][L]}${L ? "," : "،"} ${toDigits(d.getDate())} ${GREG_MONTHS[d.getMonth()][L]} ${toDigits(d.getFullYear())}`;
    return `${g}${sep}${hijri(d)} (${hijriCountryName()})`;
  }
  const hijriCountryName = () => { const { k } = hijriCfg(); return LANG === "en" ? k[2] : k[1]; };
  function openHijriSheet() {
    const draw = () => {
      const { k, adj } = hijriCfg();
      const sh = openSheet(`<h2>${t("اسلامی تاریخ — ملک منتخب کریں", "Islamic date — choose country")}</h2>
        <div class="hijri-now">${esc(hijri())} · ${esc(hijriCountryName())}</div>
        <div class="hijri-list">${HIJRI_COUNTRIES.map((x) => `<button class="btn ${x[0] === k[0] ? "gold" : ""}" data-hc="${x[0]}">${esc(LANG === "en" ? x[2] : x[1])}</button>`).join("")}</div>
        <div class="hijri-adj"><span ${U}>${t("چاند کے اعلان کے مطابق دن کی تبدیلی", "Adjust by days (per moon-sighting announcement)")}</span>
          <span class="hijri-step"><button class="btn" data-ha="-1" aria-label="-1">−</button><b>${adj > 0 ? "+" + adj : adj}</b><button class="btn" data-ha="1" aria-label="+1">+</button></span></div>
        <p class="small muted" style="margin:0" ${U}>${t("اسلامی مہینہ ہر ملک میں چاند نظر آنے پر شروع ہوتا ہے، اس لیے تاریخ اندازاً دکھائی جاتی ہے۔ پاکستان میں عموماً سعودی عرب سے ایک دن بعد۔ اگر رؤیتِ ہلال کمیٹی کا اعلان مختلف ہو تو اوپر + / − سے ایک دن آگے پیچھے کر لیں۔", "The Islamic month starts with each country's own moon sighting, so the date is approximate. Pakistan is usually one day after Saudi Arabia. If the local announcement differs, use + / − to shift by a day.")}</p>
        <button class="btn grow" data-close>${t("بند کریں", "Close")}</button>`);
      sh.querySelectorAll("[data-hc]").forEach((b) => (b.onclick = () => { store.set("hijri", { c: b.dataset.hc, adj: 0 }); draw(); render(); }));
      sh.querySelectorAll("[data-ha]").forEach((b) => (b.onclick = () => { const c = hijriCfg(); store.set("hijri", { c: c.k[0], adj: Math.max(-2, Math.min(2, c.adj + parseInt(b.dataset.ha, 10))) }); draw(); render(); }));
    };
    draw();
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-hijri]")) openHijriSheet(); });
  function toast(msg) {
    const el = document.createElement("div");
    el.className = "toast" + (route.name === "tasbeeh" ? " top" : ""); el.textContent = msg; document.body.appendChild(el);
    setTimeout(() => el.remove(), 2200);
  }
  function vibrate(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }
  async function copyText(text) {
    if (NATIVE && NATIVE.copyText) { try { NATIVE.copyText(text); toast(t("کاپی ہو گیا", "Copied")); return true; } catch (e) {} }
    try { await navigator.clipboard.writeText(text); toast(t("کاپی ہو گیا", "Copied")); return true; }
    catch (e) { toast(t("کاپی نہیں ہو سکا — متن کو دبا کر منتخب کریں", "Couldn't copy — long-press the text to select it")); return false; }
  }

  const ICON = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
    beads: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="12" cy="4.5" r="1.6"/><circle cx="17.3" cy="6.7" r="1.6"/><circle cx="19.5" cy="12" r="1.6"/><circle cx="17.3" cy="17.3" r="1.6"/><circle cx="6.7" cy="6.7" r="1.6"/><circle cx="4.5" cy="12" r="1.6"/><circle cx="6.7" cy="17.3" r="1.6"/><path d="M12 19v3"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5Z"/><path d="M12 6.5v13"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/></svg>',
    scroll: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h11a2 2 0 0 1 2 2v1h-4"/><path d="M16 7v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1h10"/><path d="M7 4a2 2 0 0 0-2 2v11"/><path d="M9 9h4M9 12.5h4"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3 17h18M6.5 17a5.5 5.5 0 0 1 11 0"/><path d="M12 5v3M4.6 8.6l2.1 2.1M19.4 8.6l-2.1 2.1M2 13h2.5M19.5 13H22"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z"/><path d="M17 4.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/></svg>',
    mosque: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v1.5"/><path d="M7.5 11a4.5 4.5 0 0 1 9 0"/><path d="M6 11h12v9H6z"/><path d="M10.5 20v-3a1.5 1.5 0 0 1 3 0v3"/><path d="M3 20V9.5M3 9.5l.8-1.5.7 1.5M21 20V9.5M21 9.5l-.8-1.5-.7 1.5M2 20h20"/></svg>',
    bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M6 3.5h12v17l-6-4-6 4z"/></svg>',
    bookmarkFill: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M6 3.5h12v17l-6-4-6 4z"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M12 21s-7-4.4-7-10.2A4.3 4.3 0 0 1 12 8a4.3 4.3 0 0 1 7 2.8C19 16.6 12 21 12 21Z"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4M8.2 13.2l7.6 4"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/></svg>',
    wa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l1.2-3.8A8 8 0 1 1 8 19z"/><path d="M9 8.5c0 3.5 3 6.5 6.5 6.5l1-1.5-2-1-1 1c-1-.5-2.5-2-3-3l1-1-1-2z"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m4 18 5-5 4 4 3-3 4.5 4.5"/></svg>',
    minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 12h14"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1"/><rect x="13.5" y="5" width="4" height="14" rx="1"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M15 6v12l-9-6z"/><rect x="16.5" y="6" width="2.2" height="12" rx="1"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 6v12l9-6z"/><rect x="5.3" y="6" width="2.2" height="12" rx="1"/></svg>',
    compass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/><path d="M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21"/></svg>',
    names: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M12 2.8 14.6 6l4-.6-.6 4 3.2 2.6-3.2 2.6.6 4-4-.6L12 21.2 9.4 18l-4 .6.6-4L2.8 12 6 9.4l-.6-4 4 .6z"/><circle cx="12" cy="12" r="3.2"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/></svg>'
  };

  /* ================= Tasbeeh sessions + 30-day expiry ================= */
  /* Pure function so it can be unit-tested (tests/app.test.mjs). */
  function pruneSessions(sessions, now, days) {
    const limit = days * DAY;
    const kept = [], removed = [];
    for (const s of sessions) {
      const last = s.updatedAt || s.createdAt || now;
      if (!s.keepForever && now - last > limit) removed.push(s); else kept.push(s);
    }
    return { kept, removed };
  }
  function getSessions() {
    const all = store.get("sessions", []);
    const { kept, removed } = pruneSessions(all, Date.now(), C.TASBEEH_EXPIRY_DAYS);
    if (removed.length) store.set("sessions", kept);
    return kept;
  }
  function saveSessions(list) { store.set("sessions", list); }
  function getCurrent() {
    return store.get("current", null) || { id: null, name: "", count: 0, target: 0, startedAt: Date.now() };
  }
  function setCurrent(c) { store.set("current", c); }

  /* ================= network (with simple memory cache) ================= */
  const memCache = new Map();
  async function getJSON(url) {
    if (memCache.has(url)) return memCache.get(url);
    const res = await fetch(url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    memCache.set(url, data);
    return data;
  }
  function netErrorHTML(retryFn) {
    const id = "r" + uid();
    setTimeout(() => { const b = document.getElementById(id); if (b) b.onclick = retryFn; }, 0);
    return `<div class="notice"><b>${t("مواد لوڈ نہیں ہو سکا۔", "Couldn't load this content.")}</b><br>
      ${t("یہ حصہ انٹرنیٹ سے مفت ذرائع (alquran.cloud / hadith-api) سے متن لاتا ہے۔ انٹرنیٹ کنکشن چیک کریں۔ اگر آپ یہ ایپ Claude کے پیش نظارہ (preview) میں دیکھ رہے ہیں تو وہاں بیرونی ذرائع بند ہیں — اپنی ویب سائٹ/APK پر یہ حصہ چلے گا۔",
        "This section loads text from free online sources (alquran.cloud / hadith-api). Check your internet connection. In the Claude preview, outside sources are blocked — this section works on your own website or APK.")}
      <div style="margin-top:8px"><button class="btn" id="${id}">${t("دوبارہ کوشش کریں", "Try again")}</button></div></div>`;
  }

  /* ================= anonymous usage count (GoatCounter) ================= */
  const stats = (() => {
    const code = (C.GOATCOUNTER_CODE || "").trim();
    const on = !!code && location.protocol === "https:" && !/claude|anthropic|localhost/.test(location.hostname);
    const queue = [];
    let ready = false;
    const send = (o) => { try { window.goatcounter.count(o); } catch (e) {} };
    if (on) {
      window.goatcounter = { no_onload: true };
      const sc = document.createElement("script");
      sc.async = true;
      sc.src = "https://gc.zgo.at/count.js";
      sc.setAttribute("data-goatcounter", "https://" + code + ".goatcounter.com/count");
      sc.onload = () => { ready = true; queue.splice(0).forEach(send); };
      document.head.appendChild(sc);
    }
    const count = (o) => { if (!on) return; ready ? send(o) : queue.push(o); };
    return {
      page(name) { count({ path: "/" + name, title: name }); },
      platformOncePerDay() {
        // which app: old APK (app-old), new APK (app-tts) or browser — counted once per device per day
        const mode = NATIVE ? (APK_VER >= 3 ? "apk-v3" : NATIVE.speak ? "apk-new" : "apk-old") : (window.matchMedia && matchMedia("(display-mode: standalone)").matches ? "web-installed" : "browser");
        const key = "nt_stat_day";
        const today = new Date().toISOString().slice(0, 10);
        try { if (localStorage.getItem(key) === today) return; localStorage.setItem(key, today); } catch (e) {}
        count({ path: "platform-" + mode, title: "Platform: " + mode, event: true });
      }
    };
  })();

  /* ================= router ================= */
  let route = { name: "home", params: {} };
  const historyStack = [];
  function go(name, params = {}, push = true) {
    if (push && route.name !== name) historyStack.push(route);
    route = { name, params };
    try { if (location.hash !== "#" + name) history.replaceState(null, "", "#" + name); } catch (e) {}
    render();
    window.scrollTo(0, 0);
    stats.page(name);
  }
  function back() {
    const prev = historyStack.pop();
    if (prev) {
      route = prev;
      try { history.replaceState(null, "", "#" + prev.name); } catch (e) {}
      render();
    } else go("home", {}, false);
  }

  function topbar(title, opts = {}) {
    return `<header class="topbar">
      <button class="iconbtn" data-back aria-label="${t("واپس", "Back")}">${ICON.back}</button>
      <h1>${title}</h1>${opts.right || langSwitch("small")}</header>`;
  }

  const view = () => $("#view");
  function render() {
    const r = route.name;
    document.querySelectorAll(".nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.go === r ? "page" : "false"));
    $("#nav").hidden = r === "tasbeeh";
    if (r !== "surah" && r !== "mushaf" && player.active()) player.stop();
    if (r !== "names") stopNames();
    if (r !== "qibla") stopQibla();
    const fn = SCREENS[r] || SCREENS.home;
    fn(route.params);
  }

  /* ================= HOME ================= */
  function screenHome() {
    const cur = getCurrent();
    const today = new Date();
    // download offer for people who opened the website link (inside the APK it isn't needed; iPhone can't install an APK)
    const showDl = !NATIVE && !!C.APP_DOWNLOAD_URL && !/iPhone|iPad|iPod/i.test(navigator.userAgent || "");
    view().innerHTML = `
      <section class="hero" style="background-image:url('${HERO_IMG}')">
        <div class="hero-lang">${langSwitch()}</div>
        ${showDl ? `<a class="hero-dl" data-dl href="${esc(C.APP_DOWNLOAD_URL)}" target="_blank" rel="noopener noreferrer" download="${esc(C.APP_DOWNLOAD_NAME || "Noor-e-Tasbeeh.apk")}">${ICON.download}<span>${t("ایپ ڈاؤن لوڈ", "Get the app")}</span></a>` : ""}
        <div class="hero-inner">
          <p class="brand-ar" lang="ur">${C.appNameUr}</p>
          <p class="brand-en">${C.appName}</p>
          <div class="hero-date"><button class="hijri-btn" data-hijri aria-label="${t("اسلامی تاریخ کا ملک بدلیں", "Change country for Islamic date")}">${esc(hijri(today))} · ${esc(hijriCountryName())} ▾</button> · ${esc(fullDateLine(today, "\n").split("\n")[0])}</div>
        </div>
      </section>
      ${NATIVE && APK_VER < (C.LATEST_APK_VERSION || 2) && C.APP_DOWNLOAD_URL ? `<div class="card" id="updBanner" style="border:1.5px solid var(--gold)">
        <b style="color:var(--gold)">🔔 ${t("ایپ کا نیا ورژن آ گیا ہے", "A new version of the app is available")}</b>
        <p class="small" style="margin:4px 0 8px" ${U}>${t("آپ کے فون میں پرانی ایپ ہے۔ نئے ورژن میں: اسکرین بند ہونے پر بھی تلاوت جاری، ایئربڈز کے بٹن سے روکنا/چلانا، اللہ کے ۹۹ ناموں کی آواز اور GPS قبلہ۔ <b>پرانی ایپ ڈیلیٹ نہ کریں</b> — نیا ورژن اوپر انسٹال کریں، آپ کی تسبیحات محفوظ رہیں گی۔", "Your phone has an old version. The new one keeps reciting with the screen off, works with earbud buttons, and has the voice of the 99 Names and GPS Qibla. <b>Don't delete the old app</b> — install the new one over it; your counts stay safe.")}</p>
        <a class="btn gold block" href="${esc(C.APP_DOWNLOAD_URL)}" target="_blank" rel="noopener noreferrer" download="${esc(C.APP_DOWNLOAD_NAME || "Noor-e-Tasbeeh.apk")}">${ICON.download} ${t("نیا ورژن ڈاؤن لوڈ کریں", "Download new version")}</a>
        ${NATIVE.copyText ? `<button class="btn block" id="updCopy" style="margin-top:8px">${t("لنک کاپی کریں (Chrome میں کھولنے کے لیے)", "Copy link (to open in Chrome)")}</button>` : ""}
      </div>` : ""}
      <div class="view" style="padding-top:0;margin-top:-6px">
        <button class="resume" data-go="tasbeeh">
          <span class="num">${cur.count}</span>
          <span class="t"><b>${cur.name ? esc(cur.name) : t("ڈیجیٹل تسبیح", "Digital Tasbeeh")}</b><span>${cur.count ? t("جاری تسبیح — جہاں چھوڑی تھی وہیں سے جاری رکھیں", "In progress — continue where you left off") : t("شروع کرنے کے لیے دبائیں", "Tap to start")}</span></span>
          <span class="iconbtn" aria-hidden="true">${ICON.beads}</span>
        </button>

        ${(() => { const m = getMarks()[0]; return m ? `<button class="resume qresume" data-mkhome="1"><span class="iconbtn" aria-hidden="true">${ICON.book}</span><span class="t"><b>${t("تلاوت جاری رکھیں", "Continue reading")} — ${esc(m.name)}</b><span>${esc(markWhere(m))}</span></span></button>` : ""; })()}
        <div class="grid">
          ${tile("tasbeeh", ICON.beads, t("ڈیجیٹل تسبیح", "Digital Tasbeeh"), t("پوری اسکرین کاؤنٹر", "Full-screen counter"), "feature")}
          ${tile("quran", ICON.book, t("قرآن پاک", "Quran Pak"), t("سورتیں، پارے، تلاوت، اردو ترجمہ", "Surahs, Paras, recitation, Urdu"))}
          ${tile("hadith", ICON.search, t("حدیث تلاش", "Hadith Search"), t("کتبِ حدیث، عربی و اردو", "Hadith books, Arabic & Urdu"), "wide hs")}
          ${tile("daily", ICON.scroll, t("روزانہ حدیث", "Daily Hadith"), t("آج کی حدیث، شیئر کریں", "Today's hadith, share it"), "wide")}
          ${tile("namaz", ICON.mosque, t("نماز کا طریقہ", "How to Pray"), t("کتاب «نمازِ نبوی ﷺ» — صحیح احادیث کی روشنی میں", "Book «Namaz-e-Nabawi ﷺ» — in the light of authentic hadith"), "wide feature")}
          ${tile("azkar-prayer", ICON.mosque, t("نماز کے بعد اذکار", "Azkar After Prayer"), t("فجر، ظہر، عصر، مغرب، عشاء", "Fajr, Dhuhr, Asr, Maghrib, Isha"), "feature")}
          ${tile("azkar-morning", ICON.sun, t("صبح کے اذکار", "Morning Azkar"), t("مسنون اذکار، گنتی کے ساتھ", "Sunnah azkar with counter"))}
          ${tile("azkar-evening", ICON.moon, t("شام کے اذکار", "Evening Azkar"), t("مسنون اذکار، گنتی کے ساتھ", "Sunnah azkar with counter"))}
          ${tile("qibla", ICON.compass, t("قبلہ رخ", "Qibla Direction"), t("قطب نما — مفت، آف لائن", "Compass — free, offline"))}
          ${tile("names", ICON.names, t("اللہ کے ۹۹ نام", "99 Names of Allah"), t("اسماء الحسنیٰ، اردو معنی، آواز", "Asma-ul-Husna, Urdu, audio"))}
          ${tile("saved", ICON.bookmark, t("محفوظ شدہ", "Saved Items"), t("تسبیحات، آیات، احادیث", "Tasbeehs, ayahs, hadith"))}
          ${tile("about", ICON.info, t("ایپ کے بارے میں", "About the App"), t("دعائے مغفرت", "Dua for forgiveness"), "wide")}
          ${showDl ? `<a class="tile wide dl-tile" data-dl href="${esc(C.APP_DOWNLOAD_URL)}" target="_blank" rel="noopener noreferrer" download="${esc(C.APP_DOWNLOAD_NAME || "Noor-e-Tasbeeh.apk")}"><span class="ic">${ICON.download}</span><span class="grow"><b>${t("ایپ ڈاؤن لوڈ کریں", "Download the App")}</b><br><small>${t("اینڈرائیڈ فون کے لیے — مفت، بغیر اشتہار", "For Android phones — free, no ads")}</small></span></a>` : ""}
        </div>

        <p class="footer-dua">${t("مرحوم محمد عاشق صاحب کے لیے دعائے مغفرت کی درخواست ہے۔", "Please pray for the forgiveness of the late Muhammad Ashiq.")} <button data-go="about">${t("مزید", "More")}</button></p>
      </div>`;
    { const uc = $("#updCopy"); if (uc) uc.onclick = () => copyText(C.APP_DOWNLOAD_URL); }
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-mkhome]")) { const m = getMarks()[0]; if (m) openMark(m); } });
  document.addEventListener("click", (e) => { if (e.target.closest("[data-dl]")) stats.page("download-apk"); });
  function tile(go, icon, title, sub, cls = "") {
    if (cls.split(" ").includes("wide")) return `<button class="tile ${cls}" data-go="${go}"><span class="ic">${icon}</span><span class="grow"><b>${title}</b><br><small>${sub}</small></span></button>`;
    return `<button class="tile ${cls}" data-go="${go}"><span class="ic">${icon}</span><b>${title}</b><small>${sub}</small></button>`;
  }

  /* ================= TASBEEH ================= */
  function screenTasbeeh() {
    const cur = getCurrent();
    const targets = [0, 33, 99, 100, 1000];
    view().innerHTML = `
      <section class="tsb" id="tsb">
        <div class="tsb-top">
          <button class="iconbtn" data-back aria-label="${t("واپس", "Back")}">${ICON.back}</button>
          <button class="iconbtn" data-go="home" aria-label="${t("ہوم", "Home")}" title="${t("ہوم", "Home")}">${ICON.home}</button>
          <label class="sr" for="tsbName">${t("تسبیح کا نام", "Tasbeeh name")}</label>
          <input id="tsbName" class="input" maxlength="60" placeholder="${t("تسبیح کا نام لکھیں (مثلاً سبحان اللہ)", "Name this tasbeeh (e.g. SubhanAllah)")}" value="${esc(cur.name)}">
        </div>
        <div class="tsb-targets" role="group" aria-label="${t("ہدف", "Target")}">
          ${targets.map((x) => `<button class="chip" data-target="${x}" aria-pressed="${(cur.target || 0) === x}">${x ? t("ہدف ", "Target ") + N(x) : t("بغیر ہدف", "No target")}</button>`).join("")}
        </div>
        <button class="tsb-tap" id="tsbTap" aria-label="${t("گنتی میں ایک کا اضافہ کریں", "Add one to the count")}">
          <div class="tsb-ring" id="tsbRing">
            <svg viewBox="0 0 200 200" aria-hidden="true">
              <circle cx="100" cy="100" r="92" fill="none" stroke="rgba(214,178,94,.16)" stroke-width="6"/>
              <circle id="tsbArc" cx="100" cy="100" r="92" fill="none" stroke="#d6b25e" stroke-width="6" stroke-linecap="round" stroke-dasharray="578" stroke-dashoffset="578"/>
            </svg>
            <div style="text-align:center;position:relative">
              <div class="tsb-count" id="tsbCount">${cur.count}</div>
              <div class="tsb-sub" id="tsbSub"></div>
            </div>
          </div>
          <div class="tsb-hint">${t("اسکرین پر کہیں بھی دبائیں", "Tap anywhere on the screen")}</div>
          <div class="tsb-keys" aria-hidden="true">${t("لیپ ٹاپ: <kbd>Space</kbd> یا <kbd>+</kbd> = ایک زیادہ · <kbd>−</kbd> = ایک کم", "Laptop: <kbd>Space</kbd> or <kbd>+</kbd> = plus one · <kbd>−</kbd> = minus one")}</div>
        </button>
        <div class="tsb-bottom">
          <button class="tsb-minus" id="tsbMinus">${ICON.minus} ${t("ایک کم کریں", "Minus one")}</button>
          <div class="tsb-row">
            <button class="btn danger" id="tsbReset">${t("ری سیٹ", "Reset")}</button>
            <button class="btn gold" id="tsbSave">${t("محفوظ کریں", "Save")}</button>
            <button class="btn green" id="tsbCont">${t("جاری رکھیں", "Continue")}</button>
          </div>
        </div>
      </section>`;

    try { if (!matchMedia("(pointer: coarse)").matches || matchMedia("(any-pointer: fine)").matches) $("#tsb").classList.add("haskb"); } catch (e) {}
    const countEl = $("#tsbCount"), arc = $("#tsbArc"), sub = $("#tsbSub");
    function paint(flash) {
      const c = getCurrent();
      countEl.textContent = c.count;
      const tg = c.target || 0;
      if (tg) {
        const p = Math.min(1, (c.count % tg === 0 && c.count > 0) ? 1 : (c.count % tg) / tg);
        arc.setAttribute("stroke-dashoffset", String(578 * (1 - p)));
        const rounds = Math.floor(c.count / tg);
        sub.textContent = t(`ہدف ${N(tg)} · مکمل چکر: ${N(rounds)}`, `Target ${tg} · Rounds completed: ${rounds}`);
      } else {
        arc.setAttribute("stroke-dashoffset", "578");
        sub.textContent = c.id ? t("محفوظ تسبیح جاری ہے", "Saved tasbeeh in progress") : "";
      }
      if (flash) { countEl.classList.remove("flash"); void countEl.offsetWidth; countEl.classList.add("flash"); }
    }
    paint();

    $("#tsbTap").addEventListener("click", () => {
      const c = getCurrent();
      c.count += 1; c.lastTapAt = Date.now();
      setCurrent(c);
      const hit = c.target && c.count % c.target === 0;
      vibrate(hit ? [60, 60, 120] : 12);
      paint(hit);
      const ring = $("#tsbRing"); const r = document.createElement("span");
      r.className = "tsb-ripple"; r.style.inset = "8%"; ring.appendChild(r); setTimeout(() => r.remove(), 600);
    });
    $("#tsbMinus").addEventListener("click", () => {
      const c = getCurrent();
      if (c.count > 0) { c.count -= 1; setCurrent(c); vibrate(8); paint(); }
      else toast(t("گنتی صفر سے کم نہیں ہو سکتی", "The count can't go below zero"));
    });
    $("#tsbName").addEventListener("input", (e) => { const c = getCurrent(); c.name = e.target.value.slice(0, 60); setCurrent(c); });
    document.querySelectorAll("[data-target]").forEach((b) => b.addEventListener("click", () => {
      const c = getCurrent(); c.target = Number(b.dataset.target); setCurrent(c);
      document.querySelectorAll("[data-target]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      paint();
    }));
    $("#tsbReset").addEventListener("click", () => confirmBox({
      title: t("گنتی ری سیٹ کریں؟", "Reset the count?"),
      body: t(`موجودہ گنتی (${getCurrent().count}) صفر ہو جائے گی۔ محفوظ شدہ تسبیحات پر اثر نہیں پڑے گا۔`, `The current count (${getCurrent().count}) will go back to zero. Saved tasbeehs are not affected.`),
      ok: t("ہاں، ری سیٹ کریں", "Yes, reset"), danger: true,
      onOk() { const c = getCurrent(); c.count = 0; setCurrent(c); paint(); toast(t("ری سیٹ ہو گیا", "Count reset")); }
    }));
    $("#tsbSave").addEventListener("click", () => { saveCurrentSession(); paint(); });
    $("#tsbCont").addEventListener("click", () => sessionsSheet(() => paint()));
  }

  function saveCurrentSession() {
    const c = getCurrent();
    const name = (c.name || "").trim() || t("تسبیح ", "Tasbeeh ") + fmtDate(Date.now());
    const list = getSessions();
    const now = Date.now();
    let s = c.id && list.find((x) => x.id === c.id);
    if (s) { s.name = name; s.count = c.count; s.target = c.target || 0; s.updatedAt = now; }
    else {
      s = { id: uid(), name, count: c.count, target: c.target || 0, createdAt: now, updatedAt: now, keepForever: false };
      list.unshift(s);
    }
    saveSessions(list);
    c.id = s.id; c.name = name; setCurrent(c);
    const n = $("#tsbName"); if (n) n.value = name;
    toast(t("محفوظ ہو گئی: ", "Saved: ") + name);
  }

  function sessionsSheet(onPick) {
    const list = getSessions();
    const cur = getCurrent();
    const html = `
      <h2>${t("محفوظ تسبیحات — جاری رکھیں", "Saved tasbeehs — continue")}</h2>
      <button class="btn block" data-new>${t(`نئی تسبیح شروع کریں (موجودہ گنتی ${cur.count} ${cur.id ? "محفوظ رہے گی" : "ختم ہو جائے گی"})`, `Start a new tasbeeh (current count ${cur.count} ${cur.id ? "stays saved" : "will be lost"})`)}</button>
      ${list.length ? `<div class="list">${list.map((s) => `
        <button class="li" data-pick="${s.id}">
          <span class="grow"><b>${esc(s.name)}</b><span>${t("آخری استعمال: ", "Last used: ")}${esc(fmtDateTime(s.updatedAt))}${s.keepForever ? t(" · ہمیشہ محفوظ", " · Kept forever") : ""}</span></span>
          <span class="ltr" style="font-family:var(--f-latin);font-size:22px;color:var(--gold)">${s.count}</span>
        </button>`).join("")}</div>` : `<div class="empty">${t("ابھی کوئی تسبیح محفوظ نہیں۔ «محفوظ کریں» دبا کر موجودہ گنتی محفوظ کریں۔", "No saved tasbeehs yet. Tap Save to keep the current count.")}</div>`}
      <p class="small muted">${t("۳۰ دن تک استعمال نہ ہونے والی تسبیحات ایپ کھلنے پر خود حذف ہو جاتی ہیں، سوائے «ہمیشہ محفوظ» والی کے۔", "Tasbeehs unused for 30 days are removed when the app opens, except those marked Keep Forever.")}</p>
      <button class="btn ghost" data-close>${t("بند کریں", "Close")}</button>`;
    const sh = openSheet(html);
    sh.querySelector("[data-new]").onclick = () => {
      const doNew = () => { setCurrent({ id: null, name: "", count: 0, target: cur.target || 0, startedAt: Date.now() }); closeSheet(); const n = $("#tsbName"); if (n) n.value = ""; onPick && onPick(); toast(t("نئی تسبیح", "New tasbeeh")); };
      if (!cur.id && cur.count > 0) {
        closeSheet();
        confirmBox({ title: t("نئی تسبیح؟", "Start a new tasbeeh?"), body: t(`موجودہ گنتی (${cur.count}) محفوظ نہیں ہے۔ پہلے «محفوظ کریں» دبائیں ورنہ یہ گنتی ختم ہو جائے گی۔`, `The current count (${cur.count}) isn't saved. Tap Save first, or this count will be lost.`), ok: t("پھر بھی نئی شروع کریں", "Start new anyway"), danger: true, onOk: doNew });
      } else doNew();
    };
    sh.querySelectorAll("[data-pick]").forEach((b) => b.onclick = () => {
      resumeSession(b.dataset.pick); closeSheet(); onPick && onPick();
    });
  }
  function resumeSession(id) {
    const list = getSessions();
    const s = list.find((x) => x.id === id);
    if (!s) return;
    s.updatedAt = Date.now(); saveSessions(list);
    setCurrent({ id: s.id, name: s.name, count: s.count, target: s.target || 0, startedAt: Date.now() });
    const n = $("#tsbName"); if (n) n.value = s.name;
    toast(t("جاری: ", "Continuing: ") + s.name);
  }

  /* ================= sheets & confirm (in-page, no browser dialogs) ================= */
  function openSheet(inner) {
    closeSheet();
    const o = document.createElement("div");
    o.className = "overlay"; o.id = "overlay"; o.dir = LANG === "en" ? "ltr" : "rtl"; o.lang = LANG;
    o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${inner}</div>`;
    o.addEventListener("click", (e) => { if (e.target === o || e.target.closest("[data-close]")) closeSheet(); });
    document.body.appendChild(o);
    return o.querySelector(".sheet");
  }
  function closeSheet() { const o = $("#overlay"); if (o) o.remove(); }
  function confirmBox({ title, body, ok, danger, onOk }) {
    const sh = openSheet(`<h2>${esc(title)}</h2><p style="margin:0">${esc(body)}</p>
      <div class="row"><button class="btn ${danger ? "danger" : "gold"} grow" data-ok>${esc(ok)}</button><button class="btn grow" data-close>${t("منسوخ", "Cancel")}</button></div>`);
    sh.querySelector("[data-ok]").onclick = () => { closeSheet(); onOk(); };
  }

  /* ================= QURAN ================= */
  /* Sources (all free, no key): text — api.alquran.cloud (Tanzil Uthmani + Junagarhi Urdu);
     recitation audio — cdn.islamic.network (the alquran.cloud audio CDN), verse by verse. */
  const AR_DIGITS = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  /* First page of each Para (Juz) in the standard 604-page Madani mushaf (same numbering as alquran.cloud) */
  const JUZ_PAGE = [1, 22, 42, 62, 82, 102, 121, 142, 162, 182, 201, 222, 242, 262, 282, 302, 322, 342, 362, 382, 402, 422, 442, 462, 482, 502, 522, 542, 562, 582];
  const JUZ_NAME = ["الٓمّٓ", "سَیَقُوْلُ", "تِلْکَ الرُّسُلُ", "لَنْ تَنَالُوْا", "وَالْمُحْصَنٰتُ", "لَا یُحِبُّ اللّٰہُ", "وَاِذَا سَمِعُوْا", "وَلَوْ اَنَّنَا", "قَالَ الْمَلَاُ", "وَاعْلَمُوْا", "یَعْتَذِرُوْنَ", "وَمَا مِنْ دَآبَّۃٍ", "وَمَآ اُبَرِّئُ", "رُبَمَا", "سُبْحٰنَ الَّذِیْٓ", "قَالَ اَلَمْ", "اِقْتَرَبَ لِلنَّاسِ", "قَدْ اَفْلَحَ", "وَقَالَ الَّذِیْنَ", "اَمَّنْ خَلَقَ", "اُتْلُ مَآ اُوْحِیَ", "وَمَنْ یَّقْنُتْ", "وَمَا لِیَ", "فَمَنْ اَظْلَمُ", "اِلَیْہِ یُرَدُّ", "حٰمٓ", "قَالَ فَمَا خَطْبُکُمْ", "قَدْ سَمِعَ اللّٰہُ", "تَبٰرَکَ الَّذِیْ", "عَمَّ"];
  const juzOfPage = (p) => { let j = 1; for (let i = 0; i < 30; i++) if (JUZ_PAGE[i] <= p) j = i + 1; return j; };
  const paraLabel = (j) => t(`پارہ ${N(j)}`, `Para ${j}`);

  async function loadSurahList() {
    const cached = store.get("surahList", null);
    if (cached && cached.length === 114) return cached;
    const off = await offlineRecord(C.QURAN_AR_EDITION);
    if (off && off.surahs && off.surahs.length === 114) return off.surahs;
    const j = await getJSON(`${C.QURAN_API}/surah`);
    const list = j.data.map((s) => ({ n: s.number, ar: s.name, en: s.englishName, ayahs: s.numberOfAyahs, type: s.revelationType }));
    store.set("surahList", list);
    return list;
  }
  const quranCredit = () => t("عربی متن: Tanzil (رسمِ عثمانی) · اردو ترجمہ: مولانا محمد جوناگڑھی رحمہ اللہ · ذریعہ: alquran.cloud · تلاوت: cdn.islamic.network",
    "Arabic text: Tanzil (Uthmani script) · Urdu translation: Maulana Muhammad Junagarhi · Source: alquran.cloud · Recitation: cdn.islamic.network");

  /* ---------- small key-value store in IndexedDB (for the whole-Quran offline copy) ---------- */
  const idb = (() => {
    let dbp = null;
    function open() {
      if (dbp) return dbp;
      dbp = new Promise((res, rej) => {
        try {
          const r = indexedDB.open("noor-e-tasbeeh", 1);
          r.onupgradeneeded = () => r.result.createObjectStore("kv");
          r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
        } catch (e) { rej(e); }
      });
      dbp.catch(() => { dbp = null; });
      return dbp;
    }
    const tx = (mode, fn) => open().then((db) => new Promise((res, rej) => {
      const x = db.transaction("kv", mode); const st = x.objectStore("kv"); let out;
      const q = fn(st); if (q) q.onsuccess = () => { out = q.result; };
      x.oncomplete = () => res(out); x.onerror = () => rej(x.error); x.onabort = () => rej(x.error);
    }));
    return { get: (k) => tx("readonly", (s) => s.get(k)), set: (k, v) => tx("readwrite", (s) => s.put(v, k)), del: (k) => tx("readwrite", (s) => s.delete(k)) };
  })();

  /* Offline copy: one record per edition { ayahs: [[g, s, a, text, juz, page, sajda], …], surahs: [...] } */
  const offRec = {}, offPages = {};
  async function offlineRecord(ed) {
    if (!(store.get("quran.offline", {})[ed])) return null;
    if (offRec[ed]) return offRec[ed];
    try { const r = await idb.get("q:" + ed); if (r && r.ayahs && r.ayahs.length > 6000) { offRec[ed] = r; return r; } } catch (e) {}
    return null;
  }
  async function offlinePage(p, ed) {
    const r = await offlineRecord(ed); if (!r) return null;
    if (!offPages[ed]) {
      const m = new Map(), sn = new Map(r.surahs.map((s) => [s.n, s]));
      for (const x of r.ayahs) {
        const s = sn.get(x[1]) || {};
        const a = { g: x[0], s: x[1], a: x[2], text: x[3], juz: x[4], page: x[5], sajda: !!x[6], sname: s.ar || "", sen: s.en || "" };
        if (!m.has(a.page)) m.set(a.page, []); m.get(a.page).push(a);
      }
      offPages[ed] = m;
    }
    return offPages[ed].get(p) || null;
  }
  async function offlineSurah(n, ed) {
    const r = await offlineRecord(ed); if (!r) return null;
    const s = r.surahs.find((x) => x.n === n); if (!s) return null;
    return { number: n, name: s.ar, englishName: s.en, numberOfAyahs: s.ayahs,
      ayahs: r.ayahs.filter((x) => x[1] === n).map((x) => ({ number: x[0], numberInSurah: x[2], text: x[3], juz: x[4], page: x[5] })) };
  }
  async function downloadQuranOffline(onStep) {
    const eds = [C.QURAN_AR_EDITION, C.QURAN_UR_EDITION];
    for (let i = 0; i < eds.length; i++) {
      const ed = eds[i];
      onStep && onStep(i);
      const res = await fetch(`${C.QURAN_API}/quran/${ed}`);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const j = await res.json();
      const surahs = [], ayahs = [];
      for (const s of j.data.surahs) {
        surahs.push({ n: s.number, ar: s.name, en: s.englishName, ayahs: s.numberOfAyahs || s.ayahs.length, type: s.revelationType });
        for (const a of s.ayahs) ayahs.push([a.number, s.number, a.numberInSurah, a.text, a.juz, a.page, a.sajda && a.sajda !== false ? 1 : 0]);
      }
      if (ayahs.length < 6000) throw new Error("incomplete");
      await idb.set("q:" + ed, { v: 1, ed, at: Date.now(), surahs, ayahs });
      const f = store.get("quran.offline", {}); f[ed] = Date.now(); store.set("quran.offline", f);
      delete offRec[ed]; delete offPages[ed];
    }
    onStep && onStep(eds.length);
  }

  /* One mushaf page (Arabic or Urdu edition) */
  const pageCache = new Map();
  async function loadPage(p, ed) {
    const key = ed + ":" + p;
    if (pageCache.has(key)) return pageCache.get(key);
    let list = await offlinePage(p, ed);
    if (!list) {
      const j = await getJSON(`${C.QURAN_API}/page/${p}/${ed}`);
      list = j.data.ayahs.map((a) => ({
        g: a.number, s: a.surah.number, a: a.numberInSurah, text: a.text, juz: a.juz, page: a.page,
        sajda: !!(a.sajda && a.sajda !== false), sname: a.surah.name, sen: a.surah.englishName
      }));
    }
    pageCache.set(key, list);
    return list;
  }

  /* ---------- reading marks ("یہاں تک پڑھا") + last opened page ---------- */
  const getMarks = () => store.get("quran.marks", []);
  function saveMark(m) {
    const list = getMarks().filter((x) => x.name !== m.name);
    list.unshift({ ...m, id: uid(), at: Date.now() });
    store.set("quran.marks", list.slice(0, 12));
  }
  function markWhere(m) {
    const bits = [paraLabel(m.juz || juzOfPage(m.page || 1))];
    if (m.page) bits.push(t(`صفحہ ${N(m.page)}`, `Page ${m.page}`));
    if (m.s) bits.push(t(`${m.sname || "سورۃ " + N(m.s)} · آیت ${N(m.a)}`, `${m.sen || "Surah " + m.s} · Ayah ${m.a}`));
    return bits.join(" · ");
  }
  function openMark(m) {
    if (m.mode === "surah") go("surah", { n: m.s, ayah: m.a });
    else go("mushaf", { page: m.page, hl: m.g });
  }
  function markSheet(base) {
    const names = [...new Set(getMarks().map((x) => x.name))].slice(0, 4);
    const sh = openSheet(`<h2>${t("یہاں تک پڑھا — نشان لگائیں", "Mark where you stopped")}</h2>
      <p class="small muted" style="margin:0">${esc(markWhere(base))}</p>
      <label class="small" for="mkName">${t("نشان کا نام (ایک فون پر کئی لوگ اپنا اپنا نشان رکھ سکتے ہیں)", "Name of the mark (several people can keep their own mark on one phone)")}</label>
      <input id="mkName" class="input" maxlength="30" value="${esc(names[0] || t("میرا نشان", "My mark"))}">
      ${names.length > 1 ? `<div class="chips">${names.map((n) => `<button class="chip" data-mkn="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : ""}
      <button class="btn gold block" data-mksave>${ICON.bookmarkFill} ${t("نشان محفوظ کریں", "Save mark")}</button>
      <p class="small muted" style="margin:0">${t("اگلی بار «قرآن پاک» کھولیں تو اوپر «جاری رکھیں» سے سیدھا یہیں پہنچیں گے۔ اسی نام کا پرانا نشان آگے آ جائے گا۔", "Next time, open Quran Pak and tap Continue to come straight back here. An older mark with the same name moves forward.")}</p>
      <button class="btn ghost" data-close>${t("منسوخ", "Cancel")}</button>`);
    sh.querySelectorAll("[data-mkn]").forEach((b) => b.onclick = () => { sh.querySelector("#mkName").value = b.dataset.mkn; });
    sh.querySelector("[data-mksave]").onclick = () => {
      const name = sh.querySelector("#mkName").value.trim().slice(0, 30) || t("میرا نشان", "My mark");
      saveMark({ ...base, name }); closeSheet();
      toast(t("نشان لگ گیا: ", "Marked: ") + name);
      document.querySelectorAll(".marked").forEach((e) => e.classList.remove("marked"));
      const el = base.g && document.querySelector(`[data-g="${base.g}"]`); if (el) el.classList.add("marked");
    };
  }
  function continueHTML() {
    const marks = getMarks();
    const last = store.get("quran.last", null);
    if (!marks.length && !last) return "";
    return `<section class="qcont">
      <p class="section-label" style="margin:0">${t("تلاوت جاری رکھیں", "Continue reading")}</p>
      ${marks.map((m) => `<div class="qmark">
        <button class="grow" data-mk="${m.id}"><b>${ICON.bookmarkFill} ${esc(m.name)}</b><span>${esc(markWhere(m))}</span><span class="muted">${esc(fmtDateTime(m.at))}</span></button>
        <button class="iconbtn" data-mkdel="${m.id}" aria-label="${t("نشان ہٹائیں", "Remove mark")}">✕</button></div>`).join("")}
      ${last ? `<button class="btn block" data-last>${ICON.book} ${t(`آخری کھولا گیا صفحہ: ${N(last.page)} (${paraLabel(juzOfPage(last.page))})`, `Last opened page: ${last.page} (${paraLabel(juzOfPage(last.page))})`)}</button>` : ""}
    </section>`;
  }
  function wireContinue(root, redraw) {
    root.querySelectorAll("[data-mk]").forEach((b) => b.onclick = () => { const m = getMarks().find((x) => x.id === b.dataset.mk); if (m) openMark(m); });
    root.querySelectorAll("[data-mkdel]").forEach((b) => b.onclick = () => {
      const m = getMarks().find((x) => x.id === b.dataset.mkdel); if (!m) return;
      confirmBox({ title: t("نشان ہٹائیں؟", "Remove this mark?"), body: `${m.name} — ${markWhere(m)}`, ok: t("ہٹائیں", "Remove"), danger: true,
        onOk() { store.set("quran.marks", getMarks().filter((x) => x.id !== m.id)); redraw(); } });
    });
    const l = root.querySelector("[data-last]"); if (l) l.onclick = () => go("mushaf", { page: store.get("quran.last", { page: 1 }).page });
  }

  /* ---------- recitation player (verse by verse, highlights the ayah being recited) ----------
     v1.2.8:
      - optional Urdu translation audio after every Arabic ayah (recorded voices, free)
      - earbuds / headset / lock-screen buttons (Media Session)
      - inside the new APK (appVersion 3+) the phone's own media player plays the recitation in a
        background service, so it keeps going with the screen off until the user stops it. */
  const RECITERS = [
    { id: "ar.alafasy", ur: "مشاری راشد العفاسی", en: "Mishary Rashid Alafasy", src: [[128, "ar.alafasy"], [64, "ar.alafasy"]] },
    { id: "ar.abdulbasitmurattal", ur: "عبدالباسط عبدالصمد", en: "Abdul Basit Abdul Samad", src: [[192, "ar.abdulbasitmurattal"], [64, "ar.abdulbasitmurattal"], [192, "ar.abdulbasit"]] },
    { id: "ar.husary", ur: "محمود خلیل الحصری", en: "Mahmoud Khalil al-Husary", src: [[128, "ar.husary"], [64, "ar.husary"]] },
    { id: "ar.minshawi", ur: "محمد صدیق المنشاوی", en: "Muhammad Siddiq al-Minshawi", src: [[128, "ar.minshawi"], [64, "ar.minshawi"]] },
    { id: "ar.abdurrahmaansudais", ur: "عبدالرحمٰن السدیس (امامِ حرم)", en: "Abdur-Rahman as-Sudais", src: [[192, "ar.abdurrahmaansudais"], [64, "ar.abdurrahmaansudais"]] }
  ];
  const reciter = () => RECITERS.find((r) => r.id === store.get("quran.reciter", "ar.alafasy")) || RECITERS[0];
  const audioUrl = (br, ed, g) => `https://cdn.islamic.network/quran/audio/${br}/${ed}/${g}.mp3`;
  /* Spoken Urdu translation: switched off (v1.2.8). The recorded voices available for free did not use the
     Junagarhi wording shown on screen. The player still supports it if a matching voice is found later:
     add { id, ur, en, src: ["https://…/{g}.mp3"] } here and bring back the button. */
  const TR_VOICES = [];
  const trVoice = () => TR_VOICES.find((v) => v.id === store.get("quran.trAudio", "off")) || null;
  const pad3 = (n) => String(n).padStart(3, "0");
  const fillUrl = (tpl, g, s, a) => tpl.replace("{g}", g).replace("{s3}", pad3(s)).replace("{a3}", pad3(a));
  function urlsFor(it, phase) {
    if (phase === "tr") { const v = trVoice(); return v ? v.src.map((u) => fillUrl(u, it.g, it.s, it.a)) : []; }
    return reciter().src.map(([br, ed]) => audioUrl(br, ed, it.bism ? 1 : it.g));
  }
  const surahNames = () => { const l = store.get("surahList", null); return l && l.length === 114 ? l : null; };
  const NATIVE_AUDIO = !!(NATIVE && typeof NATIVE.audioStart === "function");
  const nativeCall = (fn, ...args) => { try { if (NATIVE_AUDIO && typeof NATIVE[fn] === "function") return NATIVE[fn](...args); } catch (e) {} return null; };

  const player = {
    audio: null, queue: [], i: 0, tryN: 0, phase: "ar", onEnd: null, onNear: null, trWarned: false,
    ns: null,           // state reported by the phone's media service (APK only)
    native: NATIVE_AUDIO,
    el() {
      if (!this.audio) {
        this.audio = new Audio(); this.audio.preload = "auto";
        this.audio.addEventListener("ended", () => this.ended());
        this.audio.addEventListener("error", () => this.fail());
        this.audio.addEventListener("playing", () => this.bar());
        this.audio.addEventListener("pause", () => this.bar());
        this.sessionHandlers();
      }
      return this.audio;
    },
    /* queue: items from makeQueue; i: start index; onEnd: called when the queue finishes by itself;
       endG: (APK) last ayah to recite — the phone continues past the page without the screen */
    start(queue, i, onEnd, endG, onNear) {
      i = Math.max(0, i || 0);
      if (this.native) {
        const first = queue[i]; if (!first) return;
        const startG = first.bism ? (queue[i + 1] || {}).g : first.g;
        const last = queue.filter((x) => !x.bism).pop();
        const v = trVoice(), names = surahNames();
        const plan = {
          startG, endG: Math.max(startG, endG || (last ? last.g : startG)),
          ar: reciter().src.map(([br, ed]) => audioUrl(br, ed, "{g}")),
          tr: v ? v.src : [],
          artist: reciterName(), trName: v ? (LANG === "en" ? v.en : v.ur) : "",
          names: names ? names.map((s) => (LANG === "en" ? s.en : s.ar)) : [],
          app: C.appNameUr,
          words: { ayah: t("آیت", "Ayah"), surah: t("سورۃ", "Surah"), tr: t("اردو ترجمہ", "Urdu translation"), bism: "بِسْمِ اللّٰهِ", net: t("انٹرنیٹ نہیں — تلاوت رک گئی", "No internet — recitation paused") }
        };
        this.ns = { active: true, playing: false, loading: true, g: startG, s: (first.bism ? queue[i + 1] : first).s, a: (first.bism ? queue[i + 1] : first).a, phase: first.bism ? "bism" : "ar" };
        this.bar();
        nativeCall("audioStart", JSON.stringify(plan));
        return;
      }
      this.queue = queue; this.i = i; this.onEnd = onEnd || null; this.onNear = onNear || null; this.play();
    },
    cur() {
      if (this.native) {
        const s = this.ns; if (!s || !s.active) return null;
        const nm = (surahNames() || [])[s.s - 1] || {};
        return { g: s.g, s: s.s, a: s.a, bism: s.phase === "bism", tr: s.phase === "tr", sname: nm.ar || "", sen: nm.en || "" };
      }
      const it = this.queue[this.i]; return it ? { ...it, tr: this.phase === "tr" } : it;
    },
    play() {
      const it = this.queue[this.i]; if (!it) return this.stop();
      this.phase = "ar"; this.tryN = 0; this.load(it);
      if (this.i === this.queue.length - 1 && this.onNear) { try { this.onNear(); } catch (e) {} }
    },
    load(it) {
      const urls = urlsFor(it, this.phase);
      const a = this.el(); a.src = urls[Math.min(this.tryN, urls.length - 1)];
      const p = a.play(); if (p && p.catch) p.catch((e) => { if (e && e.name === "NotAllowedError") { this.bar(); } });
      this.mark(this.cur()); this.bar(); this.media(this.cur());
    },
    /* one clip finished: after an Arabic ayah comes its Urdu translation (if switched on), then the next ayah */
    ended() {
      const it = this.queue[this.i];
      if (it && !it.bism && this.phase === "ar" && trVoice()) { this.phase = "tr"; this.tryN = 0; this.load(it); return; }
      this.next(true);
    },
    fail() {
      const it = this.queue[this.i]; if (!it || !this.queue.length) return;
      this.tryN++;
      const urls = urlsFor(it, this.phase);
      if (this.tryN < urls.length) { this.audio.src = urls[this.tryN]; this.audio.play().catch(() => {}); return; }
      if (navigator.onLine === false) { toast(t("تلاوت کے لیے انٹرنیٹ ضروری ہے", "Recitation needs an internet connection")); this.pause(); return; }
      if (this.phase === "tr") {
        if (!this.trWarned) { this.trWarned = true; toast(t("اس آیت کے ترجمے کی آواز نہیں مل سکی — آگے چل رہے ہیں", "Couldn't load the translation audio — moving on")); }
        this.next(true); return;
      }
      toast(t("یہ آیت لوڈ نہیں ہو سکی — اگلی پر جا رہے ہیں", "Couldn't load this ayah — moving on"));
      this.next(true);
    },
    next(auto) {
      if (this.native) { nativeCall("audioNext"); return; }
      if (this.i < this.queue.length - 1) { this.i++; this.play(); return; }
      const cb = this.onEnd; this.stop(); if (auto && cb) cb();
    },
    prev() {
      if (this.native) { nativeCall("audioPrev"); return; }
      let i = this.i - 1; while (i > 0 && this.queue[i] && this.queue[i].bism) i--;
      this.i = Math.max(0, i); this.play();
    },
    isPaused() { return this.native ? !(this.ns && (this.ns.playing || this.ns.loading)) : (!this.audio || this.audio.paused); },
    toggle() {
      if (this.native) { nativeCall("audioToggle"); return; }
      const a = this.el(); if (a.paused) a.play().catch(() => {}); else a.pause(); this.bar();
    },
    pause() { if (this.native) { nativeCall("audioPause"); return; } if (this.audio) this.audio.pause(); this.bar(); },
    resume() { if (this.native) { nativeCall("audioPlay"); return; } if (this.audio && this.audio.src) this.audio.play().catch(() => {}); this.bar(); },
    stop() {
      if (this.native) { if (this.ns && this.ns.active) nativeCall("audioStop"); this.ns = null; }
      if (this.audio) { this.audio.pause(); this.audio.removeAttribute("src"); try { this.audio.load(); } catch (e) {} }
      this.queue = []; this.i = 0; this.phase = "ar"; this.onEnd = null; this.onNear = null; this.trWarned = false;
      document.querySelectorAll(".playing").forEach((e) => e.classList.remove("playing"));
      const b = $("#qbar"); if (b) b.remove();
      try { if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "none"; } catch (e) {}
    },
    active() { return this.native ? !!(this.ns && this.ns.active) : this.queue.length > 0; },
    mark(it) {
      document.querySelectorAll(".playing").forEach((e) => e.classList.remove("playing"));
      if (!it) return;
      const el = it.bism ? document.querySelector(`[data-bism="${it.s}"]`) : document.querySelector(`[data-g="${it.g}"]`);
      if (el) {
        el.classList.add("playing");
        const r = el.getBoundingClientRect();
        if (r.top < 70 || r.bottom > window.innerHeight - 150) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    },
    /* earbuds, headset, Bluetooth and lock-screen buttons (Chrome / installed web app) */
    sessionHandlers() {
      try {
        if (!("mediaSession" in navigator)) return;
        const ms = navigator.mediaSession;
        const h = { play: () => this.resume(), pause: () => this.pause(), stop: () => this.stop(), nexttrack: () => this.next(), previoustrack: () => this.prev() };
        for (const k of Object.keys(h)) { try { ms.setActionHandler(k, h[k]); } catch (e) {} }
      } catch (e) {}
    },
    media(it) {
      try {
        if (!("mediaSession" in navigator) || !it) return;
        const v = trVoice();
        navigator.mediaSession.metadata = new MediaMetadata({
          title: it.bism ? "بسم اللہ" : `${it.sname || ""} : ${it.a}${it.tr ? " — " + t("اردو ترجمہ", "Urdu translation") : ""}`,
          artist: it.tr && v ? (LANG === "en" ? v.en : v.ur) : reciterName(), album: C.appNameUr,
          artwork: [{ src: "icons/icon-512.png", sizes: "512x512", type: "image/png" }]
        });
      } catch (e) {}
    },
    /* the phone's media service reports what it is playing (APK only) */
    onNative(st) {
      if (!st || !st.active) {
        const was = this.ns && this.ns.active;
        this.ns = null;
        document.querySelectorAll(".playing").forEach((e) => e.classList.remove("playing"));
        const b = $("#qbar"); if (b) b.remove();
        if (was && st && st.error === "net") toast(t("تلاوت کے لیے انٹرنیٹ ضروری ہے", "Recitation needs an internet connection"));
        return;
      }
      const moved = !this.ns || this.ns.g !== st.g || this.ns.phase !== st.phase;
      this.ns = st;
      if (st.error === "net") toast(t("انٹرنیٹ نہیں — تلاوت رک گئی", "No internet — recitation paused"));
      if (st.error === "tr" && !this.trWarned) { this.trWarned = true; toast(t("اس آیت کے ترجمے کی آواز نہیں مل سکی — آگے چل رہے ہیں", "Couldn't load the translation audio — moving on")); }
      if (moved) { this.mark(this.cur()); followPage(); }
      this.bar();
    },
    bar() {
      if (!this.active()) return;
      let b = $("#qbar");
      if (!b) {
        b = document.createElement("div"); b.id = "qbar"; b.className = "qbar"; document.body.appendChild(b);
        b.addEventListener("click", (e) => {
          const x = e.target.closest("[data-qb]"); if (!x) return;
          const k = x.dataset.qb;
          if (k === "pp") this.toggle(); else if (k === "nx") this.next(); else if (k === "pv") this.prev(); else if (k === "x") this.stop(); else if (k === "rc") reciterSheet();
        });
      }
      b.dir = LANG === "en" ? "ltr" : "rtl";
      const it = this.cur() || {};
      const paused = this.isPaused();
      try { if (!this.native && "mediaSession" in navigator) navigator.mediaSession.playbackState = paused ? "paused" : "playing"; } catch (e) {}
      const v = trVoice();
      const sub = it.tr && v ? `${t("اردو ترجمہ", "Urdu translation")} · ${LANG === "en" ? v.en : v.ur}` : reciterName() + (v ? " + " + t("ترجمہ", "translation") : "");
      b.innerHTML = `<div class="qbar-in">
        <button class="qb" data-qb="pv" aria-label="${t("پچھلی آیت", "Previous ayah")}">${ICON.prev}</button>
        <button class="qb main" data-qb="pp" aria-label="${paused ? t("چلائیں", "Play") : t("روکیں", "Pause")}">${paused ? ICON.play : ICON.pause}</button>
        <button class="qb" data-qb="nx" aria-label="${t("اگلی آیت", "Next ayah")}">${ICON.next}</button>
        <button class="qlabel grow" data-qb="rc"><b>${it.bism ? "بِسْمِ اللّٰهِ" : esc(`${LANG === "en" ? (it.sen || t("سورۃ ", "Surah ") + (it.s || "")) : (it.sname || "سورۃ " + N(it.s || ""))} · ${t("آیت", "Ayah")} ${N(it.a || "")}`)}</b><span>${esc(sub)} ▾</span></button>
        <button class="qb" data-qb="x" aria-label="${t("بند کریں", "Close")}">✕</button></div>`;
    }
  };
  window.__ntAudioEvt = (st) => { try { player.onNative(typeof st === "string" ? JSON.parse(st) : st); } catch (e) {} };

  /* APK: the recitation runs on by itself (even with the screen off). When the screen is on again,
     the mushaf turns to the page being recited. */
  let following = false;
  async function followPage() {
    if (!player.native || route.name !== "mushaf" || following || document.visibilityState === "hidden") return;
    const it = player.cur(); if (!it || !it.g || document.querySelector(`[data-g="${it.g}"]`)) return;
    following = true;
    try {
      const pg = await pageOfAyah(it.g);
      if (pg && route.name === "mushaf" && route.params.page !== pg) go("mushaf", { page: pg }, false);
    } catch (e) {} finally { following = false; }
  }
  async function pageOfAyah(g) {
    for (const list of pageCache.values()) { const f = list.find((x) => x.g === g); if (f) return f.page; }
    const off = await offlineRecord(C.QURAN_AR_EDITION);
    if (off) { const f = off.ayahs.find((x) => x[0] === g); if (f) return f[5]; }
    const j = await getJSON(`${C.QURAN_API}/ayah/${g}`);
    return j && j.data ? j.data.page : 0;
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && player.native) { const st = nativeCall("audioState"); if (st) window.__ntAudioEvt(st); followPage(); } });

  /* "Choose reciter" button — on the Quran home, the mushaf and the surah screens */
  const reciterName = () => (LANG === "en" ? reciter().en : reciter().ur);
  function reciterBtnHTML(cls = "btn block") {
    return `<button class="${cls} rcbtn" data-rcbtn type="button">🎙 ${t("قاری منتخب کریں", "Choose reciter")}: <b data-rcname>${esc(reciterName())}</b> ▾</button>`;
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-rcbtn]")) { e.preventDefault(); reciterSheet(); } });
  function reciterSheet() {
    const cur = reciter().id;
    const sh = openSheet(`<h2>${t("قاری منتخب کریں", "Choose reciter")}</h2>
      <div class="list">${RECITERS.map((r) => `<button class="li" data-rc="${r.id}" aria-pressed="${r.id === cur}"><span class="grow"><b>${esc(LANG === "en" ? r.en : r.ur)}</b><span class="ltr">${esc(r.en)}</span></span>${r.id === cur ? `<span style="color:var(--gold)">✓</span>` : ""}</button>`).join("")}</div>
      <p class="small muted" style="margin:0">${t("تلاوت مفت انٹرنیٹ سے چلتی ہے (cdn.islamic.network)، کوئی فیس نہیں۔ موبائل ڈیٹا تقریباً ۱ MB فی منٹ۔", "Recitation streams free from cdn.islamic.network — no fee. Uses about 1 MB of mobile data per minute.")}</p>
      <button class="btn ghost" data-close>${t("بند کریں", "Close")}</button>`);
    sh.querySelectorAll("[data-rc]").forEach((b) => b.onclick = () => {
      store.set("quran.reciter", b.dataset.rc); closeSheet();
      document.querySelectorAll("[data-rcname]").forEach((x) => (x.textContent = reciterName()));
      restartPlayer();
      toast(t("قاری: ", "Reciter: ") + reciterName());
    });
  }
  /* after changing the reciter or translation voice: carry on from the same ayah with the new choice */
  function restartPlayer() {
    if (!player.active()) return;
    if (!player.native) { player.play(); return; }
    const it = player.cur(); if (!it) return;
    const endG = player.ns.endG || 6236;
    player.start([{ g: it.g, s: it.s, a: it.a }], 0, null, endG);
  }
  /* queue for a list of ayahs; a Bismillah clip (Al-Fatiha 1) is played before every surah start except 1 and 9 */
  function makeQueue(ayahs) {
    const q = [];
    for (const x of ayahs) {
      if (x.a === 1 && x.s !== 1 && x.s !== 9) q.push({ bism: true, s: x.s, a: 0, g: 1, sname: x.sname, sen: x.sen, page: x.page });
      q.push({ g: x.g, s: x.s, a: x.a, sname: x.sname, sen: x.sen, page: x.page });
    }
    return q;
  }
  function qIndexOf(q, g) { const i = q.findIndex((x) => !x.bism && x.g === g); if (i < 0) return 0; return i > 0 && q[i - 1].bism ? i - 1 : i; }

  /* ---------- Quran home: surahs, paras, continue reading, offline copy ---------- */
  async function screenQuran() {
    const tab = store.get("quran.tab", "surah");
    view().innerHTML = topbar(t("قرآن پاک", "Quran Pak")) + `<div class="view" id="qv">
      <div id="qCont">${continueHTML()}</div>
      ${reciterBtnHTML()}
      <button class="btn block" id="qTafseer">${ICON.book} ${t("تفسیر — احسن البیان / ابن کثیر", "Tafseer — Ahsan-ul-Bayan / Ibn-e-Kaseer")}</button>
      <div class="seg seg3" role="group" aria-label="${t("قرآن کیسے کھولیں", "How to open the Quran")}">
        <button data-qtab="surah" aria-pressed="${tab === "surah"}">${t("سورتیں", "Surahs")}</button>
        <button data-qtab="para" aria-pressed="${tab === "para"}">${t("پارے", "Paras")}</button>
        <button data-qtab="mushaf" aria-pressed="false">${t("مصحف (صفحہ وار)", "Mushaf (pages)")}</button>
      </div>
      <div id="qTab"></div>
      <div id="qOff"></div>
      <p class="small muted">${quranCredit()}</p>
    </div>`;
    $("#qTafseer").onclick = () => { const l = store.get("quran.tafseerLast", { s: 1, a: 1 }); tafseerSheet(l.s, l.a); };
    const redrawCont = () => { $("#qCont").innerHTML = continueHTML(); wireContinue($("#qCont"), redrawCont); };
    wireContinue($("#qCont"), redrawCont);
    document.querySelectorAll("[data-qtab]").forEach((b) => b.onclick = () => {
      if (b.dataset.qtab === "mushaf") { go("mushaf", { page: (store.get("quran.last", null) || { page: 1 }).page }); return; }
      store.set("quran.tab", b.dataset.qtab); screenQuran();
    });
    drawOffline();
    if (tab === "para") return drawParas();
    return drawSurahs();
  }
  function drawParas() {
    $("#qTab").innerHTML = `<p class="small muted" style="margin:0">${t("پارہ چنیں — مصحف کے صفحات کی طرح عربی متن کھلے گا۔ کسی آیت کو دبا کر تلاوت سنیں یا «یہاں تک پڑھا» کا نشان لگائیں۔", "Choose a Para — the Arabic text opens page by page like a printed mushaf. Tap any ayah to listen or to mark where you stopped.")}</p>
      <div class="paras">${JUZ_NAME.map((nm, i) => `<button class="para" data-juz="${i + 1}"><span class="pn">${N(i + 1)}</span><span class="pa">${nm}</span><small>${t("صفحہ ", "Page ")}${N(JUZ_PAGE[i])}</small></button>`).join("")}</div>`;
    $("#qTab").querySelectorAll("[data-juz]").forEach((b) => b.onclick = () => go("mushaf", { page: JUZ_PAGE[+b.dataset.juz - 1] }));
  }
  async function drawSurahs() {
    $("#qTab").innerHTML = `
      <div class="row"><input id="qFilter" class="input grow" placeholder="${t("سورت کا نام یا نمبر", "Surah name or number")}"></div>
      <form id="qSearch" class="card" style="display:flex;flex-direction:column;gap:8px">
        <label for="qKw" class="small muted">${t("قرآن میں تلاش کریں", "Search the Quran")}</label>
        <div class="row"><input id="qKw" class="input grow" placeholder="${t("مثلاً: صبر، رحمت", "In Urdu or Arabic, e.g. صبر")}"><button class="btn gold" type="submit">${ICON.search} ${t("تلاش", "Search")}</button></div>
        <div class="chips" role="group" aria-label="${t("تلاش کہاں", "Search in")}">
          <button type="button" class="chip" data-qs="ur" aria-pressed="true">${t("اردو ترجمے میں", "Urdu translation")}</button>
          <button type="button" class="chip" data-qs="ar" aria-pressed="false">${t("عربی متن میں", "Arabic text")}</button>
        </div>
      </form>
      <div id="qResults"></div>
      <div id="qList"><div class="spinner"></div></div>`;
    let qs = "ur";
    document.querySelectorAll("[data-qs]").forEach((b) => b.onclick = () => {
      qs = b.dataset.qs; document.querySelectorAll("[data-qs]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    });
    const none = (kw) => `<div class="empty">${t(`«${esc(kw)}» کے لیے کوئی نتیجہ نہیں ملا۔`, `No results for “${esc(kw)}”.`)}</div>`;
    $("#qSearch").onsubmit = async (e) => {
      e.preventDefault();
      const kw = $("#qKw").value.trim(); if (!kw) return;
      const box = $("#qResults"); box.innerHTML = `<div class="spinner"></div>`;
      try {
        const ed = qs === "ur" ? C.QURAN_UR_EDITION : "quran-simple-clean";
        const j = await getJSON(`${C.QURAN_API}/search/${encodeURIComponent(kw)}/all/${ed}`);
        const m = (j.data && j.data.matches) || [];
        if (!m.length) { box.innerHTML = none(kw); return; }
        box.innerHTML = `<p class="small muted">${t(`${N(m.length)} نتائج${m.length > 60 ? " (پہلے ۶۰ دکھائے جا رہے ہیں)" : ""}`, `${m.length} results${m.length > 60 ? " (showing the first 60)" : ""}`)}</p><div class="list">${m.slice(0, 60).map((x) => `
          <button class="li" data-open="${x.surah.number}:${x.numberInSurah}">
            <span class="no">${x.surah.number}</span>
            <span class="grow"><b>${esc(LANG === "en" ? x.surah.englishName : x.surah.name)} · ${t("آیت", "Ayah")} ${N(x.numberInSurah)}</b><span ${U}>${esc(x.text.slice(0, 140))}${x.text.length > 140 ? "…" : ""}</span></span>
          </button>`).join("")}</div>`;
        box.querySelectorAll("[data-open]").forEach((b) => b.onclick = () => { const [s, a] = b.dataset.open.split(":"); go("surah", { n: +s, ayah: +a }); });
      } catch (err) {
        box.innerHTML = (err.message || "").includes("404") ? none(kw) : netErrorHTML(() => $("#qSearch").requestSubmit());
      }
    };
    try {
      const list = await loadSurahList();
      if (!$("#qList")) return;
      const draw = (f) => {
        const q = f.trim().toLowerCase();
        const items = list.filter((s) => !q || String(s.n) === q || s.en.toLowerCase().includes(q) || s.ar.includes(f.trim()));
        $("#qList").innerHTML = `<div class="list">${items.map((s) => `
          <button class="li" data-surah="${s.n}">
            <span class="no">${s.n}</span>
            <span class="grow"><b class="ltr" style="text-align:start">${esc(s.en)}</b><span>${N(s.ayahs)} ${t("آیات", "ayahs")} · ${s.type === "Meccan" ? t("مکی", "Makki") : t("مدنی", "Madani")}</span></span>
            <span class="arname">${esc(s.ar)}</span>
          </button>`).join("")}</div>`;
        $("#qList").querySelectorAll("[data-surah]").forEach((b) => b.onclick = () => go("surah", { n: +b.dataset.surah }));
      };
      draw("");
      $("#qFilter").oninput = (e) => draw(e.target.value);
    } catch (e) {
      if ($("#qList")) $("#qList").innerHTML = netErrorHTML(() => screenQuran());
    }
  }
  function drawOffline() {
    const box = $("#qOff"); if (!box) return;
    const f = store.get("quran.offline", {});
    const have = f[C.QURAN_AR_EDITION] && f[C.QURAN_UR_EDITION];
    box.innerHTML = `<div class="card small" style="display:flex;flex-direction:column;gap:8px">
      <b style="color:var(--gold)">${t("انٹرنیٹ کے بغیر قرآن", "Quran without internet")}</b>
      ${have ? `<span>✓ ${t(`پورا قرآن (عربی + اردو ترجمہ) اس فون میں محفوظ ہے — ${esc(fmtDate(f[C.QURAN_AR_EDITION]))}۔ اب سورتیں اور پارے انٹرنیٹ کے بغیر کھلیں گے۔ (تلاوت کی آواز کے لیے انٹرنیٹ پھر بھی چاہیے۔)`, `The whole Quran (Arabic + Urdu) is saved on this phone — ${esc(fmtDate(f[C.QURAN_AR_EDITION]))}. Surahs and Paras now open without internet. (Recitation audio still needs internet.)`)}</span>
        <button class="btn ghost" id="offDel" style="min-height:36px">${t("محفوظ نسخہ ہٹائیں", "Remove saved copy")}</button>`
      : `<span>${t("ایک بار ڈاؤن لوڈ کریں (تقریباً ۵–۸ MB)، پھر پورا قرآن اور اردو ترجمہ بغیر انٹرنیٹ کے پڑھیں۔", "Download once (about 5–8 MB), then read the whole Quran and Urdu translation without internet.")}</span>
        <button class="btn gold" id="offGet">${ICON.download} ${t("پورا قرآن فون میں محفوظ کریں", "Save the whole Quran on this phone")}</button>`}
    </div>`;
    const g = $("#offGet");
    if (g) g.onclick = async () => {
      g.disabled = true;
      try {
        await downloadQuranOffline((i) => { g.innerHTML = `<span class="spinner" style="width:18px;height:18px;margin:0;border-width:2px"></span> ${i === 0 ? t("عربی متن…", "Arabic text…") : i === 1 ? t("اردو ترجمہ…", "Urdu translation…") : t("مکمل", "Done")}`; });
        toast(t("پورا قرآن محفوظ ہو گیا", "The whole Quran is saved")); drawOffline();
      } catch (e) {
        g.disabled = false; g.innerHTML = `${ICON.download} ${t("دوبارہ کوشش کریں", "Try again")}`;
        toast(t("ڈاؤن لوڈ نہیں ہو سکا — انٹرنیٹ چیک کریں", "Download failed — check the internet"));
      }
    };
    const d = $("#offDel");
    if (d) d.onclick = () => confirmBox({ title: t("محفوظ قرآن ہٹائیں؟", "Remove the saved Quran?"), body: t("فون سے آف لائن نسخہ ہٹ جائے گا؛ انٹرنیٹ ہو تو قرآن پہلے کی طرح کھلتا رہے گا۔", "The offline copy is removed; with internet the Quran still opens as before."), ok: t("ہٹائیں", "Remove"), danger: true,
      async onOk() { for (const ed of [C.QURAN_AR_EDITION, C.QURAN_UR_EDITION]) { try { await idb.del("q:" + ed); } catch (e) {} delete offRec[ed]; delete offPages[ed]; } store.del("quran.offline"); pageCache.clear(); drawOffline(); } });
  }

  /* ---------- Mushaf reader (page by page, like the printed 604-page Quran) ---------- */
  function screenMushaf(params) {
    const p = Math.min(604, Math.max(1, Math.round(+params.page || (store.get("quran.last", null) || { page: 1 }).page || 1)));
    route.params = { ...params, page: p };
    const showTr = !!store.get("quran.tr", false);
    view().innerHTML = topbar(`${paraLabel(juzOfPage(p))} · ${t("صفحہ", "Page")} ${N(p)}`, { right: `<button class="iconbtn" id="mMark" aria-label="${t("یہاں تک پڑھا — نشان", "Mark where you stopped")}">${ICON.bookmark}</button>` }) + `
      <div class="view mview" id="mv">
        <div class="mtools">
          <button class="chip" id="mPlay">${ICON.play} ${t("اس صفحے کی تلاوت", "Recite this page")}</button>
          <button class="chip" id="mTr" aria-pressed="${showTr}">${t("اردو ترجمہ", "Urdu translation")}</button>
          <button class="chip" id="mJump">${t("پارہ / صفحہ بدلیں", "Para / page")}</button>
          ${reciterBtnHTML("chip")}
        </div>
        <article class="mpage ${showTr ? "withtr" : ""}" id="mpage" aria-live="polite"><div class="spinner"></div></article>
        <div class="mpager">
          <button class="btn grow" data-pg="${p + 1}" ${p >= 604 ? "disabled" : ""}>${t("← اگلا صفحہ", "Next page →")}</button>
          <span class="pgno">${N(p)} / ${N(604)}</span>
          <button class="btn grow" data-pg="${p - 1}" ${p <= 1 ? "disabled" : ""}>${t("پچھلا صفحہ →", "← Previous page")}</button>
        </div>
        <p class="small muted" style="text-align:center;margin:0">${t("صفحہ بدلنے کے لیے دائیں/بائیں سوائپ کریں · کسی آیت کو دبائیں: سنیں، نشان لگائیں، محفوظ یا شیئر کریں", "Swipe to turn the page · Tap an ayah to listen, mark, save or share")}</p>
        <p class="small muted">${quranCredit()}</p>
      </div>`;
    store.set("quran.last", { page: p, at: Date.now() });
    const turn = (to) => { if (to < 1 || to > 604) return; go("mushaf", { page: to }, false); };
    document.querySelectorAll("[data-pg]").forEach((b) => b.onclick = () => turn(+b.dataset.pg));
    $("#mTr").onclick = () => { store.set("quran.tr", !showTr); screenMushaf({ page: p, hl: params.hl }); };
    $("#mJump").onclick = () => jumpSheet(p);
    // swipe: Arabic books open right-to-left, so a swipe towards the right shows the next page
    let sx = 0, sy = 0;
    const mv = $("#mv");
    mv.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    mv.addEventListener("touchend", (e) => {
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) turn(dx > 0 ? p + 1 : p - 1);
    }, { passive: true });
    drawMushafPage(p, showTr, params);
  }
  async function drawMushafPage(p, showTr, params) {
    const box = $("#mpage");
    let ar, ur = null;
    try {
      [ar, ur] = await Promise.all([loadPage(p, C.QURAN_AR_EDITION), showTr ? loadPage(p, C.QURAN_UR_EDITION).catch(() => null) : null]);
    } catch (e) { if (box) box.innerHTML = netErrorHTML(() => drawMushafPage(p, showTr, params)); return; }
    if (route.name !== "mushaf" || route.params.page !== p || !$("#mpage")) return;
    const urMap = new Map((ur || []).map((x) => [x.g, x.text]));
    const marks = getMarks();
    const markedG = new Set(marks.map((m) => m.g).filter(Boolean));
    const names = [...new Set(ar.map((x) => x.sname))];
    let html = `<header class="mhead"><span>${esc(names.join(" · "))}</span><span>${paraLabel(ar[0] ? ar[0].juz : juzOfPage(p))}</span></header><div class="mtext">`;
    for (const x of ar) {
      if (x.a === 1) {
        html += `</div><div class="sframe"><span>${esc(x.sname)}</span></div>`;
        if (x.s !== 1 && x.s !== 9) html += `<div class="mbism" data-bism="${x.s}">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>`;
        html += `<div class="mtext">`;
      }
      const text = (x.a === 1 && x.s !== 1 && x.s !== 9) ? x.text.replace(BISMILLAH_RE, "") : x.text;
      const cls = `ay${markedG.has(x.g) ? " marked" : ""}${params.hl === x.g ? " hl" : ""}`;
      const end = `<span class="aend">﴿${AR_DIGITS(x.a)}﴾</span>${x.sajda ? `<span class="sajda" title="${t("سجدۂ تلاوت", "Prostration")}">۩</span>` : ""}`;
      if (showTr) html += `<div class="tray"><span class="${cls}" data-g="${x.g}" tabindex="0" role="button">${esc(text)} ${end}</span><div class="ur" ${U}>${esc(urMap.get(x.g) || "")}</div></div>`;
      else html += `<span class="${cls}" data-g="${x.g}" tabindex="0" role="button">${esc(text)}</span> ${end} `;
    }
    html += `</div><footer class="mfoot">${N(p)}</footer>`;
    box.innerHTML = html.replace(/<div class="mtext"><\/div>/g, "");
    box.querySelectorAll("[data-g]").forEach((el) => {
      el.onclick = () => ayahMenu(ar.find((x) => x.g === +el.dataset.g), ar, p);
      el.onkeydown = (e) => { if (e.key === "Enter") el.click(); };
    });
    $("#mPlay").onclick = () => startPageRecitation(p, ar, 0);
    $("#mMark").onclick = () => { const x = ar[ar.length - 1]; markSheet({ mode: "mushaf", page: p, juz: x.juz, s: x.s, a: x.a, g: x.g, sname: x.sname, sen: x.sen }); };
    if (params.hl) { const el = box.querySelector(`[data-g="${params.hl}"]`); if (el) setTimeout(() => el.scrollIntoView({ block: "center" }), 60); }
    if (params.autoplay) { delete route.params.autoplay; startPageRecitation(p, ar, 0); }
    else if (player.active()) { const c = player.cur(); if (c) player.mark(c); player.bar(); }
  }
  function startPageRecitation(p, ar, fromG) {
    const q = makeQueue(ar);
    player.start(q, fromG ? qIndexOf(q, fromG) : 0, () => {
      if (route.name === "mushaf" && route.params.page === p && p < 604) go("mushaf", { page: p + 1, autoplay: true }, false);
    }, 6236, () => { if (p < 604) loadPage(p + 1, C.QURAN_AR_EDITION).catch(() => {}); });
  }
  function jumpSheet(p) {
    const sh = openSheet(`<h2>${t("پارہ یا صفحہ منتخب کریں", "Choose a Para or page")}</h2>
      <form class="row" id="pgForm"><label for="pgIn" class="small">${t("صفحہ نمبر (۱ تا ۶۰۴)", "Page number (1–604)")}</label>
        <input id="pgIn" class="input grow" type="number" min="1" max="604" inputmode="numeric" value="${p}" style="max-width:120px"><button class="btn gold" type="submit">${t("کھولیں", "Open")}</button></form>
      <div class="paras small-paras">${JUZ_NAME.map((nm, i) => `<button class="para" data-jz="${i + 1}" ${juzOfPage(p) === i + 1 ? 'aria-current="true"' : ""}><span class="pn">${N(i + 1)}</span><span class="pa">${nm}</span></button>`).join("")}</div>
      <button class="btn ghost" data-close>${t("بند کریں", "Close")}</button>`);
    sh.querySelector("#pgForm").onsubmit = (e) => { e.preventDefault(); const v = +sh.querySelector("#pgIn").value; if (v >= 1 && v <= 604) { closeSheet(); go("mushaf", { page: v }, false); } else toast(t("۱ سے ۶۰۴ تک صفحہ لکھیں", "Enter a page from 1 to 604")); };
    sh.querySelectorAll("[data-jz]").forEach((b) => b.onclick = () => { closeSheet(); go("mushaf", { page: JUZ_PAGE[+b.dataset.jz - 1] }, false); });
  }
  async function ayahMenu(x, ar, p) {
    if (!x) return;
    const it0 = { key: `${x.s}:${x.a}`, s: x.s, a: x.a, sname: x.sname, sen: x.sen, ar: (x.a === 1 && x.s !== 1 && x.s !== 9) ? x.text.replace(BISMILLAH_RE, "") : x.text, ur: "" };
    const on = store.get("bm.ayah", []).some((b) => b.key === it0.key);
    const sh = openSheet(`<h2>${esc(ayahRef(it0))}</h2>
      <div class="ar quran" style="font-size:22px;max-height:30vh;overflow:auto">${esc(it0.ar)}</div>
      <button class="btn gold block" data-am="play">${ICON.play} ${t("یہاں سے تلاوت سنیں", "Listen from here")}</button>
      <button class="btn green block" data-am="mark">${ICON.bookmarkFill} ${t("یہاں تک پڑھا — نشان لگائیں", "I stopped here — mark it")}</button>
      <div class="row">
        <button class="btn grow" data-am="save">${on ? ICON.bookmarkFill + " " + t("محفوظ ہے", "Saved") : ICON.bookmark + " " + t("آیت محفوظ کریں", "Save ayah")}</button>
        <button class="btn grow" data-am="share">${ICON.share} ${t("شیئر", "Share")}</button>
      </div>
      <button class="btn block" data-am="tf">${ICON.book} ${t("تفسیر پڑھیں", "Read tafseer")}</button>
      <button class="btn block" data-am="tr">${ICON.book} ${t("ترجمے کے ساتھ سورت میں کھولیں", "Open in the surah with translation")}</button>
      <button class="btn ghost" data-close>${t("بند کریں", "Close")}</button>`);
    sh.querySelector('[data-am="tf"]').onclick = () => tafseerSheet(x.s, x.a);
    const withUr = async () => { try { const u = await loadPage(p, C.QURAN_UR_EDITION); const f = u.find((y) => y.g === x.g); return { ...it0, ur: f ? f.text : "" }; } catch (e) { return it0; } };
    sh.querySelector('[data-am="play"]').onclick = () => { closeSheet(); startPageRecitation(p, ar, x.g); };
    sh.querySelector('[data-am="mark"]').onclick = () => { closeSheet(); markSheet({ mode: "mushaf", page: p, juz: x.juz, s: x.s, a: x.a, g: x.g, sname: x.sname, sen: x.sen }); };
    sh.querySelector('[data-am="tr"]').onclick = () => { closeSheet(); go("surah", { n: x.s, ayah: x.a }); };
    sh.querySelector('[data-am="save"]').onclick = async () => {
      const it = await withUr();
      let list = store.get("bm.ayah", []); const has = list.some((b) => b.key === it.key);
      list = has ? list.filter((b) => b.key !== it.key) : [{ ...it, savedAt: Date.now() }, ...list];
      store.set("bm.ayah", list); closeSheet(); toast(has ? t("ہٹا دیا گیا", "Removed") : t("آیت محفوظ ہو گئی", "Ayah saved"));
    };
    sh.querySelector('[data-am="share"]').onclick = async () => { const it = await withUr(); closeSheet(); shareSheet({ kind: "ayah", ar: it.ar, ur: it.ur, ref: ayahRef(it), text: ayahText(it) }); };
  }

  /* ---------- Surah with translation (ayah cards) ---------- */
  const BISMILLAH_RE = /^﻿?بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ\s*/;
  const ayahRef = (it) => t(`سورۃ ${it.sen} (${N(it.s)}) : آیت ${N(it.a)}`, `Surah ${it.sen} (${it.s}) : Ayah ${it.a}`);
  async function surahData(n) {
    const [oa, ou] = await Promise.all([offlineSurah(n, C.QURAN_AR_EDITION), offlineSurah(n, C.QURAN_UR_EDITION)]);
    if (oa && ou) return [oa, ou];
    const j = await getJSON(`${C.QURAN_API}/surah/${n}/editions/${C.QURAN_AR_EDITION},${C.QURAN_UR_EDITION}`);
    return j.data;
  }
  async function screenSurah({ n, ayah }) {
    view().innerHTML = topbar(t("سورت ", "Surah ") + N(n)) + `<div class="view" id="sv"><div class="spinner"></div></div>`;
    try {
      const [ar, ur] = await surahData(n);
      if (route.name !== "surah" || !$("#sv")) return;
      $(".topbar h1").textContent = (LANG === "en" ? ar.englishName : ar.name) + " (" + N(n) + ")";
      const bms = store.get("bm.ayah", []);
      const markedG = new Set(getMarks().map((m) => m.g).filter(Boolean));
      const showBism = n !== 1 && n !== 9;
      const getAyah = (no) => ({
        key: `${n}:${no}`, s: n, a: +no, sname: ar.name, sen: ar.englishName,
        ar: (no == 1 && showBism) ? ar.ayahs[no - 1].text.replace(BISMILLAH_RE, "") : ar.ayahs[no - 1].text,
        ur: ur.ayahs[no - 1] ? ur.ayahs[no - 1].text : ""
      });
      const qAyahs = ar.ayahs.map((a) => ({ g: a.number, s: n, a: a.numberInSurah, page: a.page, juz: a.juz, sname: ar.name, sen: ar.englishName }));
      const cards = ar.ayahs.map((a) => {
        const it = getAyah(a.numberInSurah);
        const on = bms.some((b) => b.key === it.key);
        return `<article class="rcard" id="a${a.numberInSurah}">
          <div class="head"><span class="badge">${a.numberInSurah}</span><span class="title">${esc(LANG === "en" ? ar.englishName : ar.name)} · ${t("آیت", "Ayah")} ${N(a.numberInSurah)}</span></div>
          <div class="ar quran ay ${markedG.has(a.number) ? "marked" : ""}" data-g="${a.number}">${esc(it.ar)}</div>
          <div class="ur" ${U}>${esc(it.ur)}</div>
          <div class="actions">
            <span class="ref">${esc(ayahRef(it))}</span>
            <button class="rbtn" data-pl="${a.numberInSurah}">${ICON.play} ${t("سنیں", "Listen")}</button>
            <button class="rbtn" data-tf="${a.numberInSurah}">${ICON.book} ${t("تفسیر", "Tafseer")}</button>
            <button class="rbtn" data-mk2="${a.numberInSurah}">${ICON.bookmarkFill} ${t("یہاں تک پڑھا", "Stopped here")}</button>
            <button class="rbtn ${on ? "on" : ""}" data-bm="${a.numberInSurah}">${on ? ICON.bookmarkFill + " " + t("محفوظ", "Saved") : ICON.bookmark + " " + t("محفوظ کریں", "Save")}</button>
            <button class="rbtn" data-cp="${a.numberInSurah}">${ICON.copy} ${t("کاپی", "Copy")}</button>
            <button class="rbtn" data-sh="${a.numberInSurah}">${ICON.share} ${t("شیئر", "Share")}</button>
          </div>
        </article>`;
      }).join("");
      $("#sv").innerHTML = `
        <div class="row">
          <button class="btn gold grow" id="sPlay">${ICON.play} ${t("پوری سورت کی تلاوت سنیں", "Listen to the whole surah")}</button>
          ${ar.ayahs[0] && ar.ayahs[0].page ? `<button class="btn grow" id="sMushaf">${ICON.book} ${t("مصحف میں پڑھیں", "Read in mushaf")}</button>` : ""}
        </div>
        ${reciterBtnHTML()}
        <div class="row card" style="padding:10px 12px">
          <label for="jump" class="small muted">${t("آیت نمبر پر جائیں", "Go to ayah")}</label>
          <input id="jump" class="input grow" type="number" min="1" max="${ar.numberOfAyahs}" inputmode="numeric" style="max-width:110px">
          <button class="btn" id="jumpGo">${t("جائیں", "Go")}</button>
          <span class="grow"></span>
          ${n > 1 ? `<button class="btn ghost" data-sur="${n - 1}">${t("پچھلی", "Previous")}</button>` : ""}
          ${n < 114 ? `<button class="btn ghost" data-sur="${n + 1}">${t("اگلی", "Next")}</button>` : ""}
        </div>
        ${showBism ? `<div class="ar quran" data-bism="${n}" style="color:var(--gold-soft)">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>` : ""}
        ${cards}
        <p class="small muted">${quranCredit()}</p>`;
      const sv = $("#sv");
      const startAt = (no) => { const q = makeQueue(qAyahs); player.start(q, no > 1 ? qIndexOf(q, qAyahs[no - 1].g) : 0); };
      $("#sPlay").onclick = () => startAt(1);
      if ($("#sMushaf")) $("#sMushaf").onclick = () => go("mushaf", { page: ar.ayahs[0].page });
      sv.querySelectorAll("[data-pl]").forEach((b) => b.onclick = () => startAt(+b.dataset.pl));
      sv.querySelectorAll("[data-tf]").forEach((b) => b.onclick = () => tafseerSheet(n, +b.dataset.tf));
      sv.querySelectorAll("[data-mk2]").forEach((b) => b.onclick = () => {
        const x = qAyahs[+b.dataset.mk2 - 1];
        markSheet({ mode: "surah", page: x.page, juz: x.juz || juzOfPage(x.page || 1), s: n, a: x.a, g: x.g, sname: ar.name, sen: ar.englishName });
      });
      sv.querySelectorAll("[data-sur]").forEach((b) => b.onclick = () => { player.stop(); go("surah", { n: +b.dataset.sur }, false); });
      $("#jumpGo").onclick = () => { const v = +$("#jump").value; const el = document.getElementById("a" + v); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); else toast(t("درست آیت نمبر لکھیں", "Enter a valid ayah number")); };
      sv.querySelectorAll("[data-bm]").forEach((b) => b.onclick = () => {
        const it = getAyah(b.dataset.bm);
        let list = store.get("bm.ayah", []);
        const has = list.some((x) => x.key === it.key);
        list = has ? list.filter((x) => x.key !== it.key) : [{ ...it, savedAt: Date.now() }, ...list];
        store.set("bm.ayah", list);
        b.classList.toggle("on", !has); b.innerHTML = !has ? ICON.bookmarkFill + " " + t("محفوظ", "Saved") : ICON.bookmark + " " + t("محفوظ کریں", "Save");
        toast(has ? t("ہٹا دیا گیا", "Removed") : t("آیت محفوظ ہو گئی", "Ayah saved"));
      });
      sv.querySelectorAll("[data-cp]").forEach((b) => b.onclick = () => copyText(ayahText(getAyah(b.dataset.cp))));
      sv.querySelectorAll("[data-sh]").forEach((b) => b.onclick = () => {
        const it = getAyah(b.dataset.sh);
        shareSheet({ kind: "ayah", ar: it.ar, ur: it.ur, ref: ayahRef(it), text: ayahText(it) });
      });
      if (player.active()) { const c = player.cur(); if (c) player.mark(c); player.bar(); }
      if (ayah) setTimeout(() => { const el = document.getElementById("a" + ayah); if (el) el.scrollIntoView({ block: "start" }); }, 50);
    } catch (e) {
      if ($("#sv")) $("#sv").innerHTML = netErrorHTML(() => screenSurah({ n, ayah }));
    }
  }
  function ayahText(it) { return `${it.ar}\n\n${it.ur}\n\n(${ayahRef(it)})${shareTail()}`; }

  /* ---------- Tafseer (v1.2.9): Ahsan-ul-Bayan + Ibn-e-Kaseer ----------
     The text files live on our own website (folder tafseer/, made once by tools/prepare-tafseer.py
     from QuranEnc.com and quran.com, unchanged). Each file is fetched only when needed and the
     service worker keeps it, so a surah read once opens again without internet. */
  const AYAH_COUNT = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
  const TF_BASE = "tafseer/";
  const TF_BOOKS = [
    { id: "ahsan", ur: "احسن البیان", en: "Ahsan-ul-Bayan" },
    { id: "ibnkaseer", ur: "ابن کثیر", en: "Ibn-e-Kaseer" }
  ];
  const tfBook = () => (TF_BOOKS.some((b) => b.id === store.get("quran.tafseer", "ahsan")) ? store.get("quran.tafseer", "ahsan") : "ahsan");
  let tfIndexP = null;
  const tfFileP = new Map();
  function tfIndex() {
    if (!tfIndexP) tfIndexP = fetch(TF_BASE + "index.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .catch((e) => { tfIndexP = null; throw e; });
    return tfIndexP;
  }
  async function tfSurah(book, s) {
    const idx = await tfIndex();
    const f = idx[book].files.find((x) => s >= x[0] && s <= x[1]);
    if (!f) throw new Error("no file");
    const url = `${TF_BASE}${f[2]}?v=${f[3]}`; // the ?v= fingerprint lets the phone keep it for good
    if (!tfFileP.has(url)) tfFileP.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .catch((e) => { tfFileP.delete(url); throw e; }));
    return (await tfFileP.get(url))[String(s)];
  }
  /* Ibn-e-Kaseer often explains several ayahs in one passage: return [first, last] ayah of that passage */
  function tfRange(m, a) {
    let lo = a, hi = a;
    while (lo > 1 && m[lo - 2] === m[a - 1]) lo--;
    while (hi < m.length && m[hi] === m[a - 1]) hi++;
    return [lo, hi];
  }
  /* Show the published text as it is; only line breaks and the footnote numbers [1] are styled */
  function tfNotesHTML(s) {
    return esc(s).split(/\n+/).filter((p) => p.trim()).map((p) => `<p>${p.replace(/\[(\d+)\]/g, '<sup class="fn">$1</sup>')}</p>`).join("");
  }
  function tfMarkedHTML(s) { return esc(s).replace(/\[(\d+)\]/g, '<sup class="fn">$1</sup>'); }
  function tfIbnHTML(s) {
    // Ibn-e-Kaseer passages start with a short heading followed by ٭٭
    const i = s.indexOf("٭٭");
    if (i > 0 && i < 140) return `<p class="tf-h">${esc(s.slice(0, i).trim())}</p><p>${esc(s.slice(i + 2).trim())}</p>`;
    return `<p>${esc(s)}</p>`;
  }
  function tafseerCredit(book, idx) {
    if (book === "ahsan") {
      const v = idx && idx.ahsan ? idx.ahsan.version : "";
      return t(`تفسیر احسن البیان — حافظ صلاح الدین یوسف رحمہ اللہ · ترجمہ: مولانا محمد جوناگڑھی رحمہ اللہ · شاہ فہد قرآن کمپلیکس کا اردو نسخہ · ذریعہ: QuranEnc.com (ورژن ${v}) — متن میں کوئی تبدیلی نہیں کی گئی`,
        `Tafseer Ahsan-ul-Bayan — Hafiz Salahuddin Yusuf · Translation: Maulana Muhammad Junagarhi · King Fahd Complex Urdu edition · Source: QuranEnc.com (version ${v}) — text unchanged`);
    }
    return t("تفسیر ابن کثیر — امام ابن کثیر رحمہ اللہ · اردو ترجمہ: مولانا محمد جوناگڑھی رحمہ اللہ · ذریعہ: quran.com — متن میں کوئی تبدیلی نہیں کی گئی",
      "Tafseer Ibn-e-Kaseer — Imam Ibn Kathir · Urdu translation: Maulana Muhammad Junagarhi · Source: quran.com — text unchanged");
  }
  /* Bottom sheet: Arabic ayah, translation, then the chosen tafseer. Opening it never stops the recitation. */
  async function tafseerSheet(s, a) {
    s = Math.min(114, Math.max(1, Math.round(+s || 1)));
    a = Math.min(AYAH_COUNT[s - 1], Math.max(1, Math.round(+a || 1)));
    const book = tfBook();
    store.set("quran.tafseerLast", { s, a });
    const sh = openSheet(`<h2 id="tfTitle">${t("تفسیر", "Tafseer")} · ${t(`سورت ${N(s)} : آیت ${N(a)}`, `Surah ${s} : Ayah ${a}`)}</h2>
      <div class="seg seg2" role="group" aria-label="${t("تفسیر منتخب کریں", "Choose a tafseer")}">
        ${TF_BOOKS.map((b) => `<button data-tfb="${b.id}" aria-pressed="${b.id === book}">${t("تفسیر ", "")}${LANG === "en" ? b.en : b.ur}</button>`).join("")}
      </div>
      <div id="tfBody" class="tf-card"><div class="spinner"></div></div>
      <div class="row tf-nav">
        <button class="btn grow" id="tfPrev">${t("پچھلی آیت", "Previous ayah")}</button>
        <button class="btn grow" id="tfNext">${t("اگلی آیت", "Next ayah")}</button>
      </div>
      <form class="row card tf-find" id="tfFind">
        <label class="small muted" for="tfS">${t("سورت", "Surah")}</label>
        <input id="tfS" class="input" type="number" min="1" max="114" inputmode="numeric" value="${s}">
        <label class="small muted" for="tfA">${t("آیت", "Ayah")}</label>
        <input id="tfA" class="input" type="number" min="1" max="286" inputmode="numeric" value="${a}">
        <button class="btn gold" type="submit">${t("کھولیں", "Open")}</button>
      </form>
      <button class="btn ghost" data-close>${t("بند کریں", "Close")}</button>`);
    sh.querySelectorAll("[data-tfb]").forEach((b) => b.onclick = () => { store.set("quran.tafseer", b.dataset.tfb); tafseerSheet(s, a); });
    sh.querySelector("#tfFind").onsubmit = (e) => {
      e.preventDefault();
      const ns = +sh.querySelector("#tfS").value, na = +sh.querySelector("#tfA").value;
      if (!(ns >= 1 && ns <= 114)) return toast(t("سورت نمبر ۱ سے ۱۱۴ تک لکھیں", "Enter a surah number from 1 to 114"));
      if (!(na >= 1 && na <= AYAH_COUNT[ns - 1])) return toast(t(`اس سورت میں ${N(AYAH_COUNT[ns - 1])} آیات ہیں`, `This surah has ${AYAH_COUNT[ns - 1]} ayahs`));
      tafseerSheet(ns, na);
    };
    let range = [a, a];
    const prev = () => { const p = range[0] - 1; return p >= 1 ? [s, p] : s > 1 ? [s - 1, AYAH_COUNT[s - 2]] : null; };
    const next = () => { const x = range[1] + 1; return x <= AYAH_COUNT[s - 1] ? [s, x] : s < 114 ? [s + 1, 1] : null; };
    const wireNav = () => {
      const p = prev(), n = next();
      const bp = sh.querySelector("#tfPrev"), bn = sh.querySelector("#tfNext");
      bp.disabled = !p; bn.disabled = !n;
      bp.onclick = () => p && tafseerSheet(p[0], p[1]);
      bn.onclick = () => n && tafseerSheet(n[0], n[1]);
    };
    wireNav();
    const body = sh.querySelector("#tfBody");
    // Arabic + the app's own Junagarhi translation (saved copy or alquran.cloud); the tafseer itself comes from our own files
    const [quran, tf, idx] = await Promise.all([
      surahData(s).catch(() => null),
      tfSurah(book, s).catch(() => null),
      tfIndex().catch(() => null)
    ]);
    if (!sh.isConnected) return;
    if (!tf) {
      body.innerHTML = `<div class="notice"><b>${t("تفسیر لوڈ نہیں ہو سکی۔", "Couldn't load the tafseer.")}</b><br>${t("انٹرنیٹ کنکشن چیک کریں۔ جو سورت ایک بار کھل جائے، اس کی تفسیر بعد میں بغیر انٹرنیٹ کے بھی کھلتی ہے۔", "Check your internet connection. A surah opened once also opens later without internet.")}
        <div style="margin-top:8px"><button class="btn" id="tfRetry">${t("دوبارہ کوشش کریں", "Try again")}</button></div></div>`;
      body.querySelector("#tfRetry").onclick = () => tafseerSheet(s, a);
      return;
    }
    const arA = quran && quran[0] ? quran[0] : null, urA = quran && quran[1] ? quran[1] : null;
    const sname = arA ? (LANG === "en" ? arA.englishName : arA.name) : "";
    const arOf = (no) => { if (!arA || !arA.ayahs[no - 1]) return ""; const x = arA.ayahs[no - 1].text; return no === 1 && s !== 1 && s !== 9 ? x.replace(BISMILLAH_RE, "") : x; };
    let html = "";
    if (book === "ahsan") {
      const [trMarked, notes] = tf[a - 1];
      html = `${arA ? `<div class="ar quran">${esc(arOf(a))}</div>` : ""}
        <div class="ur tf-tr" ${U}>${tfMarkedHTML(trMarked)}</div>
        <div class="tf-label">${t("تفسیر احسن البیان", "Tafseer Ahsan-ul-Bayan")}</div>
        <div class="tf-text" ${U}>${notes.trim() ? tfNotesHTML(notes) : `<p class="muted-ink">${t("اس آیت پر احسن البیان میں کوئی حاشیہ نہیں۔", "Ahsan-ul-Bayan has no note on this ayah.")}</p>`}</div>`;
    } else {
      range = tfRange(tf.m, a);
      const [lo, hi] = range;
      const ayahs = [];
      for (let no = lo; no <= hi; no++) ayahs.push(no);
      html = `${lo !== hi ? `<div class="tf-range">${t(`یہ تفسیر آیت ${N(lo)} تا ${N(hi)} کی ایک ساتھ ہے`, `This passage explains ayahs ${lo}–${hi} together`)}</div>` : ""}
        ${ayahs.map((no) => `${arA ? `<div class="ar quran">${esc(arOf(no))} <span class="tf-no">﴿${N(no)}﴾</span></div>` : ""}
          ${urA && urA.ayahs[no - 1] ? `<div class="ur tf-tr" ${U}>${esc(urA.ayahs[no - 1].text)}</div>` : ""}`).join("")}
        <div class="tf-label">${t("تفسیر ابن کثیر", "Tafseer Ibn-e-Kaseer")}</div>
        <div class="tf-text" ${U}>${tfIbnHTML(tf.p[tf.m[a - 1]])}</div>`;
      sh.querySelector("#tfTitle").innerHTML = `${t("تفسیر", "Tafseer")} · ${esc(sname)} ${lo !== hi ? t(`آیات ${N(lo)}–${N(hi)}`, `Ayahs ${lo}–${hi}`) : t(`آیت ${N(a)}`, `Ayah ${a}`)}`;
    }
    if (book === "ahsan" && sname) sh.querySelector("#tfTitle").innerHTML = `${t("تفسیر", "Tafseer")} · ${esc(sname)} ${t(`آیت ${N(a)}`, `Ayah ${a}`)}`;
    if (!arA) html = `<p class="small muted-ink">${t("عربی متن کے لیے انٹرنیٹ چاہیے (یا «پورا قرآن فون میں محفوظ کریں»)۔", "The Arabic text needs internet (or “Save the whole Quran on this phone”).")}</p>` + html;
    body.innerHTML = html + `<p class="tf-credit">${esc(tafseerCredit(book, idx))}</p>`;
    wireNav();
    sh.scrollTop = 0;
  }
  function shareTail() {
    return `\n\n— ${C.appNameUr} | ${C.appName}` +
      (C.SITE_URL ? `\n📲 ${t("ایپ کھولیں / ڈاؤن لوڈ کریں", "Open / download the app")}:\n${C.SITE_URL}` : "") +
      (C.APP_DOWNLOAD_URL ? `\n📥 ${t("اینڈرائیڈ ایپ (APK)", "Android app (APK)")}:\n${C.APP_DOWNLOAD_URL}` : "");
  }

  /* ================= NAMAZ KA TAREEQA (v1.3.0) =================
     Book «نمازِ نبوی ﷺ» (Darussalam, jadeed edition) shown as its own scanned pages — nothing retyped.
     Page images live on our own website (folder namaz/, made by tools/prepare-namaz.py): 8 pages per
     file, fetched only when needed; the service worker keeps every file once opened (works offline).
     Table of contents (as printed): src/namaz-data.js. Book page = image number + 1. */
  const NB = typeof NAMAZ_BOOK !== "undefined" ? NAMAZ_BOOK : null;
  const NZ_BASE = "namaz/";
  let nzIndexP = null;
  const nzFileP = new Map(), nzUrl = new Map();
  function nzIndex() {
    if (!nzIndexP) nzIndexP = fetch(NZ_BASE + "index.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .catch((e) => { nzIndexP = null; throw e; });
    return nzIndexP;
  }
  const nzClamp = (bp) => Math.min(NB.lastBookPage, Math.max(NB.firstBookPage, Math.round(+bp || NB.firstBookPage)));
  async function nzPageUrl(bp) {
    const img = bp - NB.offset;
    if (nzUrl.has(img)) return nzUrl.get(img);
    const idx = await nzIndex();
    const [fi, off, len] = idx.pages[img - 1];
    const [name, v] = idx.files[fi];
    const key = `${name}?v=${v}`;
    let p = nzFileP.get(key);
    if (!p) p = fetch(NZ_BASE + key).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); })
      .catch((e) => { nzFileP.delete(key); throw e; });
    nzFileP.delete(key); nzFileP.set(key, p); // most recently used last
    while (nzFileP.size > 3) nzFileP.delete(nzFileP.keys().next().value);
    const buf = await p;
    const url = URL.createObjectURL(new Blob([buf.slice(off, off + len)], { type: "image/webp" }));
    nzUrl.set(img, url);
    if (nzUrl.size > 30) for (const [k, u] of nzUrl) if (Math.abs(k - img) > 10) { URL.revokeObjectURL(u); nzUrl.delete(k); }
    return url;
  }
  /* chapter (main heading) and topic that a book page belongs to */
  function nzWhere(bp) {
    let ch = null, tp = null;
    for (const x of NB.toc) { if (x[1] > bp) break; if (x[2] === 0) { ch = x; tp = null; } else tp = x; }
    return { ch, tp };
  }
  const nzNorm = (s) => String(s).replace(/[ً-ٰٟ۪-ۭ‌‍«»()،:؟?.\-]/g, "").replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[ةه]/g, "ہ").replace(/ۂ/g, "ہ").replace(/ۓ/g, "ے").replace(/أ|إ|آ/g, "ا").replace(/\s+/g, " ").trim();

  function screenNamaz() {
    if (!NB) { view().innerHTML = topbar(t("نماز کا طریقہ", "How to Pray")) + `<div class="view"><div class="notice">${t("کتاب دستیاب نہیں۔", "Book not available.")}</div></div>`; return; }
    const last = store.get("namaz.last", null);
    const lw = last ? nzWhere(last.bp) : null;
    view().innerHTML = topbar(t("نماز کا طریقہ", "How to Pray")) + `<div class="view" id="nzHome">
      <div class="card nz-book" ${U}>
        <span class="nz-ic">${ICON.mosque}</span>
        <div><b class="nz-title">${NB.title}</b><div class="nz-sub">${NB.sub}</div>
        <div class="small muted nz-credit">${esc(NB.credit)}</div></div>
      </div>
      ${last ? `<button class="resume qresume" id="nzCont"><span class="iconbtn" aria-hidden="true">${ICON.book}</span><span class="t"><b>${t("جاری رکھیں", "Continue")} — ${t("صفحہ", "page")} ${N(last.bp)}</b><span ${U}>${esc(lw && lw.ch ? lw.ch[0] : "")}</span></span></button>` : ""}
      <div class="row">
        <button class="btn gold grow" id="nzStart">${ICON.book} ${t("کتاب شروع سے پڑھیں", "Read from the start")}</button>
      </div>
      <form class="row card nz-find" id="nzPgForm">
        <label for="nzPg" class="small muted">${t(`صفحہ نمبر (${N(NB.firstBookPage)} تا ${N(NB.lastBookPage)})`, `Page (${NB.firstBookPage}–${NB.lastBookPage})`)}</label>
        <input id="nzPg" class="input" type="number" inputmode="numeric" min="${NB.firstBookPage}" max="${NB.lastBookPage}" style="max-width:110px">
        <button class="btn" type="submit">${t("کھولیں", "Open")}</button>
      </form>
      <div class="section-label">${t("فہرستِ مضامین — کسی بھی مضمون کو دبائیں، کتاب اسی صفحے پر کھلے گی", "Contents — tap any topic to open the book at that page")}</div>
      <input id="nzQ" class="input" type="search" placeholder="${t("مضمون تلاش کریں — مثلاً وضو، رفع الیدین، وتر", "Search a topic, e.g. وضو، رفع الیدین، وتر")}" ${U}>
      <div class="nz-toc" id="nzToc" ${U}></div>
    </div>`;
    const draw = (q) => {
      const nq = nzNorm(q || "");
      let ch = null;
      const rows = [];
      for (const [title, bp, lvl] of NB.toc) {
        if (lvl === 0) ch = title;
        if (nq && !nzNorm(title).includes(nq) && !(lvl === 1 && nzNorm(ch).includes(nq))) continue;
        rows.push(`<button class="nz-row ${lvl === 0 ? "ch" : "tp"}" data-bp="${bp}"><span class="nz-t">${esc(title)}${nq && lvl === 1 ? `<small>${esc(ch)}</small>` : ""}</span><span class="nz-p">${N(bp)}</span></button>`);
      }
      $("#nzToc").innerHTML = rows.join("") || `<div class="empty">${t("کوئی مضمون نہیں ملا", "No topic found")}</div>`;
      $("#nzToc").querySelectorAll("[data-bp]").forEach((b) => b.onclick = () => go("namazpage", { bp: +b.dataset.bp }));
    };
    draw("");
    $("#nzQ").oninput = (e) => draw(e.target.value);
    $("#nzStart").onclick = () => go("namazpage", { bp: NB.firstBookPage });
    if ($("#nzCont")) $("#nzCont").onclick = () => go("namazpage", { bp: last.bp });
    $("#nzPgForm").onsubmit = (e) => {
      e.preventDefault();
      const v = +$("#nzPg").value;
      if (v >= NB.firstBookPage && v <= NB.lastBookPage) go("namazpage", { bp: v });
      else toast(t(`${N(NB.firstBookPage)} سے ${N(NB.lastBookPage)} تک صفحہ لکھیں`, `Enter a page from ${NB.firstBookPage} to ${NB.lastBookPage}`));
    };
  }

  function screenNamazPage(params) {
    if (!NB) return screenNamaz();
    // app reopened on this screen (no page given): continue from the last page read
    const bp = nzClamp(params.bp || (store.get("namaz.last", null) || {}).bp);
    route.params = { ...params, bp };
    store.set("namaz.last", { bp, at: Date.now() });
    const w = nzWhere(bp);
    const zoom = !!store.get("namaz.zoom", false);
    const first = NB.firstBookPage, lastP = NB.lastBookPage;
    const pageLabel = bp - NB.offset <= 4 ? t("ابتدائی صفحات", "Front pages") : `${t("صفحہ", "Page")} ${N(bp)}`;
    view().innerHTML = topbar(`${t("نمازِ نبوی", "Namaz-e-Nabawi")} · ${pageLabel}`, { right: `<button class="iconbtn" id="nzTocBtn" aria-label="${t("فہرست", "Contents")}">${ICON.scroll}</button>` }) + `
      <div class="view mview nzview" id="nzv">
        <div class="nz-where" ${U}>${w.ch ? `<b>${esc(w.ch[0])}</b>` : ""}${w.tp ? ` <span>› ${esc(w.tp[0])}</span>` : ""}</div>
        <div class="mtools">
          <button class="chip" id="nzToc2">${ICON.scroll} ${t("فہرست", "Contents")}</button>
          <button class="chip" id="nzJump">${t("صفحہ بدلیں", "Go to page")}</button>
          <button class="chip" id="nzZoom" aria-pressed="${zoom}">${t("بڑا کریں", "Zoom")}</button>
        </div>
        <div class="nz-pagebox ${zoom ? "zoom" : ""}" id="nzBox"><div class="spinner"></div></div>
        <div class="mpager">
          <button class="btn grow" data-nzp="${bp + 1}" ${bp >= lastP ? "disabled" : ""}>${t("← اگلا صفحہ", "Next page →")}</button>
          <span class="pgno">${N(bp)} / ${N(lastP)}</span>
          <button class="btn grow" data-nzp="${bp - 1}" ${bp <= first ? "disabled" : ""}>${t("پچھلا صفحہ →", "← Previous page")}</button>
        </div>
        <p class="small muted" style="text-align:center;margin:0">${t("صفحہ بدلنے کے لیے دائیں/بائیں سوائپ کریں · «بڑا کریں» سے حروف بڑے ہو جاتے ہیں", "Swipe to turn the page · “Zoom” makes the letters bigger")}</p>
        <p class="small muted" ${U}>${esc(NB.credit)}</p>
      </div>`;
    const turn = (to) => { if (to < first || to > lastP) return; go("namazpage", { bp: to }, false); };
    document.querySelectorAll("[data-nzp]").forEach((b) => b.onclick = () => turn(+b.dataset.nzp));
    const toToc = () => { if (historyStack.length && historyStack[historyStack.length - 1].name === "namaz") back(); else go("namaz", {}); };
    $("#nzTocBtn").onclick = toToc; $("#nzToc2").onclick = toToc;
    $("#nzZoom").onclick = () => { const z = !store.get("namaz.zoom", false); store.set("namaz.zoom", z); $("#nzBox").classList.toggle("zoom", z); $("#nzZoom").setAttribute("aria-pressed", String(z)); };
    $("#nzJump").onclick = () => {
      const sh = openSheet(`<h2>${t("صفحہ نمبر لکھیں", "Enter a page number")}</h2>
        <form class="row" id="nzJf"><input id="nzJi" class="input grow" type="number" inputmode="numeric" min="${first}" max="${lastP}" value="${bp}" style="max-width:130px"><button class="btn gold" type="submit">${t("کھولیں", "Open")}</button></form>
        <button class="btn ghost" data-close>${t("بند کریں", "Close")}</button>`);
      sh.querySelector("#nzJf").onsubmit = (e) => { e.preventDefault(); const v = +sh.querySelector("#nzJi").value; if (v >= first && v <= lastP) { closeSheet(); turn(v); } else toast(t(`${N(first)} سے ${N(lastP)} تک صفحہ لکھیں`, `Enter a page from ${first} to ${lastP}`)); };
    };
    let sx = 0, sy = 0;
    const box = $("#nzv");
    box.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    box.addEventListener("touchend", (e) => {
      if ($("#nzBox") && $("#nzBox").classList.contains("zoom")) return; // zoomed: swipe scrolls the page instead
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) turn(dx > 0 ? bp + 1 : bp - 1);
    }, { passive: true });
    drawNamazPage(bp);
  }
  async function drawNamazPage(bp) {
    const boxEl = $("#nzBox");
    try {
      const idx = await nzIndex();
      const h = idx.pages[bp - NB.offset - 1][3];
      if (boxEl.isConnected) boxEl.style.aspectRatio = `${idx.width} / ${h}`;
      const url = await nzPageUrl(bp);
      if (route.name !== "namazpage" || route.params.bp !== bp || !boxEl.isConnected) return;
      boxEl.innerHTML = `<img id="nzImg" src="${url}" alt="${esc(t(`نمازِ نبوی، صفحہ ${N(bp)}`, `Namaz-e-Nabawi, page ${bp}`))}" decoding="async">`;
      // get the next and previous pages ready so turning is instant
      [bp + 1, bp - 1].filter((x) => x >= NB.firstBookPage && x <= NB.lastBookPage).forEach((x) => nzPageUrl(x).catch(() => {}));
    } catch (e) {
      if (!boxEl.isConnected) return;
      boxEl.style.aspectRatio = "";
      boxEl.innerHTML = `<div class="notice"><b>${t("صفحہ لوڈ نہیں ہو سکا۔", "Couldn't load the page.")}</b><br>${t("انٹرنیٹ کنکشن چیک کریں۔ جو صفحے ایک بار کھل جائیں، وہ بعد میں بغیر انٹرنیٹ کے بھی کھلتے ہیں۔", "Check your internet connection. Pages opened once also open later without internet.")}
        <div style="margin-top:8px"><button class="btn" id="nzRetry">${t("دوبارہ کوشش کریں", "Try again")}</button></div></div>`;
      $("#nzRetry").onclick = () => { boxEl.innerHTML = '<div class="spinner"></div>'; drawNamazPage(bp); };
    }
  }

  /* ================= HADITH ================= */
  const BOOKS = [
    { id: "bukhari", ur: "صحیح البخاری", en: "Sahih al-Bukhari", std: true },
    { id: "muslim", ur: "صحیح مسلم", en: "Sahih Muslim" },
    { id: "abudawud", ur: "سنن ابو داؤد", en: "Sunan Abu Dawud" },
    { id: "tirmidhi", ur: "جامع الترمذی", en: "Jami at-Tirmidhi" },
    { id: "nasai", ur: "سنن النسائی", en: "Sunan an-Nasa'i" },
    { id: "ibnmajah", ur: "سنن ابن ماجہ", en: "Sunan Ibn Majah" },
    { id: "malik", ur: "مؤطا امام مالک", en: "Muwatta Malik" }
  ];
  const bookOf = (id) => BOOKS.find((b) => b.id === id) || BOOKS[0];
  const bookName = (id) => (LANG === "en" ? bookOf(id).en : bookOf(id).ur);
  function hadithRef(h) {
    const b = bookOf(h.book);
    let s = t(`${b.ur} — حدیث نمبر ${h.n}`, `${b.en} — Hadith ${h.n}`);
    if (!b.std && h.arabicnumber && String(h.arabicnumber) !== String(h.n)) s += t(` (عربی نسخہ نمبر ${h.arabicnumber})`, ` (Arabic edition no. ${h.arabicnumber})`);
    return s;
  }
  function mergeHadith(book, araList, urdList) {
    const umap = new Map((urdList || []).map((h) => [h.hadithnumber, h]));
    return (araList || []).map((h) => {
      const u = umap.get(h.hadithnumber);
      return {
        book, n: h.hadithnumber, arabicnumber: h.arabicnumber,
        ar: (h.text || "").trim(), ur: u && u.text ? u.text.trim() : "",
        grades: (h.grades && h.grades.length ? h.grades : (u && u.grades) || [])
      };
    }).filter((h) => h.ar || h.ur);
  }
  function hadithCardHTML(h, i) {
    const key = `${h.book}:${h.n}`;
    const on = store.get("bm.hadith", []).some((x) => x.key === key);
    const grades = (h.grades || []).filter((g) => g && g.grade).slice(0, 3);
    return `<article class="rcard">
      <div class="head"><span class="badge">${h.n}</span><span class="title">${esc(bookName(h.book))}</span></div>
      ${h.ar ? `<div class="ar" style="font-size:22px">${esc(h.ar)}</div>` : `<div class="verify">${t("اس حدیث کا عربی متن اس ماخذ میں دستیاب نہیں۔", "The Arabic text of this hadith isn't available in this source.")}</div>`}
      ${h.ur ? `<div class="ur" ${U}>${esc(h.ur)}</div>` : `<div class="verify">${t("اس حدیث کا اردو ترجمہ اس ماخذ میں دستیاب نہیں۔", "The Urdu translation of this hadith isn't available in this source.")}</div>`}
      <div class="actions">
        <span class="ref">${esc(hadithRef(h))}</span>
        ${grades.map((g) => `<span class="ref ltr">${esc(g.name)}: ${esc(g.grade)}</span>`).join("")}
      </div>
      <div class="actions">
        <button class="rbtn ${on ? "on" : ""}" data-hbm="${i}">${on ? ICON.bookmarkFill + " " + t("محفوظ", "Saved") : ICON.bookmark + " " + t("محفوظ کریں", "Save")}</button>
        <button class="rbtn" data-hcp="${i}">${ICON.copy} ${t("کاپی", "Copy")}</button>
        <button class="rbtn" data-hsh="${i}">${ICON.share} ${t("تصویر / شیئر", "Image / Share")}</button>
      </div>
    </article>`;
  }
  function toggleHadithBm(h) {
    const key = `${h.book}:${h.n}`;
    let bm = store.get("bm.hadith", []); const has = bm.some((x) => x.key === key);
    bm = has ? bm.filter((x) => x.key !== key) : [{ key, ...h, savedAt: Date.now() }, ...bm];
    store.set("bm.hadith", bm);
    toast(has ? t("ہٹا دیا گیا", "Removed") : t("حدیث محفوظ ہو گئی", "Hadith saved"));
    return !has;
  }
  function wireHadithCards(root, list) {
    root.querySelectorAll("[data-hbm]").forEach((b) => b.onclick = () => {
      const on = toggleHadithBm(list[+b.dataset.hbm]);
      b.classList.toggle("on", on); b.innerHTML = on ? ICON.bookmarkFill + " " + t("محفوظ", "Saved") : ICON.bookmark + " " + t("محفوظ کریں", "Save");
    });
    root.querySelectorAll("[data-hcp]").forEach((b) => b.onclick = () => copyText(hadithText(list[+b.dataset.hcp])));
    root.querySelectorAll("[data-hsh]").forEach((b) => b.onclick = () => {
      const h = list[+b.dataset.hsh];
      shareSheet({ kind: "hadith", ar: h.ar, ur: h.ur, ref: hadithRef(h), text: hadithText(h) });
    });
  }
  const passOnLine = () => t("«بَلِّغُوْا عَنِّيْ وَلَوْ اٰيَةً» — اسے آگے شیئر کریں، سب تک پہنچائیں۔", "“Convey from me, even if it is one verse” (Bukhari 3461) — please pass it on.");
  function hadithText(h, passOn) {
    const pass = passOn ? "\n\n" + passOnLine() : "";
    return `${h.ar}\n\n${h.ur || ""}\n\n(${hadithRef(h)})${pass}${shareTail()}`;
  }

  let hadithInfo = null;
  async function screenHadith(params) {
    const book = params.book || store.get("hadithBook", "bukhari");
    store.set("hadithBook", book);
    view().innerHTML = topbar(t("حدیث تلاش", "Hadith Search")) + `<div class="view">
      <div class="chips" role="group" aria-label="${t("کتاب منتخب کریں", "Choose a book")}">${BOOKS.map((b) => `<button class="chip" data-book="${b.id}" aria-pressed="${b.id === book}">${esc(bookName(b.id))}</button>`).join("")}</div>
      <form id="hNum" class="card row" style="padding:10px 12px">
        <label for="hNo" class="small muted">${t("حدیث نمبر", "Hadith number")}</label>
        <input id="hNo" class="input grow" type="number" min="1" inputmode="numeric" placeholder="${t("مثلاً 13", "e.g. 13")}" style="max-width:130px">
        <button class="btn gold" type="submit">${t("کھولیں", "Open")}</button>
      </form>
      <form id="hSearch" class="card" style="display:flex;flex-direction:column;gap:8px">
        <label for="hKw" class="small muted">${t(`${esc(bookOf(book).ur)} میں لفظ سے تلاش (عربی یا اردو)`, `Search ${esc(bookOf(book).en)} by word (Arabic or Urdu)`)}</label>
        <div class="row"><input id="hKw" class="input grow" placeholder="${t("مثلاً: نیت، صبر، الجار", "e.g. نیت، صبر، الجار")}"><button class="btn gold" type="submit">${ICON.search} ${t("تلاش", "Search")}</button></div>
        <p class="small muted" style="margin:0">${t("پہلی تلاش پر پوری کتاب (چند MB) ایک بار ڈاؤن لوڈ ہوتی ہے، پھر تلاش فون پر ہی ہوتی ہے۔", "The first search downloads the whole book once (a few MB); after that, searching happens on your phone.")}</p>
      </form>
      <div id="hOut"></div>
      <div id="hSections"></div>
      <div class="notice">${t("<b>اردو ترجمہ:</b> اس مفت ماخذ میں احادیث کے مترجم کا نام درج نہیں۔<br>ماخذ: fawazahmed0/hadith-api (مفت، jsDelivr CDN)۔ صحیح البخاری کے نمبر معیاری ہیں؛ باقی کتب میں نمبر اس ماخذ کی ترتیب کے مطابق ہیں، اس لیے عربی نسخے کا نمبر بھی ساتھ دکھایا جاتا ہے۔",
        "<b>Urdu translation:</b> this free source does not name the hadith translator.<br>Source: fawazahmed0/hadith-api (free, jsDelivr CDN). Sahih al-Bukhari uses standard numbers; other books follow this source's own order, so the Arabic edition number is shown as well.")}</div>
    </div>`;
    document.querySelectorAll("[data-book]").forEach((b) => b.onclick = () => go("hadith", { book: b.dataset.book }, false));
    const notFound = () => `<div class="empty">${t("یہ حدیث نمبر اس کتاب میں نہیں ملا۔", "This hadith number wasn't found in this book.")}</div>`;
    $("#hNum").onsubmit = async (e) => {
      e.preventDefault();
      const n = +$("#hNo").value; if (!n) return;
      const out = $("#hOut"); out.innerHTML = `<div class="spinner"></div>`;
      try {
        const [a, u] = await Promise.all([
          getJSON(`${C.HADITH_API}/editions/ara-${book}/${n}.json`),
          getJSON(`${C.HADITH_API}/editions/urd-${book}/${n}.json`).catch(() => null)
        ]);
        const list = mergeHadith(book, a.hadiths, u && u.hadiths);
        if (!list.length) { out.innerHTML = notFound(); return; }
        out.innerHTML = list.map(hadithCardHTML).join("") +
          `<div class="row"><button class="btn grow" data-step="-1">${t("پچھلی حدیث", "Previous hadith")}</button><button class="btn grow" data-step="1">${t("اگلی حدیث", "Next hadith")}</button></div>`;
        wireHadithCards(out, list);
        out.querySelectorAll("[data-step]").forEach((b) => b.onclick = () => { $("#hNo").value = Math.max(1, n + +b.dataset.step); $("#hNum").requestSubmit(); });
      } catch (err) {
        out.innerHTML = String(err.message).includes("404") ? notFound() : netErrorHTML(() => $("#hNum").requestSubmit());
      }
    };
    $("#hSearch").onsubmit = async (e) => {
      e.preventDefault();
      const kw = $("#hKw").value.trim(); if (kw.length < 2) { toast(t("کم از کم دو حروف لکھیں", "Type at least two letters")); return; }
      const out = $("#hOut"); out.innerHTML = `<div class="spinner"></div><p class="small muted" style="text-align:center">${t("کتاب لوڈ ہو رہی ہے…", "Loading the book…")}</p>`;
      try {
        const all = await loadWholeBook(book);
        const nk = normAr(kw);
        const hits = all.filter((h) => normAr(h.ar).includes(nk) || (h.ur && normAr(h.ur).includes(nk)));
        if (!hits.length) { out.innerHTML = `<div class="empty">${t(`«${esc(kw)}» کے لیے کوئی حدیث نہیں ملی۔`, `No hadith found for “${esc(kw)}”.`)}</div>`; return; }
        const shown = hits.slice(0, 40);
        out.innerHTML = `<p class="small muted">${t(`${N(hits.length)} احادیث ملیں${hits.length > 40 ? " — پہلی ۴۰ دکھائی جا رہی ہیں، لفظ مزید واضح کریں" : ""}`, `${hits.length} hadith found${hits.length > 40 ? " — showing the first 40; try a more specific word" : ""}`)}</p>` + shown.map(hadithCardHTML).join("");
        wireHadithCards(out, shown);
      } catch (err) { out.innerHTML = netErrorHTML(() => $("#hSearch").requestSubmit()); }
    };
    const box = $("#hSections");
    try {
      if (!hadithInfo) hadithInfo = await getJSON(`${C.HADITH_API}/info.json`);
      const meta = hadithInfo[book] && hadithInfo[book].metadata;
      const secs = meta && meta.sections ? Object.entries(meta.sections).filter(([k, v]) => k !== "0" && v) : [];
      const det = (meta && meta.section_details) || {};
      if (secs.length) {
        box.innerHTML = `<p class="section-label">${t("ابواب (کتب)", "Chapters")} — ${esc(bookOf(book).en)}</p><div class="list">${secs.map(([k, v]) => {
          const d = det[k] || {};
          return `<button class="li" data-sec="${k}"><span class="no">${k}</span><span class="grow"><b class="ltr" style="text-align:start">${esc(v)}</b><span>${d.hadithnumber_first ? t(`احادیث ${d.hadithnumber_first} تا ${d.hadithnumber_last}`, `Hadith ${d.hadithnumber_first}–${d.hadithnumber_last}`) : ""}</span></span></button>`;
        }).join("")}</div>`;
        box.querySelectorAll("[data-sec]").forEach((b) => b.onclick = () => go("hsection", { book, sec: b.dataset.sec, name: meta.sections[b.dataset.sec] }));
      }
    } catch (e) { box.innerHTML = ""; }
  }
  async function screenHSection({ book, sec, name }) {
    const head = `<p class="ltr small muted" style="text-align:start;margin:0">${esc(name || "")}</p>`;
    view().innerHTML = topbar(esc(bookName(book))) + `<div class="view" id="hs">${head}<div class="spinner"></div></div>`;
    try {
      const [a, u] = await Promise.all([
        getJSON(`${C.HADITH_API}/editions/ara-${book}/sections/${sec}.json`),
        getJSON(`${C.HADITH_API}/editions/urd-${book}/sections/${sec}.json`).catch(() => null)
      ]);
      const list = mergeHadith(book, a.hadiths, u && u.hadiths);
      $("#hs").innerHTML = head + (list.length ? list.map(hadithCardHTML).join("") : `<div class="empty">${t("اس باب میں کوئی حدیث نہیں ملی۔", "No hadith in this chapter.")}</div>`);
      wireHadithCards($("#hs"), list);
    } catch (e) { $("#hs").innerHTML = netErrorHTML(() => screenHSection({ book, sec, name })); }
  }
  const bookCache = {};
  async function loadWholeBook(book) {
    if (bookCache[book]) return bookCache[book];
    const [a, u] = await Promise.all([
      getJSON(`${C.HADITH_API}/editions/ara-${book}.min.json`),
      getJSON(`${C.HADITH_API}/editions/urd-${book}.min.json`).catch(() => null)
    ]);
    bookCache[book] = mergeHadith(book, a.hadiths, u && u.hadiths);
    return bookCache[book];
  }
  function normAr(s) {
    return String(s || "")
      .replace(/[ً-ٰٟۖ-ۭـ]/g, "")
      .replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ی").replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/ة/g, "ہ").replace(/ه/g, "ہ")
      .toLowerCase();
  }

  /* ================= DAILY HADITH ================= */
  function dailyPick(d = new Date()) {
    const list = C.DAILY_HADITH;
    return list[((dayNumber(d) % list.length) + list.length) % list.length];
  }
  async function screenDaily() {
    const today = localDayKey();
    view().innerHTML = topbar(t("روزانہ حدیث", "Daily Hadith")) + `<div class="view" id="dv"><div class="spinner"></div></div>`;
    const cache = store.get("daily", {});
    let entry = cache[today], stale = false;
    if (!entry) {
      const pick = dailyPick();
      try {
        const [a, u] = await Promise.all([
          getJSON(`${C.HADITH_API}/editions/ara-${pick.book}/${pick.n}.json`),
          getJSON(`${C.HADITH_API}/editions/urd-${pick.book}/${pick.n}.json`).catch(() => null)
        ]);
        const h = mergeHadith(pick.book, a.hadiths, u && u.hadiths)[0];
        if (!h) throw new Error("empty");
        entry = { ...h, date: today };
        const keys = Object.keys(cache).sort().slice(-6);
        const next = {}; keys.forEach((k) => (next[k] = cache[k])); next[today] = entry;
        store.set("daily", next);
      } catch (e) {
        const keys = Object.keys(cache).sort();
        if (keys.length) { entry = cache[keys[keys.length - 1]]; stale = true; }
        else { $("#dv").innerHTML = netErrorHTML(() => screenDaily()); return; }
      }
    }
    const h = entry;
    const key = `${h.book}:${h.n}`;
    const on = store.get("bm.hadith", []).some((x) => x.key === key);
    $("#dv").innerHTML = `
      <section class="daily-frame" style="background-image:url('${HERO_IMG}')">
        <div class="in">
          <div class="label">${t("آج کی حدیث", "Hadith of the Day")}</div>
          <div class="date">${esc(fmtDate(Date.now()))} · <button class="hijri-btn" data-hijri>${esc(hijri())} ▾</button></div>
          ${stale ? `<div class="notice">${t(`انٹرنیٹ دستیاب نہیں — ${esc(h.date)} کی محفوظ حدیث دکھائی جا رہی ہے۔`, `No internet — showing the saved hadith from ${esc(h.date)}.`)}</div>` : ""}
          <article class="rcard">
            <div class="ar" style="font-size:22px">${esc(h.ar)}</div>
            ${h.ur ? `<div class="ur" ${U}>${esc(h.ur)}</div>` : `<div class="verify">${t("اردو ترجمہ اس ماخذ میں دستیاب نہیں۔", "The Urdu translation isn't available in this source.")}</div>`}
            <div class="actions"><span class="ref">${esc(hadithRef(h))}</span></div>
          </article>
        </div>
      </section>
      <section class="share-any">
        <p class="ar" style="margin:0;font-size:21px;color:var(--gold-soft);text-align:center">بَلِّغُوْا عَنِّيْ وَلَوْ اٰيَةً</p>
        <p class="small" ${U} style="margin:0;text-align:center">«میری طرف سے (لوگوں تک) پہنچا دو، خواہ ایک آیت ہی ہو» <span class="muted">(البخاری: 3461)</span></p>
        <button class="btn gold block" id="dAny">${ICON.share} ${t("سب کے ساتھ شیئر کریں", "Share with anyone")}${LANG === "en" ? "" : ` <small class="ltr" style="font-size:12px;opacity:.75">(Share with anyone)</small>`}</button>
        <p class="small muted" style="margin:0;text-align:center">${t("واٹس ایپ، فیس بک، میسج، ای میل — جس ایپ سے چاہیں، گھر والوں اور دوستوں کو بھیجیں۔", "WhatsApp, Facebook, SMS, email — send it to family and friends with any app.")}</p>
      </section>
      <div class="row">
        <button class="btn wa grow" id="dWa">${ICON.wa} ${t("واٹس ایپ پر شیئر", "Share on WhatsApp")}</button>
        <button class="btn grow" id="dImg">${ICON.image} ${t("تصویر بنائیں", "Make image")}</button>
      </div>
      <div class="row">
        <button class="btn grow ${on ? "keep-on" : ""}" id="dSave">${on ? ICON.bookmarkFill + " " + t("محفوظ ہے", "Saved") : ICON.bookmark + " " + t("محفوظ کریں", "Save")}</button>
        <button class="btn grow" id="dCopy">${ICON.copy} ${t("متن کاپی", "Copy text")}</button>
      </div>
      <p class="small muted">${t("روزانہ حدیث صحیح البخاری کی منتخب احادیث میں سے ہر دن بدلتی ہے اور پورا دن ایک ہی رہتی ہے۔ متن: fawazahmed0/hadith-api (اردو مترجم کا نام ماخذ میں درج نہیں)۔ اردو متن میں سند (راویوں کا سلسلہ) بھی شامل ہو سکتی ہے۔",
        "The daily hadith changes each day from a selection of Sahih al-Bukhari and stays the same all day. Text: fawazahmed0/hadith-api (the source does not name the Urdu translator). The Urdu text may include the chain of narrators.")}</p>`;
    const payload = { kind: "hadith", ar: h.ar, ur: h.ur, ref: hadithRef(h), text: fullDateLine(new Date(), "\n") + "\n\n" + hadithText(h, true), note: passOnLine(), title: t("آج کی حدیث", "Hadith of the Day"), date: dateParts() };
    $("#dAny").onclick = () => shareAny(payload);
    $("#dWa").onclick = () => shareWhatsApp(payload);
    $("#dImg").onclick = () => shareSheet(payload);
    $("#dCopy").onclick = () => copyText(payload.text);
    $("#dSave").onclick = () => { toggleHadithBm(h); screenDaily(); };
  }

  /* ================= share card (canvas) ================= */
  async function ensureFonts() {
    if (!document.fonts || !document.fonts.load) return;
    try {
      await Promise.all([
        document.fonts.load('40px "Amiri"'), document.fonts.load('40px "Amiri Quran"'),
        document.fonts.load('30px "Gulzar"'), document.fonts.load('30px "Noto Nastaliq Urdu"'), document.fonts.load('30px "Marcellus"')
      ]);
    } catch (e) {}
  }
  function wrapLines(ctx, text, maxW) {
    const out = [];
    for (const para of String(text || "").split(/\n+/)) {
      const words = para.split(/\s+/).filter(Boolean);
      let line = "";
      for (const w of words) {
        const x = line ? line + " " + w : w;
        if (ctx.measureText(x).width > maxW && line) { out.push(line); line = w; } else line = x;
      }
      if (line) out.push(line);
    }
    return out;
  }
  async function makeCard({ ar, ur, ref, kind, title, date }) {
    await ensureFonts();
    const W = 1080, pad = 96, inner = W - pad * 2;
    const c = document.createElement("canvas"); const ctx = c.getContext("2d");
    const arFont = kind === "ayah" ? '"Amiri Quran","Amiri",serif' : '"Amiri",serif';
    const urFont = '"Gulzar","Noto Nastaliq Urdu","Noto Naskh Arabic",serif';
    const uiFont = LANG === "en" ? '"Marcellus","Georgia",serif' : urFont;
    ctx.direction = "rtl";
    let arSize = 64, urSize = 50, arLines, urLines, H;
    for (let i = 0; i < 12; i++) {
      ctx.font = `${arSize}px ${arFont}`; arLines = wrapLines(ctx, ar, inner);
      ctx.font = `${urSize}px ${urFont}`; urLines = wrapLines(ctx, ur, inner);
      H = 360 + arLines.length * arSize * 1.9 + 60 + urLines.length * urSize * 2.15 + 230;
      if (H <= 1800 || arSize <= 40) break;
      arSize -= 2; urSize = Math.max(36, urSize - 1);
    }
    H = Math.max(1350, Math.ceil(H));
    c.width = W; c.height = H;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0b3a2a"); g.addColorStop(0.5, "#06281c"); g.addColorStop(1, "#03140e");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(214,178,94,0.07)"; ctx.lineWidth = 1.5;
    for (let y = 0; y < H + 90; y += 90) for (let x = 0; x < W + 90; x += 90) star(ctx, x, y, 30);
    ctx.strokeStyle = "#d6b25e"; ctx.lineWidth = 4; roundRect(ctx, 36, 36, W - 72, H - 72, 34); ctx.stroke();
    ctx.strokeStyle = "rgba(214,178,94,0.5)"; ctx.lineWidth = 1.5; roundRect(ctx, 52, 52, W - 104, H - 104, 26); ctx.stroke();
    for (const [x, y] of [[52, 52], [W - 52, 52], [52, H - 52], [W - 52, H - 52]]) { ctx.fillStyle = "#d6b25e"; star(ctx, x, y, 16, true); }
    /* title box: a large mihrab-shaped cartouche (double gold outline, soft fill, star on top) */
    const AW = 208, AT = 54, AB = 218, cx = W / 2, arch = (hw, top, bot) => {
      ctx.beginPath(); ctx.moveTo(cx - hw, bot); ctx.lineTo(cx - hw, top + 84);
      ctx.quadraticCurveTo(cx - hw + 8, top + 28, cx, top); ctx.quadraticCurveTo(cx + hw - 8, top + 28, cx + hw, top + 84);
      ctx.lineTo(cx + hw, bot); ctx.closePath();
    };
    const ag = ctx.createLinearGradient(0, AT, 0, AB); ag.addColorStop(0, "rgba(214,178,94,0.22)"); ag.addColorStop(1, "rgba(214,178,94,0.07)");
    arch(AW, AT, AB); ctx.fillStyle = ag; ctx.fill();
    ctx.strokeStyle = "#d6b25e"; ctx.lineWidth = 3.5; arch(AW, AT, AB); ctx.stroke();
    ctx.strokeStyle = "rgba(214,178,94,0.5)"; ctx.lineWidth = 1.4; arch(AW - 10, AT + 11, AB - 10); ctx.stroke();
    ctx.fillStyle = "#d6b25e"; star(ctx, cx, AT, 11, true); star(ctx, cx - AW, AB, 9, true); star(ctx, cx + AW, AB, 9, true);
    ctx.direction = LANG === "en" ? "ltr" : "rtl";
    ctx.textAlign = "center"; ctx.fillStyle = "#f6e7b0";
    { const ttl = title || (kind === "ayah" ? t("آیتِ مبارکہ", "Holy Ayah") : t("حدیثِ مبارکہ", "Blessed Hadith"));
      let sz = LANG === "en" ? 50 : 62;
      do { ctx.font = `${sz}px ${uiFont}`; sz -= 1; } while (ctx.measureText(ttl).width > AW * 2 - 56 && sz > 24);
      ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 6;
      ctx.fillText(ttl, cx, 160); ctx.shadowBlur = 0; ctx.shadowColor = "transparent"; }
    if (date && date.g) {
      /* two small ornamental plaques either side of the arch: day + date on the left, Islamic date on the right */
      const PW = 236, PH = 118, PY = 76, plaque = (x, lines) => {
        ctx.save();
        ctx.fillStyle = "rgba(214,178,94,0.10)"; roundRect(ctx, x, PY, PW, PH, 24); ctx.fill();
        ctx.strokeStyle = "#d6b25e"; ctx.lineWidth = 2.5; roundRect(ctx, x, PY, PW, PH, 24); ctx.stroke();
        ctx.strokeStyle = "rgba(214,178,94,0.45)"; ctx.lineWidth = 1.2; roundRect(ctx, x + 7, PY + 7, PW - 14, PH - 14, 18); ctx.stroke();
        ctx.fillStyle = "#d6b25e"; star(ctx, x + PW / 2, PY, 9, true); star(ctx, x + PW / 2, PY + PH, 9, true);
        ctx.textAlign = "center"; ctx.direction = LANG === "en" ? "ltr" : "rtl";
        const fit = (txt, size, color, yy, weight) => {
          let sz = size; ctx.fillStyle = color;
          do { ctx.font = `${weight || ""} ${sz}px ${uiFont}`; sz -= 1; } while (ctx.measureText(txt).width > PW - 34 && sz > 14);
          ctx.fillText(txt, x + PW / 2, yy);
        };
        fit(lines[0], LANG === "en" ? 34 : 48, "#f6e7b0", PY + 55);
        fit(lines[1], LANG === "en" ? 22 : 29, "#d6b25e", PY + 98);
        ctx.restore();
      };
      plaque(80, date.g); plaque(W - 80 - PW, date.h);
      ctx.strokeStyle = "rgba(214,178,94,0.6)"; ctx.lineWidth = 2;
      for (const [x1, x2] of [[80 + PW, W / 2 - AW], [W / 2 + AW, W - 80 - PW]]) { ctx.beginPath(); ctx.moveTo(x1, PY + PH / 2); ctx.lineTo(x2, PY + PH / 2); ctx.stroke(); }
    }
    ctx.direction = "rtl";
    let y = 328;
    ctx.fillStyle = "#fbf6e7"; ctx.font = `${arSize}px ${arFont}`;
    for (const l of arLines) { ctx.fillText(l, W / 2, y); y += arSize * 1.9; }
    y += 10; ctx.strokeStyle = "rgba(214,178,94,.7)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W / 2 - 220, y); ctx.lineTo(W / 2 - 24, y); ctx.moveTo(W / 2 + 24, y); ctx.lineTo(W / 2 + 220, y); ctx.stroke();
    ctx.fillStyle = "#d6b25e"; star(ctx, W / 2, y, 12, true);
    y += 70;
    ctx.fillStyle = "#e8efe9"; ctx.font = `${urSize}px ${urFont}`; ctx.textAlign = "right";
    for (const l of urLines) { ctx.fillText(l, W - pad, y); y += urSize * 2.15; }
    const fy = H - 170;
    ctx.direction = LANG === "en" ? "ltr" : "rtl";
    ctx.textAlign = "center"; ctx.fillStyle = "#d6b25e"; ctx.font = `${LANG === "en" ? 26 : 34}px ${uiFont}`;
    ctx.fillText(ref, W / 2, Math.max(y + 20, fy));
    ctx.direction = "rtl"; ctx.fillStyle = "#f0dfa8"; ctx.font = `36px ${urFont}`; ctx.fillText(C.appNameUr, W / 2, H - 100);
    ctx.direction = "ltr"; ctx.font = `22px "Marcellus",serif`; ctx.fillStyle = "rgba(240,223,168,.8)";
    if (C.SITE_URL) {
      // the app's address is printed on the image itself, so it stays even if an app drops the caption
      ctx.font = `600 27px "Figtree","Marcellus",sans-serif`; ctx.fillStyle = "#d6b25e";
      ctx.fillText(C.SITE_URL.replace(/^https?:\/\//, "").replace(/\/$/, ""), W / 2, H - 64);
    } else ctx.fillText(C.appName.toUpperCase().split("").join(" ") + (C.APP_DOWNLOAD_URL ? "   ·   " + (C.APP_DOWNLOAD_NAME || shortUrl(C.APP_DOWNLOAD_URL)) : ""), W / 2, H - 66);
    return new Promise((res) => c.toBlob((b) => res(b), "image/png"));
  }
  function shortUrl(u) { try { const x = new URL(u); return x.host + (x.pathname.length > 18 ? x.pathname.slice(0, 18) + "…" : x.pathname); } catch (e) { return u; } }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function star(ctx, cx, cy, r, fill) {
    ctx.beginPath();
    for (let i = 0; i < 16; i++) { const a = (Math.PI / 8) * i; const rr = i % 2 ? r * 0.72 : r; ctx.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a)); }
    ctx.closePath(); fill ? ctx.fill() : ctx.stroke();
  }
  /* Caption sent WITH a share image (v1.3.4): only the clickable app link. The ayah/hadith, reference and
     name are already in the picture. Text-only shares (WhatsApp text, Copy) still send the full text. */
  function imgCaption(p) {
    // owner's choice: with a picture send ONLY the app link — nothing else
    if (!C.SITE_URL) return "";
    return `📲 ${t("ایپ کھولیں / ڈاؤن لوڈ کریں", "Open / download the app")}:\n${C.SITE_URL}`;
  }
  function waLink(text) { return "https://wa.me/?text=" + encodeURIComponent(text); }
  async function nativeShare(p, blob) {
    try {
      if (!blob) blob = await makeCard(p);
      NATIVE.shareImage(await blobToB64(blob), imgCaption(p));
    } catch (e) { NATIVE.shareText(p.text); }
  }
  /* "Share with anyone": the phone's own share menu (every installed app) */
  async function shareAny(p) {
    if (NATIVE) { nativeShare(p); return; }
    let file = null;
    try {
      const blob = await makeCard(p);
      file = new File([blob], "noor-e-tasbeeh.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: imgCaption(p) }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    try { if (navigator.share) { await navigator.share({ text: p.text }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
    shareSheet(p);
  }
  async function shareWhatsApp(p) {
    if (NATIVE && NATIVE.shareImageTo) {
      try { const blob = await makeCard(p); NATIVE.shareImageTo(await blobToB64(blob), imgCaption(p), "com.whatsapp"); return; }
      catch (e) { /* fall through */ }
    }
    if (NATIVE) { nativeShare(p); return; }
    try {
      const blob = await makeCard(p);
      const file = new File([blob], "noor-e-tasbeeh.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text: imgCaption(p) });
        return;
      }
    } catch (e) { if (e && e.name === "AbortError") return; }
    shareSheet(p, true);
  }
  async function shareSheet(p, waFirst) {
    const sh = openSheet(`<h2>${t("شیئر کریں", "Share")}</h2><div class="spinner"></div>`);
    let url = "", file = null, blob = null;
    try {
      blob = await makeCard(p);
      url = URL.createObjectURL(blob);
      file = new File([blob], "noor-e-tasbeeh.png", { type: "image/png" });
    } catch (e) { /* canvas unavailable */ }
    const canFiles = !!NATIVE || !!(file && navigator.canShare && (() => { try { return navigator.canShare({ files: [file] }); } catch (e) { return false; } })());
    sh.innerHTML = `<div class="grab"></div><h2>${t("شیئر کریں", "Share")}</h2>
      ${url ? `<img class="preview" src="${url}" alt="${t("شیئر کارڈ کی تصویر", "Share card image")}">` : ""}
      ${waFirst ? `<p class="small muted" style="margin:0">${t("اس ڈیوائس پر تصویر براہِ راست شیئر نہیں ہو سکی۔ واٹس ایپ پر متن بھیجیں، یا تصویر کو دبا کر محفوظ کریں اور پھر واٹس ایپ میں لگائیں۔", "This device couldn't share the image directly. Send the text on WhatsApp, or long-press the image to save it and attach it in WhatsApp.")}</p>` : ""}
      ${canFiles ? `<button class="btn gold block" data-sfile>${ICON.share} ${t("تصویر شیئر کریں (واٹس ایپ وغیرہ)", "Share image (WhatsApp etc.)")}</button>` : ""}
      <a class="btn wa block" href="${waLink(p.text)}" target="_blank" rel="noopener noreferrer">${ICON.wa} ${t("واٹس ایپ پر متن بھیجیں", "Send text on WhatsApp")}</a>
      ${url && !NATIVE ? `<a class="btn block" href="${url}" download="noor-e-tasbeeh.png">${ICON.download} ${t("تصویر محفوظ کریں", "Save image")}</a>` : ""}
      <button class="btn block" data-scopy>${ICON.copy} ${t("متن کاپی کریں", "Copy text")}</button>
      <p class="small muted" style="margin:0">${C.APP_DOWNLOAD_URL ? t("شیئر متن میں ایپ کا ڈاؤن لوڈ لنک شامل ہے۔", "The shared text includes the app download link.") : t("ڈاؤن لوڈ لنک ابھی شامل نہیں (APK اپ لوڈ ہونے کے بعد لگایا جائے گا)۔", "No download link yet (it will be added after the APK is uploaded).")}</p>
      <button class="btn ghost" data-close>${t("بند کریں", "Close")}</button>`;
    const sf = sh.querySelector("[data-sfile]");
    if (sf && NATIVE) sf.onclick = () => nativeShare(p, blob);
    else if (sf) sf.onclick = async () => { try { await navigator.share({ files: [file], text: imgCaption(p) }); } catch (e) { if (e.name !== "AbortError") toast(t("شیئر نہیں ہو سکا", "Couldn't share")); } };
    sh.querySelector("[data-scopy]").onclick = () => copyText(p.text);
  }

  /* ================= AZKAR ================= */
  const PRAYER_EN = { fajr: "Fajr", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha" };
  function resolveItem(it) {
    if (it.same) {
      const base = AZKAR_DATA.morning.items.find((x) => x.id === it.same);
      return { ...base, ...it, id: it.id };
    }
    return it;
  }
  function azkarCardHTML(it, idx, got, target) {
    const done = got >= target;
    const pct = Math.min(1, got / target);
    const circ = 2 * Math.PI * 34;
    let step = "";
    if (it.steps) {
      let acc = 0; for (const s of it.steps) { acc += s.n; if (got < acc) { step = t("اب: ", "Now: ") + s.label; break; } }
      if (!step) step = t("مکمل", "Done");
    }
    return `<article class="rcard" data-z="${it.id}">
      <div class="head"><span class="badge">${idx}</span><span class="title" ${U}>${esc(it.title || "")}</span></div>
      <div class="ar ${it.quran ? "quran" : ""}">${esc(it.ar)}</div>
      ${it.countNote ? `<div class="countnote" ${U}>(${esc(it.countNote)})</div>` : ""}
      <div class="ur" ${U}>${esc(it.ur)}</div>
      ${it.note ? `<div class="note" ${U}>${esc(it.note)}</div>` : ""}
      ${it.ref ? `<span class="ref" ${U}>حوالہ: ${esc(it.ref)}</span>` : ""}
      <div class="zfoot">
        <div class="grow">
          <div class="zstep">${target > 1 ? t(`پڑھنے کی تعداد: ${N(target)} مرتبہ`, `Recite ${target} times`) : t("ایک مرتبہ", "Once")}${step ? " · " + esc(step) : ""}</div>
          ${got ? `<button class="zreset" data-zreset="${it.id}">${t("یہ گنتی صفر کریں", "Reset this count")}</button>` : ""}
        </div>
        <button class="zcount ${done ? "done" : ""}" data-zc="${it.id}" aria-label="${t("گنتی بڑھائیں", "Count one")}">
          <svg class="ring" viewBox="0 0 74 74" aria-hidden="true"><circle cx="37" cy="37" r="34" fill="none" stroke="#e7dcb8" stroke-width="4"/><circle cx="37" cy="37" r="34" fill="none" stroke="${done ? "#d6b25e" : "#128060"}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${circ * (1 - pct)}"/></svg>
          <span class="v">${done ? "✓" : got}<small>${done ? t("مکمل", "Done") : "/ " + target}</small></span>
        </button>
      </div>
    </article>`;
  }
  function screenAzkar(kind) {
    const isPrayer = kind === "prayer";
    const title = isPrayer ? t(AZKAR_DATA.postPrayer.title, "Azkar After Prayer") : kind === "morning" ? t(AZKAR_DATA.morning.title, "Morning Azkar") : t(AZKAR_DATA.evening.title, "Evening Azkar");
    const pkey = isPrayer ? store.get("prayerTab", guessPrayer()) : null;
    const groups = [];
    if (isPrayer) {
      const P = AZKAR_DATA.postPrayer, pr = P.prayers[pkey];
      const mk = (id) => ({ id, ...P.items[id], count: (pr.counts && pr.counts[id]) || P.items[id].count });
      groups.push({ label: t(`${pr.name} کی نماز کے بعد`, `After the ${PRAYER_EN[pkey]} prayer`), items: pr.items.map(mk) });
      if (pr.extra) groups.push({ label: t(pr.extraLabel, "After Witr (Witr is not an obligatory prayer; this dhikr is said after it)"), items: pr.extra.map(mk) });
      groups.push({ label: t(P.generalLabel, "Additional dua (the card does not tie it to a specific prayer)"), items: P.general.map(mk) });
    } else {
      groups.push({ label: "", items: AZKAR_DATA[kind].items.map(resolveItem) });
    }
    const items = groups.flatMap((g) => g.items);
    const pk = `azkar.${kind}${isPrayer ? "." + pkey : ""}.${localDayKey()}`;
    const prog = store.get(pk, {});
    const doneCount = items.filter((it) => (prog[it.id] || 0) >= it.count).length;
    let idx = 0;
    view().innerHTML = topbar(title) + `<div class="view" id="zv">
      ${isPrayer ? `<div class="seg" role="group" aria-label="${t("نماز منتخب کریں", "Choose prayer")}">${Object.entries(AZKAR_DATA.postPrayer.prayers).map(([k, v]) => `<button data-pr="${k}" aria-pressed="${k === pkey}">${t(v.name, PRAYER_EN[k])}</button>`).join("")}</div>` : ""}
      <div class="card" style="display:flex;flex-direction:column;gap:6px">
        <div class="row"><span class="grow small">${t("آج کی پیش رفت:", "Today's progress:")} <b style="color:var(--gold)">${N(doneCount)} / ${N(items.length)}</b> ${t("مکمل", "done")}</span>
        <button class="btn ghost" id="zResetAll" style="min-height:36px;font-size:12.5px">${t("سب صفر کریں", "Reset all")}</button></div>
        <div class="progress"><i style="width:${(doneCount / items.length) * 100}%"></i></div>
        <span class="small muted">${t("پیش رفت آج کی تاریخ کے ساتھ اسی فون پر محفوظ رہتی ہے؛ کل نئے سرے سے شروع ہو گی۔", "Progress is saved on this phone for today; it starts fresh tomorrow.")}</span>
      </div>
      ${isPrayer ? `<div class="notice qul3">${(pkey === "fajr" || pkey === "maghrib")
        ? t(`<b>${AZKAR_DATA.postPrayer.prayers[pkey].name} کے بعد:</b> سورۃ الاخلاص، سورۃ الفلق اور سورۃ الناس — <b>تین تین مرتبہ</b>۔ (باقی نمازوں کے بعد ایک ایک مرتبہ)`, `<b>After ${PRAYER_EN[pkey]}:</b> Surah al-Ikhlas, al-Falaq and an-Nas — <b>3 times each</b>. (After the other prayers, once each.)`)
        : t(`<b>${AZKAR_DATA.postPrayer.prayers[pkey].name} کے بعد:</b> سورۃ الاخلاص، سورۃ الفلق اور سورۃ الناس — <b>ایک ایک مرتبہ</b>۔ (فجر اور مغرب کے بعد تین تین مرتبہ)`, `<b>After ${PRAYER_EN[pkey]}:</b> Surah al-Ikhlas, al-Falaq and an-Nas — <b>once each</b>. (After Fajr and Maghrib, 3 times each.)`)}</div>` : ""}
      ${isPrayer ? `<div class="notice">${t("ماخذ: ایپ کے مالک کی فراہم کردہ اذکار کی تصویر (متن، گنتی اور حوالے جیسے چھپے ہیں)۔ یہ مسنون اذکار ہیں، فرض نہیں۔", "Source: the Azkar card provided by the app owner (text, counts and references as printed). These are Sunnah azkar, not obligations.")}</div>` :
        `<div class="notice">${t("حوالہ جات: حصن المسلم میں درج احادیث۔ قرآنی سورتوں اور آیت الکرسی کا اردو ترجمہ مالک کے اذکار کارڈ سے ہے۔ <b>باقی دعاؤں کا اردو ترجمہ</b> اس ورژن کے لیے تیار کیا گیا ہے؛ کسی عالم یا مستند اردو حصن المسلم سے نظرِ ثانی باقی ہے۔",
          "References: hadith listed in Hisn al-Muslim. The Urdu translation of the surahs and Ayat al-Kursi comes from the owner's Azkar card. <b>The Urdu translation of the other duas</b> was prepared for this version and is awaiting review by a scholar or a published Urdu Hisn al-Muslim.")}</div>`}
      ${groups.map((g) => `${g.label ? `<p class="section-label">${esc(g.label)}</p>` : ""}${g.items.map((it) => azkarCardHTML(it, ++idx, prog[it.id] || 0, it.count)).join("")}`).join("")}
    </div>`;
    const rerender = () => { const y = window.scrollY; screenAzkar(kind); window.scrollTo(0, y); };
    document.querySelectorAll("[data-pr]").forEach((b) => b.onclick = () => { store.set("prayerTab", b.dataset.pr); screenAzkar(kind); });
    const rebind = () => {
      document.querySelectorAll("[data-zreset]").forEach((b) => b.onclick = () => { const p = store.get(pk, {}); delete p[b.dataset.zreset]; store.set(pk, p); rerender(); });
      document.querySelectorAll("[data-zc]").forEach((b) => b.onclick = () => {
        const it = items.find((x) => x.id === b.dataset.zc); const p = store.get(pk, {});
        const v = p[it.id] || 0;
        if (v >= it.count) { toast(t("یہ ذکر مکمل ہو چکا", "This dhikr is complete")); return; }
        p[it.id] = v + 1; store.set(pk, p); vibrate(p[it.id] >= it.count ? [40, 40, 80] : 10);
        if (p[it.id] >= it.count) { rerender(); return; }
        const card = b.closest(".rcard"); const i = [...document.querySelectorAll("#zv .rcard")].indexOf(card) + 1;
        card.outerHTML = azkarCardHTML(it, i, p[it.id], it.count);
        rebind();
      });
    };
    rebind();
    $("#zResetAll").onclick = () => confirmBox({ title: t("آج کی پیش رفت صفر کریں؟", "Reset today's progress?"), body: t("اس حصے کی آج کی تمام گنتیاں صفر ہو جائیں گی۔", "All of today's counts in this section will go back to zero."), ok: t("ہاں، صفر کریں", "Yes, reset"), danger: true, onOk() { store.del(pk); rerender(); } });
  }
  function guessPrayer() {
    const h = new Date().getHours();
    if (h < 11) return "fajr"; if (h < 15) return "dhuhr"; if (h < 18) return "asr"; if (h < 20) return "maghrib"; return "isha";
  }

  /* ================= VOICE (Asma-ul-Husna) =================
     Inside the Android app: the phone's own text-to-speech through the app bridge
     (Android WebView has no speechSynthesis). In Chrome / the web app: speechSynthesis.
     Free and offline once the phone has the voice installed. */
  const voice = {
    seq: 0, waits: new Map(), keep: [], diag: { tried: 0, ok: 0, last: "" },
    nativeOk() { return !!(NATIVE && NATIVE.speak); },
    webOk() { return !!(window.speechSynthesis && window.SpeechSynthesisUtterance); },
    webVoices() { try { return window.speechSynthesis ? speechSynthesis.getVoices() : []; } catch (e) { return []; } },
    norm(l) { return String(l || "").toLowerCase().replace("_", "-"); },
    /* Chrome loads its voice list late (often empty on first call) — wait for it, max 2 s */
    ready() {
      if (this.nativeOk() || !this.webOk() || this.webVoices().length) return Promise.resolve();
      return new Promise((r) => {
        const tm = setTimeout(r, 2000);
        try { speechSynthesis.addEventListener("voiceschanged", () => { clearTimeout(tm); r(); }, { once: true }); } catch (e) { clearTimeout(tm); r(); }
      });
    },
    pick(lang) {
      const vs = this.webVoices().filter((v) => this.norm(v.lang).startsWith(lang));
      if (!vs.length) return null;
      const pref = lang === "ar" ? ["ar-sa", "ar-eg", "ar-xa", "ar-ae"] : ["ur-pk", "ur-in"];
      vs.sort((x, y) => {
        const px = pref.indexOf(this.norm(x.lang)), py = pref.indexOf(this.norm(y.lang));
        return (y.localService ? 1 : 0) - (x.localService ? 1 : 0) || (px < 0 ? 9 : px) - (py < 0 ? 9 : py);
      });
      return vs[0];
    },
    /* true / false; null = not known yet (voice list still loading) */
    has(lang) {
      if (this.nativeOk()) { try { return NATIVE.ttsHas ? String(NATIVE.ttsHas(lang)) === "true" : lang === "ar"; } catch (e) { return false; } }
      if (!this.webOk()) return false;
      const vs = this.webVoices();
      if (!vs.length) return null;
      return vs.some((v) => this.norm(v.lang).startsWith(lang));
    },
    speak(text, lang, rate) {
      return new Promise(async (res) => {
        const id = "v" + (++this.seq);
        this.diag.tried++;
        let started = false;
        const guard = setTimeout(() => { this.waits.delete(id); this.diag.last = started ? "timeout" : "no-start"; res(false); }, Math.max(4500, text.length * 380 / (rate || 1)));
        const done = (ok) => { clearTimeout(guard); this.waits.delete(id); if (ok !== false) { this.diag.ok++; this.diag.last = "ok"; } res(ok !== false); };
        if (this.nativeOk()) {
          this.waits.set(id, done);
          try { NATIVE.speak(text, lang, String(rate || 1), id); started = true; } catch (e) { this.diag.last = "native-error"; done(false); }
          return;
        }
        if (!this.webOk()) { this.diag.last = "no-api"; done(false); return; }
        try {
          await this.ready();
          const v = this.pick(lang);
          const u = new SpeechSynthesisUtterance(text);
          /* even if the voice list is empty, try with the language code — Chrome often still finds the voice */
          if (v) u.voice = v;
          u.lang = v ? v.lang : (lang === "ar" ? "ar-SA" : "ur-PK");
          u.rate = rate || 1; u.volume = 1; u.pitch = 1;
          u.onstart = () => { started = true; };
          u.onend = () => done(true);
          u.onerror = (e) => { this.diag.last = "error:" + ((e && e.error) || "?"); if (e && e.error === "interrupted") { clearTimeout(guard); this.waits.delete(id); res(false); } else done(false); };
          /* keep a reference — otherwise Chrome may garbage-collect it and the "end" event never comes */
          this.keep.push(u); if (this.keep.length > 6) this.keep.shift();
          try { speechSynthesis.resume(); } catch (e) {}
          speechSynthesis.speak(u);
        } catch (e) { this.diag.last = "web-error"; done(false); }
      });
    },
    stop() {
      try { if (this.nativeOk() && NATIVE.stopSpeak) NATIVE.stopSpeak(); } catch (e) {}
      /* only cancel when something is playing — cancel() right before speak() makes some Chrome versions drop the next sentence */
      try { if (window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel(); } catch (e) {}
      for (const f of [...this.waits.values()]) f(false);
      this.waits.clear();
    }
  };
  window.__ntTtsDone = (id) => { const f = voice.waits.get(id); if (f) f(true); };
  try { if (window.speechSynthesis) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => { if (route.name === "names") namesVoiceNote(); }; } } catch (e) {}

  /* ================= ASMA-UL-HUSNA (99 names) ================= */
  const namesState = { playing: false, i: 0, run: 0 };
  function stopNames() { namesState.playing = false; namesState.run++; voice.stop(); }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  function screenNames() {
    const L = ASMA_UL_HUSNA;
    const urduVoice = store.get("names.urVoice", true);
    const slow = store.get("names.slow", false);
    view().innerHTML = topbar(t("اسماء الحسنیٰ — اللہ کے ۹۹ نام", "Asma-ul-Husna — 99 Names of Allah")) + `<div class="view" id="nv">
      <section class="nstage" id="nStage" aria-live="polite">
        <div class="nnum" id="nNum">${N(1)} / ${N(99)}</div>
        <div class="nar" id="nAr">${L[0][0]}</div>
        <div class="ntr ltr" id="nTr">${L[0][1]}</div>
        <div class="nur" id="nUr" ${U}>${L[0][2]}</div>
        ${LANG === "en" ? `<div class="nen" id="nEn">${L[0][3]}</div>` : ""}
        <div class="nctl">
          <button class="qb" id="nPrev" aria-label="${t("پچھلا نام", "Previous name")}">${ICON.prev}</button>
          <button class="qb main big" id="nPlay" aria-label="${t("آواز کے ساتھ چلائیں", "Play with audio")}">${ICON.play}</button>
          <button class="qb" id="nNext" aria-label="${t("اگلا نام", "Next name")}">${ICON.next}</button>
        </div>
        <div class="chips" style="justify-content:center">
          <button class="chip" id="nUrV" aria-pressed="${urduVoice}">${t("اردو معنی بھی آواز میں", "Speak Urdu meaning too")}</button>
          <button class="chip" id="nSlow" aria-pressed="${slow}">${t("آہستہ", "Slow")}</button>
          <button class="chip" id="nTest">🔊 ${t("آواز چیک کریں", "Test sound")}</button>
        </div>
        <div id="nVoiceNote"></div>
      </section>
      <div class="notice" ${U}>
        <div class="ar" style="font-size:20px;color:var(--gold-soft);margin:0">اِنَّ لِلّٰهِ تِسْعَةً وَّتِسْعِيْنَ اسْمًا، مِائَةً اِلَّا وَاحِدًا، مَنْ اَحْصَاهَا دَخَلَ الْجَنَّةَ</div>
        «اللہ تعالیٰ کے ننانوے نام ہیں، ایک کم سو۔ جو ان کو یاد کرے (شمار کرے) وہ جنت میں داخل ہو گا۔» <b>(البخاری: 2736، مسلم: 2677)</b>
      </div>
      <div class="ngrid" id="nGrid">${L.map((x, i) => `<button class="ncard" data-ni="${i}"><span class="nno">${N(i + 1)}</span><span class="nar2">${x[0]}</span><span class="ntr2 ltr">${x[1]}</span><span class="nur2" ${U}>${x[2]}</span></button>`).join("")}</div>
      <p class="small muted">${t("ناموں کی ترتیب جامع ترمذی (3507) کی روایت کے مطابق ہے؛ محدثین نے اس فہرست کی سند پر کلام کیا ہے، جبکہ ۹۹ ناموں والی اصل حدیث صحیح بخاری و مسلم میں ہے۔ آواز فون کی اپنی مفت «Text-to-Speech» سے آتی ہے (کمپیوٹر کی آواز، کسی قاری کی نہیں)۔",
        "The order follows the narration in Jami at-Tirmidhi (3507); hadith scholars have discussed the chain of this list, while the hadith about the 99 names itself is in Bukhari and Muslim. The voice is the phone's own free Text-to-Speech (a computer voice, not a reciter).")}</p>
    </div>`;
    view().insertAdjacentHTML("beforeend", `<div class="qbar nmini" id="nMini" hidden><div class="qbar-in">
        <button class="qb" id="nmPrev" aria-label="${t("پچھلا نام", "Previous name")}">${ICON.prev}</button>
        <button class="qb main" id="nmPlay" aria-label="${t("چلائیں / روکیں", "Play / Pause")}">${ICON.play}</button>
        <div class="nm-txt" id="nmTxt"><div class="nm-ar" id="nmAr"></div><div class="nm-no" id="nmNo"></div></div>
        <button class="qb" id="nmNext" aria-label="${t("اگلا نام", "Next name")}">${ICON.next}</button>
      </div></div>`);
    /* the mini bar appears whenever the big play button has scrolled out of sight */
    let stageSeen = true;
    const paintMini = () => { const m = $("#nMini"); if (m) m.hidden = stageSeen; };
    try {
      const io = new IntersectionObserver((es) => { stageSeen = es[0].isIntersecting; paintMini(); }, { threshold: 0.15 });
      io.observe($("#nStage").querySelector(".nctl"));
    } catch (e) { stageSeen = false; paintMini(); }
    namesState.i = Math.min(98, namesState.i || 0);
    show(namesState.i, false);
    namesVoiceNote();
    function show(i, scroll) {
      const x = L[i]; namesState.i = i;
      $("#nNum").textContent = `${N(i + 1)} / ${N(99)}`; $("#nAr").textContent = x[0]; $("#nTr").textContent = x[1]; $("#nUr").textContent = x[2];
      if ($("#nEn")) $("#nEn").textContent = x[3];
      if ($("#nmAr")) { $("#nmAr").textContent = x[0]; $("#nmNo").textContent = `${N(i + 1)} / ${N(99)} · ${LANG === "en" ? x[1] : x[2]}`; }
      const st = $("#nStage"); st.classList.remove("pop"); void st.offsetWidth; st.classList.add("pop");
      document.querySelectorAll(".ncard.on").forEach((e) => e.classList.remove("on"));
      const c = document.querySelector(`[data-ni="${i}"]`); if (c) { c.classList.add("on"); if (scroll && !stageSeen) { const r = c.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) c.scrollIntoView({ block: "nearest", behavior: "smooth" }); } }
    }
    async function sayOne(i, run) {
      const x = L[i], rate = store.get("names.slow", false) ? 0.62 : 0.85;
      const okAr = await voice.speak(x[0], "ar", rate);
      if (run !== namesState.run) return;
      if (!okAr) await wait(1600);
      if (run !== namesState.run) return;
      if (store.get("names.urVoice", true) && voice.has("ur")) { await wait(250); if (run !== namesState.run) return; await voice.speak(x[2], "ur", rate + 0.1); }
      else await wait(900);
    }
    async function playAll() {
      voice.stop(); const run = ++namesState.run; namesState.playing = true; paintPlay(); await voice.ready(); if (run !== namesState.run) return;
      for (let i = namesState.i; i < 99; i++) {
        if (run !== namesState.run) return;
        show(i, true);
        await sayOne(i, run);
        if (run !== namesState.run) return;
        await wait(350);
      }
      if (run === namesState.run) { namesState.playing = false; namesState.i = 0; paintPlay(); toast(t("۹۹ نام مکمل — سبحان اللہ", "All 99 names done — SubhanAllah")); }
    }
    function paintPlay() { const ic = namesState.playing ? ICON.pause : ICON.play; ["#nPlay", "#nmPlay"].forEach((q) => { const b = $(q); if (b) b.innerHTML = ic; }); }
    $("#nPlay").onclick = () => { if (namesState.playing) { stopNames(); paintPlay(); } else playAll(); };
    $("#nNext").onclick = () => { const was = namesState.playing; stopNames(); show(Math.min(98, namesState.i + 1), true); if (was) playAll(); else paintPlay(); };
    $("#nPrev").onclick = () => { const was = namesState.playing; stopNames(); show(Math.max(0, namesState.i - 1), true); if (was) playAll(); else paintPlay(); };
    $("#nUrV").onclick = (e) => { const v = !store.get("names.urVoice", true); store.set("names.urVoice", v); e.currentTarget.setAttribute("aria-pressed", String(v)); namesVoiceNote(); };
    $("#nmPlay").onclick = () => $("#nPlay").click();
    $("#nmPrev").onclick = () => $("#nPrev").click();
    $("#nmNext").onclick = () => $("#nNext").click();
    $("#nmTxt").onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });
    $("#nTest").onclick = () => { stopNames(); paintPlay(); voiceTest(); };
    $("#nSlow").onclick = (e) => { const v = !store.get("names.slow", false); store.set("names.slow", v); e.currentTarget.setAttribute("aria-pressed", String(v)); };
    document.querySelectorAll("[data-ni]").forEach((b) => b.onclick = () => {
      const i = +b.dataset.ni; stopNames(); paintPlay(); show(i, false); window.scrollTo({ top: 0, behavior: "smooth" });
      const run = ++namesState.run; sayOne(i, run);
    });
  }
  const HOWTO_AR = () => t("فون کی <b>Settings</b> کھولیں ← اوپر سرچ میں <b>Text-to-speech</b> لکھیں ← <b>Preferred engine</b> میں <b>Speech Services by Google</b> چنیں ← اس کے ⚙️ پر دبائیں ← <b>Install voice data</b> ← <b>Arabic</b> اور <b>Urdu</b> ڈاؤن لوڈ کریں (مفت)۔ پھر ایپ بند کر کے دوبارہ کھولیں۔ (Samsung فون میں Samsung کی بجائے Google والا انجن چنیں — اس میں عربی ہوتی ہے۔ Google والا انجن نہ ہو تو Play Store سے «Speech Services by Google» انسٹال/اپڈیٹ کریں۔)",
    "Open phone <b>Settings</b> → search <b>Text-to-speech</b> → set <b>Preferred engine</b> to <b>Speech Services by Google</b> → tap its ⚙️ → <b>Install voice data</b> → download <b>Arabic</b> and <b>Urdu</b> (free). Then close and reopen the app. (On Samsung phones choose Google's engine, not Samsung's. If it is missing, install/update «Speech Services by Google» from Play Store.)");
  function namesVoiceNote() {
    const box = $("#nVoiceNote"); if (!box) return;
    const ar = voice.has("ar"), ur = voice.has("ur");
    let msg = "";
    if (NATIVE && !NATIVE.speak) msg = t("آواز کے لیے «نورِ تسبیح» کا نیا ورژن (1.2) انسٹال کریں۔ تب تک نام بغیر آواز کے آگے چلیں گے۔", "Install the new version (1.2) of the app for the voice. Until then the names move on without sound.");
    else if (!NATIVE && !voice.webOk()) msg = t("یہ براؤزر آواز (Text-to-Speech) نہیں چلاتا۔ ویب سائٹ <b>Google Chrome</b> میں کھولیں۔", "This browser has no Text-to-Speech. Open the site in <b>Google Chrome</b>.");
    else if (ar === false) msg = t("اس فون میں عربی آواز نہیں ملی، اس لیے نام بغیر آواز کے آگے چلیں گے۔ ", "No Arabic voice found on this phone, so the names move on silently. ") + HOWTO_AR();
    else if (ar && store.get("names.urVoice", true) && ur === false) msg = t("اردو آواز اس فون میں نہیں ملی — عربی نام آواز میں، اردو معنی صرف اسکرین پر۔ ", "No Urdu voice on this phone — Arabic is spoken, the Urdu meaning is only shown. ") + HOWTO_AR();
    box.innerHTML = msg ? `<p class="small muted" style="margin:6px 0 0;text-align:center">${msg}</p>` : "";
  }
  async function voiceTest() {
    const box = $("#nVoiceNote"); if (!box) return;
    box.innerHTML = `<p class="small" style="margin:6px 0 0;text-align:center">${t("آواز چیک ہو رہی ہے… «اَللّٰہ»", "Testing sound… «Allah»")}</p>`;
    await voice.ready();
    const ok = await voice.speak("الله", "ar", 0.85);
    let okUr = null;
    if (ok && voice.has("ur") !== false) okUr = await voice.speak("اللہ", "ur", 0.95);
    const mode = NATIVE ? (voice.nativeOk() ? "app-tts" : "app-old") : (voice.webOk() ? "chrome" : "no-tts");
    const vs = voice.webVoices();
    const tech = `[${mode} · ar:${voice.has("ar")} · ur:${voice.has("ur")} · voices:${NATIVE ? "-" : vs.length} · ${voice.diag.last}]`;
    let msg;
    if (ok) msg = t("✅ عربی آواز چل رہی ہے۔", "✅ Arabic voice works.") + (okUr === false ? " " + t("اردو آواز نہیں چلی — ", "Urdu voice did not play — ") + HOWTO_AR() : "") + t(" اگر پھر بھی کچھ سنائی نہ دیا ہو تو فون کی آواز (والیوم بٹن) اونچی کریں۔", " If you still heard nothing, turn up the phone's <b>media volume</b>.");
    else if (mode === "app-old") msg = t("❌ پرانی ایپ ہے۔ نیا ورژن (1.2) انسٹال کریں۔", "❌ Old app. Install the new version (1.2).");
    else if (mode === "no-tts") msg = t("❌ یہ براؤزر آواز نہیں چلاتا۔ <b>Google Chrome</b> میں کھولیں۔", "❌ This browser can't speak. Use <b>Google Chrome</b>.");
    else msg = t("❌ آواز نہیں چلی۔ ", "❌ No sound. ") + HOWTO_AR();
    box.innerHTML = `<p class="small" style="margin:6px 0 0;text-align:center">${msg}</p><p class="small muted ltr" style="margin:2px 0 0;text-align:center;font-size:11px">${tech}</p>`;
  }

  /* ================= QIBLA (compass) =================
     Direction is calculated on the phone from your location and the Kaaba's
     coordinates (great-circle bearing). No server, no fee, works without internet. */
  const KAABA = { lat: 21.422487, lon: 39.826206 };
  const RAD = Math.PI / 180;
  function qiblaBearing(lat, lon) {
    const p1 = lat * RAD, p2 = KAABA.lat * RAD, dl = (KAABA.lon - lon) * RAD;
    const y = Math.sin(dl) * Math.cos(p2), x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (Math.atan2(y, x) / RAD + 360) % 360;
  }
  function distKm(lat1, lon1, lat2, lon2) {
    const a = Math.sin((lat2 - lat1) * RAD / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin((lon2 - lon1) * RAD / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  const CITIES = [
    ["کراچی", "Karachi", 24.8607, 67.0011], ["لاہور", "Lahore", 31.5204, 74.3587], ["اسلام آباد", "Islamabad", 33.6844, 73.0479],
    ["راولپنڈی", "Rawalpindi", 33.5651, 73.0169], ["فیصل آباد", "Faisalabad", 31.4504, 73.135], ["ملتان", "Multan", 30.1575, 71.5249],
    ["پشاور", "Peshawar", 34.0151, 71.5249], ["کوئٹہ", "Quetta", 30.1798, 66.975], ["حیدرآباد", "Hyderabad", 25.396, 68.3578],
    ["گوجرانوالہ", "Gujranwala", 32.1877, 74.1945], ["سیالکوٹ", "Sialkot", 32.4945, 74.5229], ["بہاولپور", "Bahawalpur", 29.3956, 71.6836],
    ["سرگودھا", "Sargodha", 32.0836, 72.6711], ["سکھر", "Sukkur", 27.7052, 68.8574], ["لاڑکانہ", "Larkana", 27.559, 68.2264],
    ["ایبٹ آباد", "Abbottabad", 34.1688, 73.2215], ["مردان", "Mardan", 34.1986, 72.0404], ["ڈیرہ اسماعیل خان", "D.I. Khan", 31.8314, 70.9019],
    ["مظفرآباد", "Muzaffarabad", 34.37, 73.4711], ["گلگت", "Gilgit", 35.9208, 74.308], ["گجرات", "Gujrat", 32.5736, 74.0789],
    ["ساہیوال", "Sahiwal", 30.6682, 73.1114], ["رحیم یار خان", "Rahim Yar Khan", 28.4202, 70.2952], ["ڈیرہ غازی خان", "D.G. Khan", 30.0459, 70.6403],
    ["شیخوپورہ", "Sheikhupura", 31.7131, 73.9783], ["جہلم", "Jhelum", 32.9405, 73.7276], ["قصور", "Kasur", 31.1187, 74.4507], ["اوکاڑہ", "Okara", 30.8138, 73.4534],
    ["گوادر", "Gwadar", 25.1216, 62.3254], ["سوات (مینگورہ)", "Swat (Mingora)", 34.7717, 72.3602]
  ];
  const qb = { on: false, h: null, sx: 0, sy: 0, last: 0, raf: 0, aligned: false, handler: null, evt: "" };
  function stopQibla() {
    if (qb.handler) { window.removeEventListener(qb.evt, qb.handler, true); qb.handler = null; }
    cancelAnimationFrame(qb.raf); qb.on = false; qb.h = null; qb.sx = 0; qb.sy = 0;
  }
  function nearestCity(lat, lon) {
    let best = null, bd = 1e9;
    for (const c of CITIES) { const d = distKm(lat, lon, c[2], c[3]); if (d < bd) { bd = d; best = c; } }
    return bd < 60 ? best : null;
  }
  const locName = (l) => l.city ? t(l.city[0], l.city[1]) : `${l.lat.toFixed(3)}, ${l.lon.toFixed(3)}`;
  function screenQibla() {
    stopQibla();
    const loc = store.get("qibla.loc", null);
    const bearing = loc ? qiblaBearing(loc.lat, loc.lon) : null;
    const dist = loc ? distKm(loc.lat, loc.lon, KAABA.lat, KAABA.lon) : null;
    const ticks = Array.from({ length: 72 }, (_, i) => { const a = i * 5, big = a % 30 === 0; return `<line x1="150" y1="${big ? 14 : 18}" x2="150" y2="${big ? 28 : 24}" transform="rotate(${a} 150 150)" stroke="${big ? "#d6b25e" : "rgba(214,178,94,.45)"}" stroke-width="${big ? 2.4 : 1.2}"/>`; }).join("");
    const labels = [["N", 0, t("شمال", "N")], ["E", 90, t("مشرق", "E")], ["S", 180, t("جنوب", "S")], ["W", 270, t("مغرب", "W")]]
      .map(([k, a, l]) => `<text x="150" y="48" transform="rotate(${a} 150 150)" text-anchor="middle" class="${k === "N" ? "dn" : "dl"}">${l}</text>`).join("");
    view().innerHTML = topbar(t("قبلہ رخ — قطب نما", "Qibla Compass")) + `<div class="view" id="qbv">
      <section class="qcard">
        <div class="qstatus" id="qStatus">${loc ? t("فون کو سیدھا (زمین کے متوازی) رکھیں اور گھمائیں", "Hold the phone flat and turn around") : t("پہلے اپنی جگہ معلوم کریں", "First set your location")}</div>
        <div class="dialwrap" id="dialWrap">
          <svg class="pointer" viewBox="0 0 40 30" aria-hidden="true"><path d="M20 2 34 28H6z" fill="#d6b25e"/></svg>
          <svg class="dial" id="dial" viewBox="0 0 300 300" role="img" aria-label="${t("قطب نما", "Compass")}">
            <circle cx="150" cy="150" r="146" fill="#062419" stroke="#d6b25e" stroke-width="2"/>
            <circle cx="150" cy="150" r="118" fill="none" stroke="rgba(214,178,94,.25)" stroke-width="1"/>
            ${ticks}${labels}
            ${bearing != null ? `<g transform="rotate(${bearing.toFixed(2)} 150 150)">
              <line x1="150" y1="150" x2="150" y2="62" stroke="#1fa57c" stroke-width="5" stroke-linecap="round"/>
              <g transform="translate(150 50)"><rect x="-15" y="-15" width="30" height="30" rx="3" fill="#111" stroke="#d6b25e" stroke-width="2"/><rect x="-15" y="-7" width="30" height="5" fill="#d6b25e"/></g>
            </g>` : ""}
            <circle cx="150" cy="150" r="7" fill="#d6b25e"/>
          </svg>
        </div>
        ${bearing != null ? `<div class="qinfo">
          <div><b>${N(Math.round(bearing))}°</b><span>${t("قبلہ — شمال سے گھڑی کی سمت میں", "Qibla — clockwise from North")}</span></div>
          <div><b id="qHead">—</b><span>${t("فون کا رخ", "Phone heading")}</span></div>
          <div><b>${N(Math.round(dist).toLocaleString("en"))}</b><span>${t("کلومیٹر — مکہ مکرمہ", "km to Makkah")}</span></div>
        </div>` : ""}
        <button class="btn gold block" id="qStart" ${bearing == null ? "hidden" : ""}>${ICON.compass} ${t("قطب نما شروع کریں", "Start compass")}</button>
      </section>
      <div class="card" style="display:flex;flex-direction:column;gap:8px">
        <div class="row"><span class="grow small">${t("آپ کی جگہ:", "Your location:")} <b style="color:var(--gold-soft)">${loc ? esc(locName(loc)) : t("ابھی معلوم نہیں", "not set yet")}</b>${loc ? ` <span class="muted">(${loc.src === "gps" ? "GPS" : t("شہر", "city")})</span>` : ""}</span></div>
        <button class="btn green block" id="qGps">📍 ${t("میری جگہ خود معلوم کریں (GPS)", "Find my location (GPS)")}</button>
        <label class="small muted" for="qCity">${t("یا شہر منتخب کریں:", "Or choose a city:")}</label>
        <select id="qCity" class="input"><option value="">${t("— شہر —", "— City —")}</option>${CITIES.map((c, i) => `<option value="${i}" ${loc && loc.city && loc.city[1] === c[1] ? "selected" : ""}>${esc(t(c[0], c[1]))}</option>`).join("")}</select>
      </div>
      <div class="notice">${t(`<b>درست رخ کے لیے:</b> فون کو ہتھیلی پر سیدھا لٹا کر رکھیں · لوہے، مقناطیس، اسپیکر اور گاڑی سے دور رہیں · سوئی غلط لگے تو فون کو ہوا میں ∞ (آٹھ) کی شکل میں ۲–۳ بار گھمائیں۔<br>یہ رخ فون کے اندر ہی حساب ہوتا ہے — کوئی فیس نہیں، کوئی سرور نہیں، جگہ ایک بار معلوم ہو جائے تو انٹرنیٹ کے بغیر بھی ہمیشہ چلتا ہے۔ فون کا سینسر چند ڈگری کا فرق دے سکتا ہے؛ مسجد کی سمت سے ملا کر تسلی کر لیں۔`,
        `<b>For an accurate direction:</b> hold the phone flat on your palm · stay away from iron, magnets, speakers and cars · if the needle looks wrong, move the phone in a figure-8 two or three times.<br>The direction is calculated on the phone itself — no fee, no server; once the location is set it always works, even without internet. Phone sensors can be off by a few degrees; compare with a nearby mosque.`)}</div>
    </div>`;
    const setLoc = (l) => { store.set("qibla.loc", { ...l, at: Date.now() }); screenQibla(); };
    $("#qCity").onchange = (e) => { const c = CITIES[+e.target.value]; if (c) setLoc({ lat: c[2], lon: c[3], city: [c[0], c[1]], src: "city" }); };
    $("#qGps").onclick = () => {
      if (!navigator.geolocation) { toast(t("اس ڈیوائس پر GPS دستیاب نہیں — شہر منتخب کریں", "GPS isn't available — choose a city")); return; }
      const b = $("#qGps"); b.disabled = true; b.textContent = t("جگہ معلوم ہو رہی ہے…", "Finding your location…");
      navigator.geolocation.getCurrentPosition((pos) => {
        const lat = pos.coords.latitude, lon = pos.coords.longitude, c = nearestCity(lat, lon);
        setLoc({ lat, lon, city: c ? [c[0], c[1]] : null, src: "gps" });
        toast(t("جگہ مل گئی", "Location found"));
      }, () => {
        b.disabled = false; b.textContent = "📍 " + t("دوبارہ کوشش کریں", "Try again");
        if (NATIVE && !NATIVE.speak) { toast(t("GPS کے لیے ایپ کا نیا ورژن (1.2) انسٹال کریں — ابھی شہر منتخب کریں", "Install app version 1.2 for GPS — choose a city for now")); return; }
        toast(t("جگہ معلوم نہیں ہو سکی — فون کی Location آن کریں اور اجازت دیں، یا نیچے سے شہر منتخب کریں", "Couldn't get your location — turn on Location and allow it, or choose a city below"));
      }, { enableHighAccuracy: false, timeout: 20000, maximumAge: 30 * 60 * 1000 });
    };
    if (bearing == null) return;
    // Start listening straight away (Android). iPhone/iPad need a tap to allow the compass → the button.
    $("#qStart").onclick = async () => {
      try {
        const DOE = window.DeviceOrientationEvent;
        if (DOE && typeof DOE.requestPermission === "function") { const r = await DOE.requestPermission(); if (r !== "granted") { noSensor(); return; } }
      } catch (e) { /* not needed on this device */ }
      stopQibla(); startCompass(bearing);
    };
    startCompass(bearing);
  }
  function noSensor() {
    const s = $("#qStatus"); if (!s) return;
    s.className = "qstatus warn";
    s.innerHTML = t("اس ڈیوائس میں قطب نما (compass sensor) نہیں ملا — لیپ ٹاپ اور کچھ سستے فونز میں نہیں ہوتا۔ اوپر کا نقشہ «شمال» کو اوپر رکھ کر قبلہ دکھا رہا ہے: کسی اور قطب نما یا مسجد کی مدد سے شمال معلوم کر کے سبز سوئی کی سمت دیکھیں۔",
      "No compass sensor was found on this device (laptops and some low-cost phones don't have one). The dial shows the Qibla with North at the top: find North with another compass or a nearby mosque, then follow the green needle.");
  }
  function startCompass(bearing) {
    qb.on = true; qb.aligned = false; let got = false;
    const useAbs = "ondeviceorientationabsolute" in window;
    qb.evt = useAbs ? "deviceorientationabsolute" : "deviceorientation";
    qb.handler = (e) => {
      let h = null;
      if (typeof e.webkitCompassHeading === "number" && !isNaN(e.webkitCompassHeading)) h = e.webkitCompassHeading;
      else if ((useAbs || e.absolute === true) && e.alpha != null) h = 360 - e.alpha;
      if (h == null) return;
      const sa = (screen.orientation && typeof screen.orientation.angle === "number") ? screen.orientation.angle : (window.orientation || 0);
      h = (h + sa + 360) % 360;
      // smooth on the circle so the needle doesn't jump between 359° and 0°
      qb.sx = qb.sx * 0.82 + Math.cos(h * RAD) * 0.18; qb.sy = qb.sy * 0.82 + Math.sin(h * RAD) * 0.18;
      qb.h = (Math.atan2(qb.sy, qb.sx) / RAD + 360) % 360;
      if (!got) { got = true; const sb = $("#qStart"); if (sb) sb.hidden = true; }
    };
    window.addEventListener(qb.evt, qb.handler, true);
    setTimeout(() => { if (qb.on && !got && route.name === "qibla") noSensor(); }, 2500);
    const loop = () => {
      if (!qb.on) return;
      if (qb.h != null) {
        const dial = $("#dial"); if (!dial) { stopQibla(); return; }
        dial.style.transform = `rotate(${-qb.h}deg)`;
        const hd = $("#qHead"); if (hd) hd.textContent = N(Math.round(qb.h)) + "°";
        const diff = ((bearing - qb.h + 540) % 360) - 180; // −180…180
        const ok = Math.abs(diff) <= 4;
        const st = $("#qStatus");
        if (st) {
          st.className = "qstatus" + (ok ? " ok" : "");
          st.textContent = ok ? t("✓ آپ قبلہ رخ ہیں", "✓ You are facing the Qibla")
            : diff > 0 ? t(`دائیں طرف گھومیں ${N(Math.round(Math.abs(diff)))}°`, `Turn right ${Math.round(Math.abs(diff))}°`)
            : t(`بائیں طرف گھومیں ${N(Math.round(Math.abs(diff)))}°`, `Turn left ${Math.round(Math.abs(diff))}°`);
        }
        $("#dialWrap").classList.toggle("ok", ok);
        if (ok && !qb.aligned) vibrate([40, 50, 40]);
        qb.aligned = ok;
      }
      qb.raf = requestAnimationFrame(loop);
    };
    qb.raf = requestAnimationFrame(loop);
  }

  /* ================= SAVED ================= */
  function screenSaved(params) {
    const tab = params.tab || store.get("savedTab", "tasbeeh");
    store.set("savedTab", tab);
    const sessions = getSessions(); // expiry check runs here too
    const ayat = store.get("bm.ayah", []);
    const hadith = store.get("bm.hadith", []);
    let body = "";
    if (tab === "tasbeeh") {
      body = `<div class="notice">${t("۳۰ دن سے زیادہ غیر استعمال شدہ تسبیحات <b>ایپ کھلنے یا اس فہرست کو کھولنے پر</b> خود حذف ہو جاتی ہیں (پس منظر میں کوئی سروس نہیں چلتی)۔ جن کو «ہمیشہ محفوظ» کیا جائے وہ کبھی خود حذف نہیں ہوتیں۔",
        "Tasbeehs unused for more than 30 days are removed <b>when the app or this list is opened</b> (nothing runs in the background). Those marked Keep Forever are never removed automatically.")}</div>` +
        (sessions.length ? sessions.map((s) => {
          const left = s.keepForever ? null : Math.max(0, C.TASBEEH_EXPIRY_DAYS - Math.floor((Date.now() - s.updatedAt) / DAY));
          return `<div class="sess">
            <div class="top"><span class="nm">${esc(s.name)}</span><span class="cnt">${s.count}</span></div>
            <div class="meta">${t("بنائی گئی: ", "Created: ")}${esc(fmtDate(s.createdAt))} · ${t("آخری استعمال: ", "Last used: ")}${esc(fmtDateTime(s.updatedAt))}${s.target ? " · " + t("ہدف ", "Target ") + N(s.target) : ""}<br>${s.keepForever ? t("ہمیشہ محفوظ ★", "Kept forever ★") : t(`${N(left)} دن بعد خود حذف ہو گی (اگر استعمال نہ ہوئی)`, `Removed in ${left} days if not used`)}</div>
            <div class="acts">
              <button class="btn green" data-res="${s.id}">${t("جاری رکھیں", "Continue")}</button>
              <button class="btn ${s.keepForever ? "keep-on" : ""}" data-keep="${s.id}">${s.keepForever ? t("★ ہمیشہ محفوظ", "★ Kept forever") : t("☆ ہمیشہ محفوظ رکھیں", "☆ Keep forever")}</button>
              <button class="btn danger" data-del="${s.id}">${t("حذف", "Delete")}</button>
            </div></div>`;
        }).join("") : `<div class="empty">${t("کوئی محفوظ تسبیح نہیں۔ تسبیح کی اسکرین پر «محفوظ کریں» دبائیں۔", "No saved tasbeehs. Tap Save on the Tasbeeh screen.")}</div>`);
    } else if (tab === "ayat") {
      body = ayat.length ? ayat.map((a, i) => `<article class="rcard">
          <div class="ar quran" style="font-size:22px">${esc(a.ar)}</div><div class="ur" ${U}>${esc(a.ur)}</div>
          <div class="actions"><span class="ref">${esc(ayahRef(a))}</span>
          <button class="rbtn" data-oa="${i}">${t("کھولیں", "Open")}</button><button class="rbtn" data-ra="${i}">${t("ہٹائیں", "Remove")}</button></div></article>`).join("")
        : `<div class="empty">${t("کوئی آیت محفوظ نہیں۔ قرآن میں کسی آیت پر «محفوظ کریں» دبائیں۔", "No saved ayahs. Tap Save on any ayah in the Quran.")}</div>`;
    } else {
      body = hadith.length ? hadith.map((h, i) => `<article class="rcard">
          <div class="ar" style="font-size:21px">${esc(h.ar)}</div>${h.ur ? `<div class="ur" ${U}>${esc(h.ur)}</div>` : ""}
          <div class="actions"><span class="ref">${esc(hadithRef(h))}</span>
          <button class="rbtn" data-sh2="${i}">${ICON.share} ${t("شیئر", "Share")}</button><button class="rbtn" data-rh="${i}">${t("ہٹائیں", "Remove")}</button></div></article>`).join("")
        : `<div class="empty">${t("کوئی حدیث محفوظ نہیں۔", "No saved hadith.")}</div>`;
    }
    view().innerHTML = topbar(t("محفوظ شدہ", "Saved Items")) + `<div class="view">
      <div class="chips" role="group" aria-label="${t("قسم", "Type")}">
        <button class="chip" data-tab="tasbeeh" aria-pressed="${tab === "tasbeeh"}">${t("تسبیحات", "Tasbeehs")} (${N(sessions.length)})</button>
        <button class="chip" data-tab="ayat" aria-pressed="${tab === "ayat"}">${t("آیات", "Ayahs")} (${N(ayat.length)})</button>
        <button class="chip" data-tab="hadith" aria-pressed="${tab === "hadith"}">${t("احادیث", "Hadith")} (${N(hadith.length)})</button>
      </div>
      ${body}
      <p class="small muted">${t("تمام ریکارڈ صرف اسی فون/براؤزر میں محفوظ ہیں۔ براؤزر ڈیٹا صاف کرنے یا ایپ ان انسٹال کرنے سے یہ مٹ سکتے ہیں۔", "All records are stored only on this phone/browser. Clearing browser data or uninstalling the app can erase them.")}</p>
    </div>`;
    document.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => go("saved", { tab: b.dataset.tab }, false));
    document.querySelectorAll("[data-res]").forEach((b) => b.onclick = () => { resumeSession(b.dataset.res); go("tasbeeh"); });
    document.querySelectorAll("[data-keep]").forEach((b) => b.onclick = () => {
      const list = getSessions(); const s = list.find((x) => x.id === b.dataset.keep); s.keepForever = !s.keepForever; saveSessions(list);
      toast(s.keepForever ? t("اب یہ ہمیشہ محفوظ رہے گی", "This will now be kept forever") : t("خودکار حذف دوبارہ فعال", "Automatic removal turned back on")); screenSaved({ tab });
    });
    document.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => {
      const s = getSessions().find((x) => x.id === b.dataset.del);
      confirmBox({ title: t("تسبیح حذف کریں؟", "Delete this tasbeeh?"), body: t(`«${s.name}» (${s.count}) مستقل طور پر حذف ہو جائے گی۔`, `“${s.name}” (${s.count}) will be deleted permanently.`), ok: t("حذف کریں", "Delete"), danger: true, onOk() {
        saveSessions(getSessions().filter((x) => x.id !== s.id));
        const c = getCurrent(); if (c.id === s.id) { c.id = null; setCurrent(c); }
        screenSaved({ tab });
      } });
    });
    document.querySelectorAll("[data-oa]").forEach((b) => b.onclick = () => { const a = ayat[+b.dataset.oa]; go("surah", { n: a.s, ayah: a.a }); });
    document.querySelectorAll("[data-ra]").forEach((b) => b.onclick = () => { ayat.splice(+b.dataset.ra, 1); store.set("bm.ayah", ayat); screenSaved({ tab }); });
    document.querySelectorAll("[data-rh]").forEach((b) => b.onclick = () => { hadith.splice(+b.dataset.rh, 1); store.set("bm.hadith", hadith); screenSaved({ tab }); });
    document.querySelectorAll("[data-sh2]").forEach((b) => b.onclick = () => { const h = hadith[+b.dataset.sh2]; shareSheet({ kind: "hadith", ar: h.ar, ur: h.ur, ref: hadithRef(h), text: hadithText(h) }); });
  }

  /* ================= ABOUT ================= */
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; });
  function screenAbout() {
    view().innerHTML = topbar(t("ایپ کے بارے میں", "About the App")) + `<div class="view">
      <section class="about-dua">
        <h3 ${U}>دعائے مغفرت</h3>
        <p ${U}>اس ایپ کو استعمال کرنے والے تمام حضرات سے گزارش ہے کہ میرے والدِ محترم <b style="color:var(--gold-soft)">محمد عاشق مرحوم</b> کے لیے دعائے مغفرت فرمائیں۔</p>
        <p ${U}>اللہ تعالیٰ ان کی مغفرت فرمائے، ان پر اپنی رحمت نازل فرمائے اور انہیں جنت الفردوس میں اعلیٰ مقام عطا فرمائے۔ آمین۔</p>
        ${LANG === "en" ? `<p class="en-dua">I humbly request everyone who uses this app to pray for the forgiveness of my respected late father, <b>Muhammad Ashiq</b>. May Allah forgive him, send His mercy upon him, and grant him a high place in Jannat-ul-Firdaus. Ameen.</p>` : ""}
      </section>

      <div class="card">
        <b style="color:var(--gold)">${t("ایپ ڈاؤن لوڈ کریں", "Download the App")}</b>
        ${C.APP_DOWNLOAD_URL
          ? `<p class="small" style="margin:4px 0 8px">${t("ایک بار دبائیں، ڈاؤن لوڈ شروع ہو جائے گا:", "Tap once and the download starts:")}</p><a class="btn gold block" href="${esc(C.APP_DOWNLOAD_URL)}" target="_blank" rel="noopener noreferrer" download="${esc(C.APP_DOWNLOAD_NAME || "Noor-e-Tasbeeh.apk")}">${ICON.download} <span class="ltr">${esc(C.APP_DOWNLOAD_NAME || "Noor-e-Tasbeeh.apk")}</span></a>`
          : `<p class="small muted" style="margin:4px 0 0">${t("ڈاؤن لوڈ لنک ابھی دستیاب نہیں۔ APK بننے اور اپ لوڈ ہونے کے بعد یہاں لنک آئے گا۔", "The download link isn't available yet. It will appear here once the APK is built and uploaded.")}</p>`}
        ${NATIVE ? "" : `<button class="btn block" id="installBtn" style="margin-top:8px">${ICON.download} ${t("اس فون پر انسٹال کریں (ویب ایپ)", "Install on this phone (web app)")}</button>
        <p class="small muted" style="margin:6px 0 0">${t("ویب ایپ (PWA) انسٹال کرنے سے ہوم اسکرین پر آئیکن آ جاتا ہے، مگر یہ مکمل APK جیسی نہیں ہوتی۔", "Installing the web app (PWA) adds an icon to your home screen, but it isn't the same as a full APK.")}</p>`}
      </div>

      <div class="card">
        <b style="color:var(--gold)">${t("رابطہ", "Contact")}</b>
        <p class="small" style="margin:4px 0 8px">${t("کسی غلطی، مشورے یا سوال کے لیے ای میل کریں:", "For any mistake, suggestion or question, please email:")}</p>
        <a class="btn block" href="mailto:${esc(C.CONTACT_EMAIL)}?subject=${encodeURIComponent("Noor-e-Tasbeeh")}"><span class="ltr">${esc(C.CONTACT_EMAIL)}</span></a>
      </div>

      <div class="card small">
        <b style="color:var(--gold)">${t("رازداری", "Privacy")}</b><br>
        ${t("کوئی اکاؤنٹ نہیں، کوئی اشتہار نہیں، کوئی ذاتی معلومات جمع نہیں ہوتیں۔ ایپ صرف گمنام گنتی کرتی ہے (کتنے لوگ ایپ کھولتے ہیں اور کون سا حصہ)، بغیر کوکیز اور بغیر کسی کی پہچان کے (GoatCounter)۔ تسبیح، پیش رفت اور محفوظ آیات/احادیث صرف آپ کے فون میں رہتی ہیں۔ براؤزر ڈیٹا صاف کرنے یا ایپ ان انسٹال کرنے سے یہ ریکارڈ مٹ سکتے ہیں۔ قرآن/حدیث لوڈ کرتے وقت صرف متعلقہ صفحے کی درخواست ان مفت سرورز کو جاتی ہے۔ قبلہ کے لیے آپ کی جگہ صرف اسی فون میں رہتی ہے، کہیں نہیں بھیجی جاتی۔",
          "No account, no ads, no personal data collected. The app only keeps an anonymous count (how many people open it and which sections), with no cookies and nothing that identifies anyone (GoatCounter). Tasbeeh counts, progress and saved ayahs/hadith stay on your phone. Clearing browser data or uninstalling the app can erase these records. When Quran or Hadith text loads, only the request for that page goes to these free servers. Your location for the Qibla stays on this phone and is never sent anywhere.")}
      </div>
      <p class="small muted" style="text-align:center">${C.appName} · ${t("ورژن", "Version")} ${C.version}</p>
    </div>`;
    if ($("#installBtn")) $("#installBtn").onclick = async () => {
      if (installPrompt) { installPrompt.prompt(); try { await installPrompt.userChoice; } catch (e) {} installPrompt = null; }
      else toast(t("براؤزر مینو (⋮) میں «Add to Home screen / Install app» دبائیں", "Open the browser menu (⋮) and tap “Add to Home screen / Install app”"));
    };
  }

  /* ================= wiring ================= */
  const SCREENS = {
    home: screenHome, tasbeeh: screenTasbeeh, quran: screenQuran, surah: screenSurah,
    hadith: screenHadith, hsection: screenHSection, daily: screenDaily,
    "azkar-morning": () => screenAzkar("morning"), "azkar-evening": () => screenAzkar("evening"),
    "azkar-prayer": () => screenAzkar("prayer"), saved: screenSaved, about: screenAbout,
    mushaf: screenMushaf, qibla: screenQibla, names: screenNames,
    namaz: screenNamaz, namazpage: screenNamazPage
  };
  document.addEventListener("click", (e) => {
    const l = e.target.closest("[data-lang]");
    if (l) { e.preventDefault(); setLang(l.dataset.lang); return; }
    const g = e.target.closest("[data-go]");
    if (g) { e.preventDefault(); go(g.dataset.go, {}); return; }
    if (e.target.closest("[data-back]")) { e.preventDefault(); back(); }
  });
  /* Laptop mouse: chip rows (e.g. hadith books) scroll sideways with the wheel and by dragging */
  document.addEventListener("wheel", (e) => {
    const row = e.target.closest && e.target.closest(".chips");
    if (!row || row.scrollWidth <= row.clientWidth + 1 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const before = row.scrollLeft;
    row.scrollLeft += e.deltaY;
    if (row.scrollLeft !== before) e.preventDefault();
  }, { passive: false });
  {
    let drag = null;
    document.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      const row = e.target.closest && e.target.closest(".chips");
      if (row && row.scrollWidth > row.clientWidth + 1) drag = { row, x: e.clientX, left: row.scrollLeft, moved: false };
    });
    document.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 5) drag.moved = true;
      if (drag.moved) drag.row.scrollLeft = drag.left - dx;
    });
    document.addEventListener("pointerup", () => {
      if (drag && drag.moved) { const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); }; document.addEventListener("click", stop, { capture: true, once: true }); setTimeout(() => document.removeEventListener("click", stop, true), 50); }
      drag = null;
    });
  }

  /* Laptop / desktop keyboard on the Tasbeeh screen:
     Space, Enter, + (also = and numpad +), Arrow Up → +1 ;  − (minus, numpad −), Arrow Down → −1 */
  function tasbeehKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return 0;
    const k = e.key, c = e.code;
    if (c === "Space" || k === " " || k === "Enter" || k === "+" || k === "=" || c === "NumpadAdd" || k === "ArrowUp") return 1;
    if (k === "-" || k === "_" || k === "−" || c === "NumpadSubtract" || c === "Minus" || k === "ArrowDown") return -1;
    return 0;
  }
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeSheet(); return; }
    if (route.name === "mushaf" && !$("#overlay") && !(document.activeElement && document.activeElement.tagName === "INPUT")) {
      const pg = route.params.page || 1;
      if (e.key === "ArrowLeft" && pg < 604) { e.preventDefault(); go("mushaf", { page: pg + 1 }, false); }
      else if (e.key === "ArrowRight" && pg > 1) { e.preventDefault(); go("mushaf", { page: pg - 1 }, false); }
      return;
    }
    if (route.name === "namazpage" && NB && !$("#overlay") && !(document.activeElement && document.activeElement.tagName === "INPUT")) {
      const bp = route.params.bp || NB.firstBookPage;
      if (e.key === "ArrowLeft" && bp < NB.lastBookPage) { e.preventDefault(); go("namazpage", { bp: bp + 1 }, false); }
      else if (e.key === "ArrowRight" && bp > NB.firstBookPage) { e.preventDefault(); go("namazpage", { bp: bp - 1 }, false); }
      return;
    }
    if (route.name !== "tasbeeh" || $("#overlay")) return;
    const a = document.activeElement;
    if (a && (a.id === "tsbName" || a.tagName === "INPUT" || a.tagName === "TEXTAREA")) return;
    const d = tasbeehKey(e);
    if (!d) return;
    e.preventDefault();
    if (e.repeat) return; // holding a key down must not count many times
    const b = d > 0 ? $("#tsbTap") : $("#tsbMinus");
    if (b) { b.click(); b.classList.add("kpress"); setTimeout(() => b.classList.remove("kpress"), 120); }
  });

  // Android back button: close a sheet, else go back a screen; false on the home screen (app closes)
  window.__ntBack = () => {
    if ($("#overlay")) { closeSheet(); return true; }
    if (route.name !== "home") { back(); return true; }
    return false;
  };

  // Expose pure helpers for tests
  window.__NT = { pruneSessions, dailyPick, localDayKey, normAr, qiblaBearing, distKm, juzOfPage, tasbeehKey, voice };

  // Startup: language, expiry check on open, first screen
  applyLang();
  getSessions();
  const start = (location.hash || "").replace("#", "");
  go(SCREENS[start] && !["surah", "hsection"].includes(start) ? start : "home", {}, false);
  stats.platformOncePerDay();
  window.__NT.player = player;
  window.__NT.nzPageUrl = nzPageUrl;
  window.__NT.makeCard = makeCard; window.__NT.shareTail = shareTail; window.__NT.imgCaption = imgCaption;
  // APK: recitation still running in the background (e.g. the app was closed and opened again) — show where it is
  if (player.native) {
    try {
      const st = JSON.parse(nativeCall("audioState") || "null");
      if (st && st.active) { player.ns = st; go("surah", { n: st.s, ayah: st.a }); }
    } catch (e) {}
  }

  // Service worker (only works on real hosting; ignored in previews)
  if ("serviceWorker" in navigator && location.protocol === "https:" && !/claude|anthropic/.test(location.hostname)) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
