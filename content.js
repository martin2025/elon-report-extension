(function () {
  if (!document.documentElement || !(document.documentElement instanceof HTMLElement)) return;
  if (window.__ERE_INITIALIZED__) return;
  window.__ERE_INITIALIZED__ = true;

  const ERE_VERSION = chrome.runtime?.getManifest?.()?.version || "1.5.1";
  const ALLOWED_BANNER_DELAYS = [0, 1, 2, 5, 10, 15, 30, -1];
  const STRIP_HEIGHT_PX = 28;
  const STRIP_TRANSITION = "0.5s cubic-bezier(0.22, 1, 0.36, 1)";
  const HUD_LOADING_HTML = `<svg class="ere-hud-spinner" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="6" stroke="rgba(201, 162, 39, 0.25)" stroke-width="2.2" /><path d="M14 8a6 6 0 0 0-6-6" stroke="#c9a227" stroke-width="2.2" stroke-linecap="round" /></svg>`;

  function normalizeBannerDelay(val) {
    if (val === undefined || val === null || val === "") return -1;
    const n = Number(val);
    return ALLOWED_BANNER_DELAYS.includes(n) ? n : -1;
  }

  function getBaseDomain(hostname, pathname) {
    const cleanHost = (hostname || "").toLowerCase().replace(/^www\./, "");
    if (cleanHost === "reddit.com" || cleanHost.endsWith(".reddit.com")) {
      const match = (pathname || "").match(/^\/r\/([a-zA-Z0-9_]+)/i);
      if (match && match[1]) {
        return `reddit.com/r/${match[1].toLowerCase()}`;
      }
      return "reddit.com";
    }
    return cleanHost;
  }

  const state = {
    isPaused: false,
    bitcointalkDarkTheme: false,
    btcPriceDisplay: "off",
    btcPriceData: null,
    showSnow: true,
    showLights: true,
    category: null,
    categoryId: null,
    isPillarLocked: false,
    ranking: { rank: null, unique_visitors_24h: 0, total_category_domains_24h: 0 },
    isBannerOpen: false,
    currentVisitId: null,
    dwellAccumMs: 0,
    dwellVisibleSince: null,
    stripToggleShortcut: "Alt+E",
    bannerAutoHideDelay: -1
  };

  const BTT_DARK_CSS = `
    html, body {
      background-color: #0f172a !important;
      color: #cbd5e1 !important;
      min-height: 100vh;
    }
    a:link, a:visited {
      color: #60a5fa !important;
    }
    a:hover {
      color: #93c5fd !important;
    }
    .windowbg, #preview_body, div#preview_body {
      background-color: #1e293b !important;
      color: #cbd5e1 !important;
    }
    .windowbg2 {
      background-color: #182234 !important;
      color: #cbd5e1 !important;
    }
    .windowbg3 {
      background-color: #1e293b !important;
      color: #cbd5e1 !important;
    }
    .catbg, .catbg2, .catbg3, tr.catbg td, tr.catbg2 td, tr.catbg3 td {
      background-color: #1e293b !important;
      color: #f8fafc !important;
      background-image: none !important;
    }
    .titlebg, .titlebg2, tr.titlebg td, tr.titlebg2 td, tr.titlebg th, tr.titlebg2 th, #preview_subject, td#preview_subject {
      background-color: #334155 !important;
      color: #f8fafc !important;
      background-image: none !important;
    }
    .bordercolor, .tborder {
      background-color: #334155 !important;
      border: 1px solid #334155 !important;
    }
    #topic_summary, #topic_summary table, #topic_summary tbody, #topic_summary tr, #topic_summary td {
      background-color: #1e293b !important;
      color: #cbd5e1 !important;
    }
    #topic_summary .windowbg2, #topic_summary tr.windowbg2 td {
      background-color: #182234 !important;
      color: #cbd5e1 !important;
    }
    #topic_summary .catbg, #topic_summary .catbg2, #topic_summary .catbg3,
    #topic_summary tr.catbg td, #topic_summary tr.catbg2 td, #topic_summary tr.catbg3 td {
      background-color: #1e293b !important;
      color: #f8fafc !important;
      background-image: none !important;
    }
    #topic_summary .titlebg, #topic_summary tr.titlebg td {
      background-color: #334155 !important;
      color: #f8fafc !important;
      background-image: none !important;
    }
    #quickReplyOptions, #quickReplyOptions table, #quickReplyOptions td, #quickReplyOptions tr {
      background-color: #1e293b !important;
      color: #cbd5e1 !important;
      border-color: #334155 !important;
    }
    #quickReplyOptions .catbg, #quickReplyOptions .titlebg {
      background-color: #334155 !important;
      color: #f8fafc !important;
      background-image: none !important;
    }
    .maintab_back, .maintab_active_back,
    .maintab_left, .maintab_right,
    .maintab_active_left, .maintab_active_right,
    .mirrortab_back, .mirrortab_active_back,
    .mirrortab_left, .mirrortab_right,
    .mirrortab_active_left, .mirrortab_active_right {
      background-color: #1e293b !important;
      background-image: none !important;
      border-color: #475569 !important;
    }
    .maintab_active_back, .maintab_active_left, .maintab_active_right,
    .mirrortab_active_back, .mirrortab_active_left, .mirrortab_active_right {
      background-color: #334155 !important;
    }
    .maintab_back a, .maintab_left a, .maintab_right a,
    .mirrortab_back a, .mirrortab_left a, .mirrortab_right a {
      color: #94a3b8 !important;
      font-weight: 700 !important;
      text-decoration: none !important;
      text-shadow: none !important;
    }
    .maintab_back a:hover, .mirrortab_back a:hover {
      color: #f8fafc !important;
      text-decoration: none !important;
    }
    .maintab_active_back a, .maintab_active_left a, .maintab_active_right a,
    .mirrortab_active_back a, .mirrortab_active_left a, .mirrortab_active_right a {
      color: #60a5fa !important;
      font-weight: 800 !important;
      text-decoration: none !important;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8) !important;
    }
    textarea, select, button, input:not([type="checkbox"]):not([type="radio"]) {
      background-color: #1e293b !important;
      color: #f8fafc !important;
      border: 1px solid #475569 !important;
    }
    textarea:focus, input:focus, select:focus {
      outline: none !important;
      border-color: #60a5fa !important;
      box-shadow: 0 0 0 1px #60a5fa !important;
    }
    select option {
      background-color: #1e293b !important;
      color: #f8fafc !important;
    }
    input[type="submit"], input[type="button"], input[type="reset"], button {
      cursor: pointer;
    }
    input[type="submit"]:hover, input[type="button"]:hover, button:hover {
      background-color: #334155 !important;
      border-color: #60a5fa !important;
      color: #ffffff !important;
    }
    img[style*="bbc_bg.gif"] {
      background-image: none !important;
      background-color: #334155 !important;
      border-radius: 3px;
    }
    .post, .inner, .keyinfo, .smalltext, .middletext, .nav, td, #preview_body, #preview_subject, #topic_summary, td[id^="msg"] {
      color: #cbd5e1 !important;
    }
    form[action*="action=pm"] .windowbg, form[action*="action=pm"] .windowbg2, form[action*="action=pm"] td[class^="windowbg"], form[action*="action=pm"] .signature {
      background-color: #0f172a !important;
      color: #cbd5e1 !important;
    }
    form[action*="action=post"] .windowbg, form#postmodify .windowbg {
      background-color: #1e293b !important;
      color: #cbd5e1 !important;
    }
    form[action*="action=post"] .windowbg2, form#postmodify .windowbg2 {
      background-color: #182234 !important;
      color: #cbd5e1 !important;
    }
    .quote, .quoteheader, blockquote, div.quote, td.quote, .code, .codeheader {
      background-color: #020617 !important;
      border: 1px solid #475569 !important;
      color: #cbd5e1 !important;
    }
    .quoteheader, .codeheader {
      color: #94a3b8 !important;
      font-weight: 700 !important;
    }
    abbr, acronym, span[title], span[style*="border-bottom"], span[style*="dotted"], *[style*="border-bottom"], *[style*="dotted"] {
      border-bottom-color: #94a3b8 !important;
    }
    abbr, acronym, span[title] {
      border-bottom: 1px dotted #94a3b8 !important;
      text-decoration: none !important;
    }
    .smalltext, .middletext {
      color: #94a3b8 !important;
    }
    .smalltext i, .smalltext em {
      color: #cbd5e1 !important;
    }
    hr, .hrcolor {
      background-color: #334155 !important;
      color: #334155 !important;
      border-color: #334155 !important;
      height: 1px !important;
      border: 0 !important;
    }
    .error {
      color: #f87171 !important;
      font-weight: bold !important;
    }
    .highlight {
      background-color: #854d0e !important;
      color: #fef08a !important;
    }
  `;

  function applyBitcointalkDarkTheme(enabled) {
    if (!window.location.hostname.includes("bitcointalk.org")) return;
    try {
      if (enabled) {
        localStorage.setItem("ere_btt_dark_theme", "1");
      } else {
        localStorage.removeItem("ere_btt_dark_theme");
      }
    } catch (_) {}

    let styleEl = document.getElementById("ere-btt-dark-theme");
    if (enabled) {
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "ere-btt-dark-theme";
        styleEl.textContent = BTT_DARK_CSS;
        (document.head || document.documentElement).appendChild(styleEl);
      }
    } else {
      styleEl?.remove();
      document.getElementById("ere-btt-dark-theme-boot")?.remove();
    }
  }

  const host = document.createElement("div");
  host.id = "ere-extension-host";
  document.documentElement.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });

  const criticalStyle = document.createElement("style");
  criticalStyle.textContent = `
    :host {
      all: initial !important;
      display: block !important;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif !important;
      font-size: 13px !important;
      line-height: 1.4 !important;
      font-style: normal !important;
      font-stretch: normal !important;
      letter-spacing: normal !important;
      word-spacing: normal !important;
      text-transform: none !important;
      -webkit-font-smoothing: auto !important;
      text-rendering: auto !important;
      color: #e2e8f0 !important;
      box-sizing: border-box !important;
    }
    .ere-hud-pill {
      position: fixed !important;
      top: 0 !important;
      left: 0 !important;
      right: 0 !important;
      width: 100vw !important;
      max-width: none !important;
      z-index: 2147483647 !important;
      display: grid !important;
      grid-template-columns: 1fr auto 1fr !important;
      align-items: center !important;
      box-sizing: border-box !important;
      height: 28px !important;
      padding: 0 14px !important;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif !important;
      font-size: 13px !important;
      font-style: normal !important;
      font-stretch: normal !important;
      letter-spacing: normal !important;
      word-spacing: normal !important;
      text-transform: none !important;
      -webkit-font-smoothing: auto !important;
      text-rendering: auto !important;
      transform: translateY(calc(-100% - 10px));
      opacity: 0;
      pointer-events: none;
    }
    .ere-hud-pill * {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif !important;
      letter-spacing: normal !important;
      word-spacing: normal !important;
      font-style: normal !important;
      font-stretch: normal !important;
      -webkit-font-smoothing: auto !important;
      text-rendering: auto !important;
    }
    .ere-hud-pill.is-strip-open {
      transform: translateY(0);
      opacity: 1;
      pointer-events: auto;
    }
    .ere-hud-spinner {
      display: inline-block !important;
      width: 14px !important;
      height: 14px !important;
      min-width: 14px !important;
      min-height: 14px !important;
      animation: ere-hud-spin 0.85s linear infinite !important;
      flex-shrink: 0 !important;
    }
    @keyframes ere-hud-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
  `;
  shadow.appendChild(criticalStyle);

  const styleLink = document.createElement("link");
  styleLink.rel = "stylesheet";
  styleLink.href = chrome.runtime.getURL("styles.css");
  shadow.appendChild(styleLink);

  let stripOffsetStyle = document.getElementById("ere-top-strip-offset");
  if (!stripOffsetStyle) {
    stripOffsetStyle = document.createElement("style");
    stripOffsetStyle.id = "ere-top-strip-offset";
    stripOffsetStyle.textContent = `
      html {
        transition: margin-top ${STRIP_TRANSITION} !important;
      }
      html.ere-strip-active {
        margin-top: ${STRIP_HEIGHT_PX}px !important;
      }
      [data-ere-shifted="1"] {
        transition: top ${STRIP_TRANSITION}, margin-top ${STRIP_TRANSITION} !important;
      }
    `;
    (document.head || document.documentElement).appendChild(stripOffsetStyle);
  }

  const shiftedTopEls = new Map();
  let shiftRescanTimer = null;

  function restoreShiftedElements() {
    if (shiftRescanTimer) {
      clearTimeout(shiftRescanTimer);
      shiftRescanTimer = null;
    }
    for (const [el, prev] of shiftedTopEls.entries()) {
      try {
        if (prev.inlineTop) {
          el.style.setProperty("top", prev.inlineTop, prev.inlineTopPrio || "");
        } else {
          el.style.removeProperty("top");
        }
        el.removeAttribute("data-ere-shifted");
      } catch (_) {}
    }
    shiftedTopEls.clear();
  }

  function hasShiftedAncestor(el) {
    let cur = el.parentElement;
    while (cur && cur !== document.documentElement) {
      if (shiftedTopEls.has(cur)) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function shiftFixedTopElements() {
    if (!state.isBannerOpen || !document.body) return;
    const vh = window.innerHeight || 900;
    const vw = window.innerWidth || 1280;

    const candidates = new Set();
    const probeXs = [12, 28, 48, 96, Math.round(vw * 0.25), Math.round(vw * 0.5), Math.round(vw * 0.75), vw - 48, vw - 16];
    const probeYs = [2, 12, 24, 34, 46, 68];
    if (typeof document.elementsFromPoint === "function") {
      for (const rawX of probeXs) {
        const px = Math.min(vw - 1, Math.max(0, rawX));
        for (const py of probeYs) {
          if (py >= vh) continue;
          try {
            const stack = document.elementsFromPoint(px, py);
            for (const node of stack) {
              if (!node || node === host || host.contains(node)) continue;
              let cur = node;
              while (cur && cur !== document.body && cur !== document.documentElement) {
                candidates.add(cur);
                cur = cur.parentElement;
              }
            }
          } catch (_) {}
        }
      }
    }

    document.querySelectorAll('header, nav, [role="banner"], [role="navigation"], [aria-label="Facebook"], a[href="/"], body > div, body > div > div').forEach((el) => {
      if (!el || el === host || host.contains(el)) return;
      candidates.add(el);
      let p = el.parentElement;
      let depth = 0;
      while (p && p !== document.body && p !== document.documentElement && depth < 5) {
        candidates.add(p);
        p = p.parentElement;
        depth++;
      }
    });

    for (const el of candidates) {
      if (shiftedTopEls.has(el)) continue;
      if (el === host || el === document.documentElement || el === document.body) continue;
      if (host.contains(el)) continue;
      if (hasShiftedAncestor(el)) continue;

      let cs;
      try {
        cs = window.getComputedStyle(el);
      } catch (_) {
        continue;
      }
      if (!cs) continue;
      if (cs.position !== "fixed" && cs.position !== "sticky") continue;
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) continue;

      const rect = el.getBoundingClientRect();
      if (rect.height <= 0 || rect.width <= 0) continue;
      if (rect.top < -4 || rect.top > 110) continue;
      if (rect.top > 70 && rect.width < 120 && rect.height < 120) continue;
      if (rect.width < 20 || rect.height < 20) continue;

      const rawTop = cs.top;
      const computedTop = (rawTop === "auto" || rawTop === "") ? rect.top : parseFloat(rawTop);
      if (isNaN(computedTop) || computedTop < -4 || computedTop > 110) continue;

      shiftedTopEls.set(el, {
        inlineTop: el.style.getPropertyValue("top"),
        inlineTopPrio: el.style.getPropertyPriority("top")
      });
      el.setAttribute("data-ere-shifted", "1");
      el.style.setProperty("top", `${computedTop + STRIP_HEIGHT_PX}px`, "important");
    }
  }

  function applyPageShift(shouldShow) {
    if (shouldShow) {
      document.documentElement.classList.add("ere-strip-active");
      shiftFixedTopElements();
      if (shiftRescanTimer) clearTimeout(shiftRescanTimer);
      shiftRescanTimer = setTimeout(() => {
        shiftRescanTimer = null;
        if (state.isBannerOpen) shiftFixedTopElements();
      }, 350);
    } else {
      document.documentElement.classList.remove("ere-strip-active");
      restoreShiftedElements();
    }
  }

  const root = document.createElement("div");
  root.className = "ere-root";
  shadow.appendChild(root);

  const SNOW_FLAKES = [
    { x: 2, s: 1.5, o: 0.45, dur: 4.8, del: -1.1, dx: 5 },
    { x: 6, s: 2, o: 0.8, dur: 3.9, del: -2.4, dx: -4 },
    { x: 9, s: 1, o: 0.35, dur: 5.8, del: -0.7, dx: 6 },
    { x: 13, s: 1.5, o: 0.55, dur: 4.4, del: -3.2, dx: -5 },
    { x: 16, s: 2.5, o: 0.88, dur: 3.5, del: -1.6, dx: 4 },
    { x: 20, s: 1, o: 0.32, dur: 6.2, del: -4.1, dx: -3 },
    { x: 24, s: 1.5, o: 0.62, dur: 4.6, del: -0.4, dx: 7 },
    { x: 28, s: 2, o: 0.72, dur: 4.1, del: -2.9, dx: -6 },
    { x: 32, s: 1, o: 0.38, dur: 5.5, del: -1.8, dx: 4 },
    { x: 36, s: 1.5, o: 0.5, dur: 5.0, del: -3.7, dx: -5 },
    { x: 40, s: 2.5, o: 0.85, dur: 3.7, del: -0.9, dx: 6 },
    { x: 44, s: 1, o: 0.3, dur: 6.0, del: -2.6, dx: -4 },
    { x: 48, s: 1.5, o: 0.65, dur: 4.3, del: -1.3, dx: 5 },
    { x: 52, s: 2, o: 0.78, dur: 3.8, del: -3.1, dx: -6 },
    { x: 56, s: 1, o: 0.34, dur: 5.7, del: -0.5, dx: 3 },
    { x: 60, s: 1.5, o: 0.58, dur: 4.7, del: -2.1, dx: -4 },
    { x: 64, s: 2, o: 0.82, dur: 3.6, del: -4.0, dx: 7 },
    { x: 68, s: 1, o: 0.4, dur: 5.4, del: -1.4, dx: -5 },
    { x: 72, s: 2.5, o: 0.86, dur: 4.0, del: -2.8, dx: 5 },
    { x: 76, s: 1.5, o: 0.48, dur: 4.9, del: -0.6, dx: -4 },
    { x: 80, s: 1, o: 0.33, dur: 6.1, del: -3.5, dx: 6 },
    { x: 84, s: 2, o: 0.76, dur: 3.9, del: -1.9, dx: -5 },
    { x: 88, s: 1.5, o: 0.6, dur: 4.5, del: -2.7, dx: 4 },
    { x: 92, s: 1, o: 0.36, dur: 5.6, del: -0.8, dx: -6 },
    { x: 95, s: 2, o: 0.74, dur: 4.2, del: -3.3, dx: 5 },
    { x: 98, s: 1.5, o: 0.52, dur: 5.1, del: -1.5, dx: -3 }
  ];

  const HOLIDAY_LIGHTS = [
    { color: "#ef4444", glow: "rgba(239, 68, 68, 0.75)", dur: 3.1, del: -0.4 },
    { color: "#22c55e", glow: "rgba(34, 197, 94, 0.72)", dur: 3.6, del: -1.7 },
    { color: "#facc15", glow: "rgba(250, 204, 21, 0.78)", dur: 2.8, del: -2.2 },
    { color: "#38bdf8", glow: "rgba(56, 189, 248, 0.72)", dur: 3.4, del: -0.9 },
    { color: "#fde68a", glow: "rgba(253, 230, 138, 0.76)", dur: 4.0, del: -1.3 },
    { color: "#ef4444", glow: "rgba(239, 68, 68, 0.75)", dur: 3.2, del: -2.6 },
    { color: "#22c55e", glow: "rgba(34, 197, 94, 0.72)", dur: 2.9, del: -0.7 },
    { color: "#facc15", glow: "rgba(250, 204, 21, 0.78)", dur: 3.8, del: -1.9 },
    { color: "#38bdf8", glow: "rgba(56, 189, 248, 0.72)", dur: 3.0, del: -2.4 },
    { color: "#ef4444", glow: "rgba(239, 68, 68, 0.75)", dur: 3.5, del: -1.1 },
    { color: "#22c55e", glow: "rgba(34, 197, 94, 0.72)", dur: 3.3, del: -2.8 },
    { color: "#fde68a", glow: "rgba(253, 230, 138, 0.76)", dur: 2.7, del: -0.5 }
  ];

  const logoUrl = chrome.runtime.getURL("icons/icon16.png");
  const hud = document.createElement("div");
  hud.className = "ere-hud-pill is-untracked";
  hud.innerHTML = `
    <div class="ere-strip-snow" id="ere-strip-snow" aria-hidden="true" hidden></div>
    <div class="ere-strip-lights" id="ere-strip-lights" aria-hidden="true" hidden></div>
    <div class="ere-strip-left">
      <a href="https://elon.report/" target="_blank" rel="noopener noreferrer" class="ere-strip-logo-link" id="ere-strip-logo" title="The Elon Report">
        <img src="${logoUrl}" alt="ER" class="ere-strip-logo-img" />
      </a>
      <span class="ere-strip-domain" id="ere-strip-domain"></span>
      <button type="button" class="ere-strip-pillar" id="ere-strip-pillar"></button>
    </div>
    <div class="ere-strip-center" id="ere-strip-center" title="Press Alt+E to hide or show this banner">
      <div class="ere-strip-metrics" id="ere-strip-metrics">
        <span class="ere-strip-metric" id="ere-strip-rank"></span>
        <span class="ere-strip-metric" id="ere-strip-uv"></span>
        <span class="ere-strip-metric" id="ere-strip-total">${HUD_LOADING_HTML}</span>
      </div>
    </div>
    <div class="ere-strip-right">
      <span class="ere-strip-btc" id="ere-strip-btc" hidden></span>
      <button type="button" class="ere-strip-settings-link" id="ere-strip-settings" title="ERE Settings & Shortcut">Settings</button>
    </div>
  `;
  root.appendChild(hud);

  const snowLayer = hud.querySelector("#ere-strip-snow");
  if (snowLayer) {
    const frag = document.createDocumentFragment();
    for (const f of SNOW_FLAKES) {
      const flake = document.createElement("span");
      flake.className = "ere-snowflake";
      flake.style.left = `${f.x}%`;
      flake.style.width = `${f.s}px`;
      flake.style.height = `${f.s}px`;
      flake.style.setProperty("--sf-opacity", String(f.o));
      flake.style.setProperty("--sf-dx", `${f.dx}px`);
      flake.style.animationDuration = `${f.dur}s`;
      flake.style.animationDelay = `${f.del}s`;
      frag.appendChild(flake);
    }
    snowLayer.appendChild(frag);
  }

  const lightsLayer = hud.querySelector("#ere-strip-lights");
  if (lightsLayer) {
    const frag = document.createDocumentFragment();
    for (const b of HOLIDAY_LIGHTS) {
      const bulb = document.createElement("span");
      bulb.className = "ere-light-bulb";
      bulb.style.setProperty("--bulb-color", b.color);
      bulb.style.setProperty("--bulb-glow", b.glow);
      bulb.style.animationDuration = `${b.dur}s`;
      bulb.style.animationDelay = `${b.del}s`;
      frag.appendChild(bulb);
    }
    lightsLayer.appendChild(frag);
  }

  function isDarkModeOn() {
    const hostname = (window.location.hostname || "").toLowerCase();
    if (hostname.includes("bitcointalk.org")) {
      return !!state.bitcointalkDarkTheme;
    }
    if (hostname === "elon.report" || hostname.endsWith(".elon.report")) {
      const dt = document.documentElement.getAttribute("data-theme");
      if (dt === "dark") return true;
      if (dt === "light") return false;
    }
    if (typeof window.matchMedia === "function") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    return false;
  }

  function updateFestiveLayers() {
    if (snowLayer) {
      snowLayer.hidden = !(state.showSnow && isDarkModeOn());
    }
    if (lightsLayer) {
      lightsLayer.hidden = !state.showLights;
    }
  }

  let bannerAutoHideTimer = null;
  let pendingAutoHideOnVisible = false;
  let hudOpenRafId = null;
  let lastToggleTs = 0;
  let lastRenderedSignature = "";

  function clearBannerAutoHide() {
    if (bannerAutoHideTimer) {
      clearTimeout(bannerAutoHideTimer);
      bannerAutoHideTimer = null;
    }
  }

  function isHudHovered() {
    try {
      return state.isBannerOpen && hud.matches(":hover");
    } catch (_) {
      return false;
    }
  }

  function scheduleBannerAutoHide() {
    clearBannerAutoHide();
    if (!state.isBannerOpen) return;
    const delay = normalizeBannerDelay(state.bannerAutoHideDelay);
    if (delay <= 0) return;

    if (document.hidden) {
      pendingAutoHideOnVisible = true;
      return;
    }
    if (isHudHovered()) return;

    pendingAutoHideOnVisible = false;
    bannerAutoHideTimer = setTimeout(() => {
      bannerAutoHideTimer = null;
      if (!state.isBannerOpen || normalizeBannerDelay(state.bannerAutoHideDelay) <= 0) return;
      if (isHudHovered()) return;
      state.isBannerOpen = false;
      updateHUD();
    }, delay * 1000);
  }

  function applyBannerAutoHideOnEnter() {
    clearBannerAutoHide();
    pendingAutoHideOnVisible = false;
    const delay = normalizeBannerDelay(state.bannerAutoHideDelay);

    if (!state.categoryId) {
      if (state.isBannerOpen && delay > 0) scheduleBannerAutoHide();
      return;
    }

    if (delay === 0) {
      state.isBannerOpen = false;
    } else if (delay > 0) {
      state.isBannerOpen = true;
      scheduleBannerAutoHide();
    } else {
      state.isBannerOpen = true;
    }
  }

  function applyLiveDelayChange(newDelay) {
    state.bannerAutoHideDelay = normalizeBannerDelay(newDelay);
    clearBannerAutoHide();
    pendingAutoHideOnVisible = false;

    if (state.categoryId) {
      if (state.bannerAutoHideDelay === 0) {
        state.isBannerOpen = false;
      } else {
        state.isBannerOpen = true;
        if (state.bannerAutoHideDelay > 0) scheduleBannerAutoHide();
      }
    } else if (state.isBannerOpen) {
      if (state.bannerAutoHideDelay === 0) {
        state.isBannerOpen = false;
      } else if (state.bannerAutoHideDelay > 0) {
        scheduleBannerAutoHide();
      }
    }
    updateHUD();
  }

  function toggleStripVisibility() {
    const now = Date.now();
    if (now - lastToggleTs < 150) return;
    lastToggleTs = now;

    clearBannerAutoHide();
    pendingAutoHideOnVisible = false;
    state.isBannerOpen = !state.isBannerOpen;

    if (state.isBannerOpen && normalizeBannerDelay(state.bannerAutoHideDelay) > 0) {
      scheduleBannerAutoHide();
    }
    updateHUD();
  }

  function updateHUD() {
    const isRecognized = !!state.categoryId;

    hud.classList.toggle("is-paused", !!state.isPaused);
    hud.classList.toggle("is-untracked", !isRecognized);
    updateFestiveLayers();

    if (hudOpenRafId) {
      cancelAnimationFrame(hudOpenRafId);
      hudOpenRafId = null;
    }

    if (state.isBannerOpen) {
      hudOpenRafId = requestAnimationFrame(() => {
        hudOpenRafId = null;
        if (!state.isBannerOpen) return;
        hud.classList.add("is-strip-open");
        applyPageShift(true);
      });
    } else {
      hud.classList.remove("is-strip-open");
      applyPageShift(false);
    }

    const baseDomain = getBaseDomain(window.location.hostname, window.location.pathname);
    const catName = state.category ? (state.category.short || state.category.name) : "";
    const shortcutLbl = state.stripToggleShortcut || "Alt+E";
    const r = state.ranking || {};
    const rankNum = r.rank || 1;
    const totalInPillar = r.total_pillar_domains || r.total_category_domains_24h || 1;
    const domTotal = r.domain_total_visits || r.unique_visitors_24h || 1;
    const domUnique = r.domain_unique_visitors || r.unique_visitors_24h || 1;
    const isLocked = !!state.isPillarLocked;

    const sig = `${isRecognized}|${isLocked}|${state.isPaused}|${baseDomain}|${state.categoryId}|${catName}|${shortcutLbl}|${rankNum}|${totalInPillar}|${domTotal}|${domUnique}`;
    if (sig === lastRenderedSignature) return;
    lastRenderedSignature = sig;

    const domEl = hud.querySelector("#ere-strip-domain");
    const pilEl = hud.querySelector("#ere-strip-pillar");
    const rankEl = hud.querySelector("#ere-strip-rank");
    const uvEl = hud.querySelector("#ere-strip-uv");
    const totalEl = hud.querySelector("#ere-strip-total");
    const centerEl = hud.querySelector("#ere-strip-center");

    if (domEl) domEl.textContent = baseDomain;
    if (pilEl) {
      pilEl.textContent = isRecognized ? `P${state.categoryId} • ${catName}` : "Untracked";
      pilEl.classList.toggle("is-locked", isLocked);
      if (isLocked) {
        pilEl.setAttribute("aria-disabled", "true");
        pilEl.tabIndex = -1;
        pilEl.title = "This domain cannot have its pillar changed.";
      } else {
        pilEl.removeAttribute("aria-disabled");
        pilEl.tabIndex = 0;
        pilEl.title = isRecognized
          ? `Click to move ${baseDomain} to another Pillar or stop tracking`
          : `Click to suggest ${baseDomain} for tracking`;
      }
    }
    if (centerEl) centerEl.title = `Press ${shortcutLbl} to hide or show this banner`;

    if (!isRecognized) {
      if (rankEl) rankEl.textContent = "";
      if (uvEl) uvEl.textContent = "";
      if (totalEl) totalEl.textContent = "";
    } else if (state.isPaused) {
      if (rankEl) rankEl.innerHTML = "<strong>PAUSED</strong>";
      if (uvEl) uvEl.textContent = "";
      if (totalEl) totalEl.textContent = "";
    } else {
      if (rankEl) {
        rankEl.innerHTML = `Pillar rank <strong>#${rankNum.toLocaleString()}</strong> of <strong>${totalInPillar.toLocaleString()}</strong>`;
      }
      if (uvEl) {
        uvEl.innerHTML = `&bull;&nbsp;<strong>${domTotal.toLocaleString()}</strong> total visitors (<strong>${domUnique.toLocaleString()}</strong> unique)`;
      }
      if (totalEl) {
        const statsLink = document.createElement("a");
        statsLink.href = `https://elon.report/domain/${encodeURIComponent(baseDomain)}`;
        statsLink.target = "_blank";
        statsLink.rel = "noopener noreferrer";
        statsLink.className = "ere-strip-settings-link ere-strip-full-stats";
        statsLink.id = "ere-strip-full-stats";
        statsLink.title = `Click for full ${baseDomain} statistics`;
        statsLink.textContent = "Full statistics";
        totalEl.replaceChildren(document.createTextNode("\u2022\u00a0"), statsLink);
      }
    }
  }

  let btcRefreshTimer = null;

  function renderBtcTicker() {
    const el = hud.querySelector("#ere-strip-btc");
    if (!el) return;
    const mode = state.btcPriceDisplay || "off";
    if (mode === "off") {
      el.hidden = true;
      el.innerHTML = "";
      return;
    }
    const p = state.btcPriceData;
    const usd = Number(p?.usd);
    el.hidden = false;
    if (!p || !Number.isFinite(usd) || usd <= 0) {
      el.innerHTML = `<span class="ere-btc-sym">&#8383;</span><span class="ere-btc-muted">...</span>`;
      el.title = "Loading live Bitcoin price...";
      return;
    }

    const fmtInt = (n) => Math.round(n).toLocaleString("en-US");
    let html = "";
    if (mode === "usd") {
      html = `<span class="ere-btc-sym">&#8383;</span><strong>$${fmtInt(usd)}</strong>`;
    } else if (mode === "usd_change") {
      const chg = Number(p.usd_24h_change);
      const chgHtml = Number.isFinite(chg)
        ? `<span class="ere-btc-chg ${chg >= 0 ? "is-up" : "is-down"}">${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%</span>`
        : "";
      html = `<span class="ere-btc-sym">&#8383;</span><strong>$${fmtInt(usd)}</strong>${chgHtml}`;
    } else if (mode === "sats") {
      const rawSats = Number(p.sats_per_usd);
      const sats = Number.isFinite(rawSats) && rawSats > 0 ? rawSats : Math.round(100000000 / usd);
      html = `<span class="ere-btc-sym">&#8383;</span><strong>${fmtInt(sats)}</strong><span class="ere-btc-unit">sats/$</span>`;
    } else if (mode === "eur") {
      const rawEur = Number(p.eur);
      const eurVal = Number.isFinite(rawEur) && rawEur > 0 ? rawEur : usd;
      html = `<span class="ere-btc-sym">&#8383;</span><strong>&euro;${fmtInt(eurVal)}</strong>`;
    }
    el.innerHTML = html;
    el.title = `Live Bitcoin price ($${fmtInt(usd)} USD · via elon.report)`;
  }

  function fetchBtcPriceNow(forceEvenIfHidden = false) {
    if (!chrome.runtime?.id) return;
    if ((state.btcPriceDisplay || "off") === "off") return;
    if (!forceEvenIfHidden && document.hidden) return;
    try {
      chrome.runtime.sendMessage({ type: "GET_BTC_PRICE" }, (res) => {
        if (!chrome.runtime.lastError && res?.ok && res.usd) {
          state.btcPriceData = res;
          renderBtcTicker();
        }
      });
    } catch (_) {}
  }

  function syncBtcTickerLifecycle() {
    if (btcRefreshTimer) {
      clearInterval(btcRefreshTimer);
      btcRefreshTimer = null;
    }
    if ((state.btcPriceDisplay || "off") === "off") {
      renderBtcTicker();
      return;
    }
    renderBtcTicker();
    fetchBtcPriceNow(!state.btcPriceData?.usd);
    btcRefreshTimer = setInterval(() => fetchBtcPriceNow(false), 60000);
  }

  try {
    chrome.storage.local.get(
      ["bannerAutoHideDelay", "stripToggleShortcut", "isPaused", "bitcointalkDarkTheme", "btcPriceDisplay", "btcPriceData", "showSnow", "showLights"],
      (cached) => {
        if (!cached) return;
        if (cached.bannerAutoHideDelay !== undefined) {
          state.bannerAutoHideDelay = normalizeBannerDelay(cached.bannerAutoHideDelay);
        }
        if (cached.stripToggleShortcut) state.stripToggleShortcut = cached.stripToggleShortcut;
        if (cached.isPaused !== undefined) state.isPaused = !!cached.isPaused;
        if (cached.bitcointalkDarkTheme !== undefined) {
          state.bitcointalkDarkTheme = !!cached.bitcointalkDarkTheme;
          applyBitcointalkDarkTheme(state.bitcointalkDarkTheme);
        }
        if (cached.showSnow !== undefined) state.showSnow = cached.showSnow !== false;
        if (cached.showLights !== undefined) state.showLights = cached.showLights !== false;
        if (cached.btcPriceData?.usd) state.btcPriceData = cached.btcPriceData;
        if (cached.btcPriceDisplay !== undefined) {
          state.btcPriceDisplay = cached.btcPriceDisplay || "off";
          syncBtcTickerLifecycle();
        }
        updateHUD();
      }
    );
  } catch (_) {}

  function startDwellTimer(visitId) {
    state.currentVisitId = visitId;
    state.dwellAccumMs = 0;
    state.dwellVisibleSince = document.visibilityState === "visible" ? Date.now() : null;
  }

  function flushDwellTime() {
    if (!state.currentVisitId || !state.categoryId || !chrome.runtime?.id) return;
    if (state.dwellVisibleSince !== null) {
      state.dwellAccumMs += Math.max(0, Date.now() - state.dwellVisibleSince);
      state.dwellVisibleSince = document.visibilityState === "visible" ? Date.now() : null;
    }
    const secs = Math.round(state.dwellAccumMs / 1000);
    try {
      chrome.runtime.sendMessage({
        type: "LOG_DWELL_TIME",
        visitId: state.currentVisitId,
        dwellSeconds: secs
      }).catch(() => {});
    } catch (_) {}
  }

  function trackCurrentRecognizedPage() {
    if (!state.categoryId || state.isPaused || !chrome.runtime?.id) return;
    const baseDomain = getBaseDomain(window.location.hostname, window.location.pathname);
    try {
      chrome.runtime.sendMessage({
        type: "LOG_PAGE_TRACK",
        categoryId: state.categoryId,
        hostname: window.location.hostname,
        pathname: window.location.pathname,
        domain: baseDomain
      }, (res) => {
        if (!chrome.runtime.lastError && res?.tracked) {
          if (res.visitId) startDwellTimer(res.visitId);
          if (res.ranking) state.ranking = res.ranking;
          updateHUD();
        }
      });
    } catch (_) {}
  }

  function refreshDomainState({ skipSync = false, shouldApplyEnter = () => false, rescanShift = false } = {}) {
    if (!chrome.runtime?.id) return;
    try {
      chrome.runtime.sendMessage({
        type: "GET_INITIAL_STATE",
        hostname: window.location.hostname,
        pathname: window.location.pathname,
        skipSync
      }, (response) => {
        if (chrome.runtime.lastError || !response) return;
        const wasRecognized = !!state.categoryId;
        state.categoryId = response.categoryId || null;
        state.category = response.category || null;
        state.isPillarLocked = !!response.isPillarLocked;
        if (response.bannerAutoHideDelay !== undefined) {
          state.bannerAutoHideDelay = normalizeBannerDelay(response.bannerAutoHideDelay);
        }
        if (response.ranking) state.ranking = response.ranking;

        if (shouldApplyEnter(wasRecognized, !!state.categoryId)) {
          applyBannerAutoHideOnEnter();
        }
        if (state.categoryId && !state.isPaused) {
          trackCurrentRecognizedPage();
        }
        if (rescanShift && state.isBannerOpen) {
          shiftFixedTopElements();
        }
        updateHUD();
      });
    } catch (_) {}
  }

  let lastHref = window.location.href;
  let lastBaseDomain = getBaseDomain(window.location.hostname, window.location.pathname);
  let urlWatcherInterval = null;

  async function init() {
    try {
      const response = await Promise.race([
        chrome.runtime.sendMessage({
          type: "GET_INITIAL_STATE",
          hostname: window.location.hostname,
          pathname: window.location.pathname
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 2500))
      ]);

      if (response) {
        state.isPaused = !!response.isPaused;
        state.bitcointalkDarkTheme = !!response.bitcointalkDarkTheme;
        if (response.btcPriceDisplay !== undefined) {
          state.btcPriceDisplay = response.btcPriceDisplay || "off";
        }
        if (response.showSnow !== undefined) state.showSnow = response.showSnow !== false;
        if (response.showLights !== undefined) state.showLights = response.showLights !== false;
        state.stripToggleShortcut = response.stripToggleShortcut || state.stripToggleShortcut || "Alt+E";
        state.bannerAutoHideDelay = normalizeBannerDelay(response.bannerAutoHideDelay);
        state.category = response.category || null;
        state.categoryId = response.categoryId || null;
        state.isPillarLocked = !!response.isPillarLocked;
        if (response.ranking) state.ranking = response.ranking;

        applyBitcointalkDarkTheme(state.bitcointalkDarkTheme);
        syncBtcTickerLifecycle();
        lastBaseDomain = getBaseDomain(window.location.hostname, window.location.pathname);
        applyBannerAutoHideOnEnter();
        updateHUD();

        if (state.categoryId && !state.isPaused) {
          trackCurrentRecognizedPage();
        }
      }
    } catch (_) {
      updateHUD();
    }

    startUrlWatcher();
  }

  function handleUrlChange() {
    if (window.location.href === lastHref) return;
    flushDwellTime();
    state.currentVisitId = null;
    state.dwellAccumMs = 0;
    state.dwellVisibleSince = null;
    lastHref = window.location.href;

    const prevBaseDomain = lastBaseDomain;
    const nextBaseDomain = getBaseDomain(window.location.hostname, window.location.pathname);
    lastBaseDomain = nextBaseDomain;

    refreshDomainState({
      rescanShift: true,
      shouldApplyEnter: (wasRecognized, isRecognized) => nextBaseDomain !== prevBaseDomain || (!wasRecognized && isRecognized)
    });
  }

  function startUrlWatcher() {
    if (urlWatcherInterval) clearInterval(urlWatcherInterval);
    urlWatcherInterval = setInterval(() => {
      if (!chrome.runtime?.id) {
        clearInterval(urlWatcherInterval);
        urlWatcherInterval = null;
        return;
      }
      if (window.location.href !== lastHref) handleUrlChange();
    }, 1500);
  }

  function formatKeyCombo(e) {
    const parts = [];
    if (e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");
    if (e.metaKey) parts.push("Meta");
    const key = e.key || "";
    if (["Control", "Alt", "Shift", "Meta"].includes(key)) return null;
    parts.push(key.length === 1 ? key.toUpperCase() : key);
    return parts.join("+");
  }

  hud.addEventListener("mouseenter", () => {
    clearBannerAutoHide();
  });

  hud.addEventListener("mouseleave", () => {
    if (state.isBannerOpen && normalizeBannerDelay(state.bannerAutoHideDelay) > 0) {
      scheduleBannerAutoHide();
    }
  });

  hud.addEventListener("click", (e) => {
    if (e.target.closest("#ere-strip-logo") || e.target.closest("#ere-strip-full-stats")) {
      return;
    }
    if (e.target.closest("#ere-strip-pillar")) {
      e.stopPropagation();
      if (state.isPillarLocked) return;
      const baseDomain = getBaseDomain(window.location.hostname, window.location.pathname);
      const qs = state.categoryId
        ? `suggest=${encodeURIComponent(baseDomain)}&pillar=${encodeURIComponent(state.categoryId)}`
        : `suggest=${encodeURIComponent(baseDomain)}`;
      const modalUrl = `https://elon.report/extension?${qs}`;
      try {
        if (chrome.runtime?.id) {
          chrome.runtime.sendMessage({ type: "OPEN_PILLAR_MODAL", url: modalUrl }, (res) => {
            if (chrome.runtime.lastError || !res?.ok) {
              window.open(modalUrl, "_blank", "noopener,noreferrer");
            }
          });
        } else {
          window.open(modalUrl, "_blank", "noopener,noreferrer");
        }
      } catch (_) {
        window.open(modalUrl, "_blank", "noopener,noreferrer");
      }
      return;
    }
    const settingsBtn = e.target.closest("#ere-strip-settings");
    if (settingsBtn) {
      e.stopPropagation();
      if (settingsBtn.dataset.needsReload === "1") {
        window.location.reload();
        return;
      }
      const markStale = () => {
        settingsBtn.dataset.needsReload = "1";
        settingsBtn.textContent = "Reload tab";
        settingsBtn.title = "ERE was updated — click to reload this tab";
        settingsBtn.style.color = "#facc15";
      };
      try {
        if (!chrome.runtime?.id) {
          markStale();
          return;
        }
        chrome.runtime.sendMessage({ type: "OPEN_SETTINGS_PAGE" }).catch(() => markStale());
      } catch (_) {
        markStale();
      }
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    const combo = formatKeyCombo(e);
    if (!combo) return;
    const target = (state.stripToggleShortcut || "Alt+E").trim();
    if (!target) return;

    const tag = e.target?.tagName ? e.target.tagName.toLowerCase() : "";
    const isTyping = tag === "input" || tag === "textarea" || !!e.target?.isContentEditable;
    if (isTyping && !e.altKey && !e.ctrlKey && !e.metaKey) return;

    if (combo.toLowerCase() === target.toLowerCase()) {
      e.preventDefault();
      e.stopPropagation();
      toggleStripVisibility();
    }
  }, true);

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg?.type) return;
    if (msg.type === "TOGGLE_STRIP") {
      toggleStripVisibility();
    } else if (msg.type === "BANNER_AUTOHIDE_CHANGED") {
      applyLiveDelayChange(msg.delay);
    } else if (msg.type === "SHORTCUT_CHANGED") {
      state.stripToggleShortcut = msg.shortcut || "Alt+E";
      updateHUD();
    } else if (msg.type === "PAUSE_STATE_CHANGED") {
      state.isPaused = !!msg.isPaused;
      updateHUD();
    } else if (msg.type === "BTT_DARK_THEME_CHANGED") {
      state.bitcointalkDarkTheme = !!msg.enabled;
      applyBitcointalkDarkTheme(state.bitcointalkDarkTheme);
      updateFestiveLayers();
    } else if (msg.type === "SHOW_SNOW_CHANGED") {
      state.showSnow = !!msg.enabled;
      updateFestiveLayers();
    } else if (msg.type === "SHOW_LIGHTS_CHANGED") {
      state.showLights = !!msg.enabled;
      updateFestiveLayers();
    } else if (msg.type === "BTC_PRICE_DISPLAY_CHANGED") {
      state.btcPriceDisplay = msg.mode || "off";
      syncBtcTickerLifecycle();
    } else if (msg.type === "DOMAINS_SYNC_COMPLETED") {
      refreshDomainState({
        skipSync: true,
        shouldApplyEnter: (wasRecognized, isRecognized) => !wasRecognized && isRecognized
      });
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.bannerAutoHideDelay && changes.bannerAutoHideDelay.newValue !== undefined) {
      const next = normalizeBannerDelay(changes.bannerAutoHideDelay.newValue);
      if (next !== state.bannerAutoHideDelay) applyLiveDelayChange(next);
    }
    if (changes.stripToggleShortcut && changes.stripToggleShortcut.newValue !== undefined) {
      state.stripToggleShortcut = changes.stripToggleShortcut.newValue || "Alt+E";
      updateHUD();
    }
    if (changes.isPaused && changes.isPaused.newValue !== undefined) {
      state.isPaused = !!changes.isPaused.newValue;
      updateHUD();
    }
    if (changes.bitcointalkDarkTheme && changes.bitcointalkDarkTheme.newValue !== undefined) {
      state.bitcointalkDarkTheme = !!changes.bitcointalkDarkTheme.newValue;
      applyBitcointalkDarkTheme(state.bitcointalkDarkTheme);
      updateFestiveLayers();
    }
    if (changes.showSnow && changes.showSnow.newValue !== undefined) {
      state.showSnow = changes.showSnow.newValue !== false;
      updateFestiveLayers();
    }
    if (changes.showLights && changes.showLights.newValue !== undefined) {
      state.showLights = changes.showLights.newValue !== false;
      updateFestiveLayers();
    }
    if (changes.btcPriceDisplay && changes.btcPriceDisplay.newValue !== undefined) {
      state.btcPriceDisplay = changes.btcPriceDisplay.newValue || "off";
      syncBtcTickerLifecycle();
    }
    if (changes.btcPriceData?.newValue?.usd) {
      state.btcPriceData = changes.btcPriceData.newValue;
      renderBtcTicker();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      if (state.currentVisitId && state.categoryId) {
        flushDwellTime();
        state.dwellVisibleSince = null;
      }
    } else if (document.visibilityState === "visible") {
      if (state.currentVisitId && state.categoryId) {
        state.dwellVisibleSince = Date.now();
      }
      if ((state.btcPriceDisplay || "off") !== "off") {
        fetchBtcPriceNow(true);
      }
      if (state.isBannerOpen && normalizeBannerDelay(state.bannerAutoHideDelay) > 0 && (pendingAutoHideOnVisible || !bannerAutoHideTimer)) {
        pendingAutoHideOnVisible = false;
        scheduleBannerAutoHide();
      }
    }
  });

  window.addEventListener("blur", () => {
    if (state.isBannerOpen && normalizeBannerDelay(state.bannerAutoHideDelay) > 0 && !bannerAutoHideTimer) {
      scheduleBannerAutoHide();
    }
  });

  window.addEventListener("pagehide", flushDwellTime);

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== "https://elon.report") return;
    if (e.data?.type !== "ERE_PILLAR_MODAL_CLOSED") return;
    try {
      if (chrome.runtime?.id) {
        chrome.runtime.sendMessage({ type: "RETURN_TO_SOURCE_TAB" }).catch(() => {});
      }
    } catch (_) {}
  });

  window.addEventListener("popstate", handleUrlChange);

  if (typeof window.matchMedia === "function") {
    try {
      window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", updateFestiveLayers);
    } catch (_) {}
  }

  const hostLower = (window.location.hostname || "").toLowerCase();
  if ((hostLower === "elon.report" || hostLower.endsWith(".elon.report")) && typeof MutationObserver === "function") {
    new MutationObserver(updateFestiveLayers).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"]
    });
  }

  init();
})();
