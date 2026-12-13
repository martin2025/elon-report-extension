(function () {
  const DEFAULT_CATEGORIES = {
    1: { id: 1, short: "AV / Transport", name: "Transportation / Autonomous Vehicles" },
    2: { id: 2, short: "Neuro / Robotics", name: "Neurotechnology / Robotics" },
    3: { id: 3, short: "AI / Compute", name: "Artificial Intelligence / Compute" },
    4: { id: 4, short: "Space / Orbital", name: "Space Exploration / Orbital" },
    5: { id: 5, short: "Politics", name: "Politics (Reality)" },
    6: { id: 6, short: "Energy / Grid", name: "Energy Systems / Storage" },
    7: { id: 7, short: "Investments / TSLA", name: "Investments & Equities" },
    8: { id: 8, short: "Crypto / Mining", name: "Crypto Ecosystem" },
    9: { id: 9, short: "Media / X", name: "Digital Town Square / Media" }
  };

  let state = {
    uuid: "",
    statsId: "",
    statsUrl: "https://elon.report/stats/",
    registerUrl: "https://elon.report/register",
    isUuidSaved: true,
    isPaused: false,
    bitcointalkDarkTheme: false,
    stripToggleShortcut: "Alt+E",
    isRecordingShortcut: false,
    totalDomains: 422,
    lastSyncTime: null,
    personalStats: { totalPagesTracked: 0, meritPoints: 0, pillarCounts: {} },
    levelThresholds: { level_2: 10, level_3: 100, level_4: 1000 },
    categories: DEFAULT_CATEGORIES,
    privacyHistory: [],
    isUpgradeAvailable: false,
    latestVersion: null,
    version: chrome.runtime?.getManifest?.()?.version || "1.3.0"
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const t = $("opt-toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("is-visible");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.remove("is-visible"), 2000);
  }

  function formatDate(ts) {
    if (!ts) return "Not synced yet";
    const d = new Date(ts);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function formatAgo(ts) {
    const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    return mins < 1 ? "just now" : `${mins}m ago`;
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

  function calcLevel(pts) {
    const th = state.levelThresholds || { level_2: 10, level_3: 100, level_4: 1000 };
    if (pts >= th.level_4) return { level: 4, next: th.level_4, pct: 100 };
    if (pts >= th.level_3) return { level: 3, next: th.level_4, pct: Math.min(100, Math.round((pts / th.level_4) * 100)) };
    if (pts >= th.level_2) return { level: 2, next: th.level_3, pct: Math.min(100, Math.round((pts / th.level_3) * 100)) };
    return { level: 1, next: th.level_2, pct: Math.min(100, Math.round((pts / th.level_2) * 100)) };
  }

  function renderPillars() {
    const container = $("pillar-bars");
    if (!container) return;
    const counts = (state.personalStats && state.personalStats.pillarCounts) || {};
    const cats = state.categories || DEFAULT_CATEGORIES;
    container.innerHTML = "";

    for (let id = 1; id <= 9; id++) {
      const c = cats[id] || DEFAULT_CATEGORIES[id];
      const pts = parseInt(counts[id] || counts[String(id)] || 0, 10) || 0;
      const lv = calcLevel(pts);

      const row = document.createElement("div");
      row.className = "opt-pillar-row";

      const top = document.createElement("div");
      top.className = "opt-pillar-top";

      const name = document.createElement("span");
      name.className = "opt-pillar-name";
      name.textContent = `P${id} • ${c.short || c.name}`;

      const meta = document.createElement("span");
      meta.className = "opt-pillar-meta";
      meta.innerHTML = `Lv <strong>${lv.level}</strong> &bull; ${pts} pts`;

      top.append(name, meta);

      const bg = document.createElement("div");
      bg.className = "opt-bar-bg";
      const fill = document.createElement("div");
      fill.className = "opt-bar-fill";
      fill.style.width = `${lv.pct}%`;
      bg.appendChild(fill);

      row.append(top, bg);
      container.appendChild(row);
    }
  }

  function renderPrivacyLog() {
    const list = $("privacy-log-list");
    if (!list) return;
    const items = (state.privacyHistory || []).filter((i) => i && i.isTracked);
    if (!items.length) {
      list.innerHTML = `<div class="opt-empty">No recognized sites visited in the last 60 minutes.</div>`;
      return;
    }
    list.innerHTML = "";
    items.slice(0, 30).forEach((item) => {
      const cat = (state.categories && state.categories[item.categoryId]) || DEFAULT_CATEGORIES[item.categoryId];
      const row = document.createElement("div");
      row.className = "opt-log-row";

      const dom = document.createElement("span");
      dom.className = "opt-log-dom";
      dom.textContent = item.domain || "";

      const meta = document.createElement("div");
      meta.className = "opt-log-meta";

      const pil = document.createElement("span");
      pil.className = "opt-badge opt-badge-gold";
      pil.textContent = cat ? `P${item.categoryId} • ${cat.short}` : "Tracked";

      const ago = document.createElement("span");
      ago.textContent = formatAgo(item.time);

      meta.append(pil, ago);
      row.append(dom, meta);
      list.appendChild(row);
    });
  }

  function render() {
    $("opt-version").textContent = `v${state.version}`;

    const pauseBtn = $("btn-pause-toggle");
    pauseBtn.classList.toggle("is-paused", !!state.isPaused);
    $("pause-label").textContent = state.isPaused ? "Tracking Paused" : "Tracking Active";

    $("uuid-alert-banner").hidden = !!state.isUuidSaved;
    $("uuid-saved-badge").hidden = !state.isUuidSaved;

    const scBtn = $("btn-record-shortcut");
    scBtn.textContent = state.isRecordingShortcut ? "Press keys..." : (state.stripToggleShortcut || "Alt+E");
    scBtn.classList.toggle("is-recording", !!state.isRecordingShortcut);

    $("toggle-btt-dark").checked = !!state.bitcointalkDarkTheme;

    $("val-uuid").textContent = state.uuid || "Generating...";
    $("val-stats-id").textContent = state.statsId || "Generating...";
    $("link-personal-stats").href = state.statsUrl || "https://elon.report/stats/";
    $("link-register").href = state.registerUrl || "https://elon.report/register";

    $("val-total-domains").textContent = state.totalDomains ? `${state.totalDomains.toLocaleString()} sites` : "—";
    $("val-last-sync").textContent = formatDate(state.lastSyncTime);

    const upRow = $("upgrade-row");
    if (state.isUpgradeAvailable && state.latestVersion) {
      upRow.hidden = false;
      $("upgrade-link").textContent = `v${state.latestVersion} Available ↗`;
    } else {
      upRow.hidden = true;
    }

    const ps = state.personalStats || {};
    $("val-total-pages").textContent = (ps.totalPagesTracked || 0).toLocaleString();
    $("val-merit-points").textContent = `${(ps.meritPoints || 0).toLocaleString()} pts`;

    renderPillars();
    renderPrivacyLog();
  }

  async function loadState() {
    try {
      const res = await chrome.runtime.sendMessage({ type: "GET_INITIAL_STATE", hostname: "", pathname: "" });
      if (res && !res.error) {
        state = { ...state, ...res };
        render();
      }
    } catch (_) {}

    try {
      const live = await chrome.runtime.sendMessage({ type: "GET_STATS_LIVE" });
      if (live && live.stats) {
        state.personalStats = live.stats;
        render();
      }
    } catch (_) {}

    try {
      const log = await chrome.runtime.sendMessage({ type: "GET_PRIVACY_LOG" });
      if (log && Array.isArray(log.history)) {
        state.privacyHistory = log.history;
        renderPrivacyLog();
      }
    } catch (_) {}
  }

  // Event wiring
  $("btn-pause-toggle").addEventListener("click", async () => {
    try {
      const res = await chrome.runtime.sendMessage({ type: "TOGGLE_PAUSE" });
      if (res) {
        state.isPaused = !!res.isPaused;
        render();
        showToast(state.isPaused ? "Tracking paused" : "Tracking resumed");
      }
    } catch (_) {}
  });

  $("btn-record-shortcut").addEventListener("click", () => {
    if (state.isRecordingShortcut) return;
    state.isRecordingShortcut = true;
    render();
    const capture = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === "Escape") {
        state.isRecordingShortcut = false;
        window.removeEventListener("keydown", capture, true);
        render();
        return;
      }
      const combo = formatKeyCombo(ev);
      if (!combo) return;
      state.isRecordingShortcut = false;
      state.stripToggleShortcut = combo;
      window.removeEventListener("keydown", capture, true);
      chrome.runtime.sendMessage({ type: "SAVE_SHORTCUT", shortcut: combo });
      render();
      showToast(`Shortcut saved: ${combo}`);
    };
    window.addEventListener("keydown", capture, true);
  });

  $("btn-reset-shortcut").addEventListener("click", () => {
    state.isRecordingShortcut = false;
    state.stripToggleShortcut = "Alt+E";
    chrome.runtime.sendMessage({ type: "SAVE_SHORTCUT", shortcut: "Alt+E" });
    render();
    showToast("Shortcut reset to Alt+E");
  });

  $("toggle-btt-dark").addEventListener("change", (e) => {
    const enabled = !!e.target.checked;
    state.bitcointalkDarkTheme = enabled;
    chrome.runtime.sendMessage({ type: "SAVE_BTT_DARK_THEME", enabled });
    showToast(enabled ? "Bitcointalk Dark Theme enabled" : "Bitcointalk Dark Theme disabled");
  });

  $("btn-confirm-uuid").addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "CONFIRM_UUID_SAVED" });
    state.isUuidSaved = true;
    render();
    showToast("Private Backup Key confirmed");
  });

  $("btn-copy-uuid").addEventListener("click", () => {
    if (!state.uuid) return;
    navigator.clipboard.writeText(state.uuid);
    showToast("Private Backup Key copied");
  });

  $("btn-copy-stats-id").addEventListener("click", () => {
    if (!state.statsId) return;
    navigator.clipboard.writeText(state.statsId);
    showToast("Public Stats ID copied");
  });

  $("btn-copy-stats-url").addEventListener("click", () => {
    const url = state.statsUrl || `https://elon.report/stats/?id=${encodeURIComponent(state.statsId || "")}`;
    navigator.clipboard.writeText(url);
    showToast("Shareable stats link copied");
  });

  $("btn-toggle-restore").addEventListener("click", () => {
    const box = $("form-restore-uuid");
    box.hidden = !box.hidden;
    if (!box.hidden) $("input-restore-uuid").focus();
  });

  $("btn-cancel-restore").addEventListener("click", () => {
    $("form-restore-uuid").hidden = true;
  });

  $("form-restore-uuid").addEventListener("submit", async (e) => {
    e.preventDefault();
    const val = $("input-restore-uuid").value.trim();
    const fb = $("restore-feedback");
    if (!val.startsWith("ere_") || val.length < 15) {
      fb.hidden = false;
      fb.style.color = "#ef4444";
      fb.textContent = "Please enter a valid Private Backup Key starting with ere_";
      return;
    }
    fb.hidden = false;
    fb.style.color = "#94a3b8";
    fb.textContent = "Restoring Private Backup Key...";
    try {
      const res = await chrome.runtime.sendMessage({ type: "RESTORE_UUID", uuid: val });
      if (res && res.ok) {
        state.uuid = res.uuid;
        state.isUuidSaved = true;
        if (res.statsId) state.statsId = res.statsId;
        if (res.statsUrl) state.statsUrl = res.statsUrl;
        if (res.registerUrl) state.registerUrl = res.registerUrl;
        if (res.stats) state.personalStats = res.stats;
        if (res.bitcointalkDarkTheme !== undefined) state.bitcointalkDarkTheme = res.bitcointalkDarkTheme;
        $("form-restore-uuid").hidden = true;
        $("input-restore-uuid").value = "";
        fb.hidden = true;
        render();
        showToast("Private Backup Key restored!");
      }
    } catch (_) {
      fb.style.color = "#ef4444";
      fb.textContent = "Could not restore Private Backup Key.";
    }
  });

  $("btn-force-sync").addEventListener("click", async () => {
    const btn = $("btn-force-sync");
    btn.disabled = true;
    btn.textContent = "Syncing...";
    try {
      const res = await chrome.runtime.sendMessage({ type: "FORCE_SYNC" });
      if (res && res.totalDomains) state.totalDomains = res.totalDomains;
      if (res && res.lastSync) state.lastSyncTime = res.lastSync;
      btn.disabled = false;
      btn.textContent = "Sync Now";
      render();
      showToast(res && res.status !== "fallback" ? "Registry synchronized" : "Sync completed");
    } catch (_) {
      btn.disabled = false;
      btn.textContent = "Sync Now";
      showToast("Sync failed");
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || !msg.type) return;
    if (msg.type === "DOMAINS_SYNC_COMPLETED") {
      const btn = $("btn-force-sync");
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Sync Now";
      }
      if (msg.totalDomains) state.totalDomains = msg.totalDomains;
      if (msg.lastSync) state.lastSyncTime = msg.lastSync;
      render();
    } else if (msg.type === "SYNC_FAILED") {
      const btn = $("btn-force-sync");
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Sync Now";
      }
      showToast("Sync failed");
    } else if (msg.type === "UPGRADE_STATUS_UPDATED") {
      state.isUpgradeAvailable = !!msg.isUpgradeAvailable;
      if (msg.latestVersion) state.latestVersion = msg.latestVersion;
      render();
    } else if (msg.type === "PAUSE_STATE_CHANGED") {
      state.isPaused = !!msg.isPaused;
      render();
    } else if (msg.type === "SHORTCUT_CHANGED") {
      state.stripToggleShortcut = msg.shortcut || "Alt+E";
      render();
    } else if (msg.type === "BTT_DARK_THEME_CHANGED") {
      state.bitcointalkDarkTheme = !!msg.enabled;
      render();
    }
  });

  loadState();
})();
