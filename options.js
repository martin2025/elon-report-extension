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

  const BANNER_HIDE_STEPS = [0, 1, 2, 5, 10, 15, 30, -1];
  const BANNER_HIDE_LABELS = ["Hidden (0s)", "1s", "2s", "5s", "10s", "15s", "30s", "Never"];

  function delayToStepIdx(delay) {
    const n = Number(delay);
    const idx = BANNER_HIDE_STEPS.indexOf(isNaN(n) ? -1 : n);
    return idx >= 0 ? idx : BANNER_HIDE_STEPS.length - 1;
  }

  let state = {
    uuid: "",
    statsId: "",
    statsUrl: "https://elon.report/stats/",
    registerUrl: "https://elon.report/register",
    isCommunityLinked: false,
    isUuidSaved: true,
    isPaused: false,
    bitcointalkDarkTheme: false,
    btcPriceDisplay: "off",
    showSnow: true,
    showLights: true,
    stripToggleShortcut: "Alt+E",
    bannerAutoHideDelay: -1,
    optionsSectionState: { minimized: [], hidden: [] },
    isRecordingShortcut: false,
    totalDomains: 0,
    lastSyncTime: null,
    timezone: "auto",
    personalStats: { totalPagesTracked: 0, meritPoints: 0, pillarCounts: {} },
    levelThresholds: { level_2: 10, level_3: 100, level_4: 1000 },
    categories: DEFAULT_CATEGORIES,
    privacyHistory: [],
    isUpgradeAvailable: false,
    latestVersion: null,
    version: chrome.runtime?.getManifest?.()?.version || "1.5.0"
  };

  const $ = (id) => document.getElementById(id);

  function normalizeSectionState(raw) {
    const minimized = Array.isArray(raw?.minimized) ? [...new Set(raw.minimized.filter((x) => typeof x === "string"))] : [];
    const hidden = Array.isArray(raw?.hidden) ? [...new Set(raw.hidden.filter((x) => typeof x === "string"))] : [];
    return { minimized, hidden };
  }

  function openConfirmDialog({ title, message, confirmLabel = "Confirm", isGold = false }) {
    const dlg = $("confirm-dialog");
    if (!dlg || typeof dlg.showModal !== "function") {
      return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    }
    $("confirm-dialog-title").textContent = title;
    $("confirm-dialog-desc").textContent = message;
    const okBtn = $("confirm-dialog-ok");
    okBtn.textContent = confirmLabel;
    okBtn.className = isGold ? "opt-btn-gold" : "opt-btn-danger";

    return new Promise((resolve) => {
      const onClose = () => {
        dlg.removeEventListener("close", onClose);
        const confirmed = dlg.returnValue === "confirm";
        dlg.returnValue = "";
        resolve(confirmed);
      };
      dlg.addEventListener("close", onClose);
      dlg.showModal();
    });
  }

  async function copyText(text, successMsg) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
    } catch (_) {
      showToast("Could not copy to clipboard");
    }
  }

  function renderSections() {
    const secState = normalizeSectionState(state.optionsSectionState);
    const minSet = new Set(secState.minimized);
    const hideSet = new Set(secState.hidden);

    let visibleCount = 0;
    document.querySelectorAll(".opt-card[data-section-id]").forEach((card) => {
      const id = card.dataset.sectionId;
      const title = card.dataset.sectionTitle || "section";
      const isHidden = hideSet.has(id);
      const isMin = minSet.has(id);

      card.hidden = isHidden;
      card.classList.toggle("is-minimized", isMin);

      const body = card.querySelector(".opt-card-body");
      if (body) {
        if (isMin) {
          body.setAttribute("hidden", "until-found");
        } else {
          body.removeAttribute("hidden");
        }
      }

      const minBtn = card.querySelector(".opt-sec-min");
      if (minBtn) {
        minBtn.setAttribute("aria-expanded", String(!isMin));
        minBtn.setAttribute("aria-label", isMin ? `Restore ${title} section` : `Minimize ${title} section`);
        minBtn.title = isMin ? "Restore section" : "Minimize section";
      }

      if (!isHidden) visibleCount += 1;
    });

    let visibleCols = 0;
    document.querySelectorAll(".opt-col").forEach((col) => {
      const hasVisible = Array.from(col.querySelectorAll(".opt-card[data-section-id]")).some((c) => !c.hidden);
      col.hidden = !hasVisible;
      if (hasVisible) visibleCols += 1;
    });

    const grid = $("opt-grid");
    if (grid) {
      grid.hidden = visibleCount === 0;
      grid.classList.toggle("is-single-col", visibleCols === 1);
    }

    const emptyNotice = $("opt-all-hidden-notice");
    if (emptyNotice) emptyNotice.hidden = visibleCount > 0;
  }

  function persistSectionState() {
    const next = normalizeSectionState(state.optionsSectionState);
    state.optionsSectionState = next;
    renderSections();
    chrome.runtime.sendMessage({ type: "SAVE_SECTION_STATE", sectionState: next }).catch(() => {});
  }

  function showToast(msg) {
    const t = $("opt-toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("is-visible");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.remove("is-visible"), 2000);
  }

  function resolveTimezone() {
    if (!state.timezone || state.timezone === "auto") {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      } catch (_) {
        return "UTC";
      }
    }
    return state.timezone;
  }

  function formatDate(ts) {
    if (!ts) return "Not synced yet";
    const d = new Date(ts);
    if (isNaN(d.getTime())) return "—";
    try {
      return new Intl.DateTimeFormat(undefined, {
        timeZone: resolveTimezone(),
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "short"
      }).format(d);
    } catch (_) {
      return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    }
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
    const l2 = Math.max(1, Number(th.level_2) || 10);
    const l3 = Math.max(l2, Number(th.level_3) || 100);
    const l4 = Math.max(l3, Number(th.level_4) || 1000);
    if (pts >= l4) return { level: 4, pct: 100 };
    if (pts >= l3) return { level: 3, pct: Math.min(100, Math.round((pts / l4) * 100)) };
    if (pts >= l2) return { level: 2, pct: Math.min(100, Math.round((pts / l3) * 100)) };
    return { level: 1, pct: Math.min(100, Math.round((pts / l2) * 100)) };
  }

  function renderPillars() {
    const container = $("pillar-bars");
    if (!container) return;
    const counts = state.personalStats?.pillarCounts || {};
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
      const cat = state.categories?.[item.categoryId] || DEFAULT_CATEGORIES[item.categoryId];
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
    $("pause-label").textContent = state.isPaused ? "Community Tracking Paused" : "Community Tracking Active";

    $("uuid-alert-banner").hidden = !!state.isUuidSaved;
    $("uuid-saved-badge").hidden = !state.isUuidSaved;

    const scBtn = $("btn-record-shortcut");
    scBtn.textContent = state.isRecordingShortcut ? "Press keys..." : (state.stripToggleShortcut || "Alt+E");
    scBtn.classList.toggle("is-recording", !!state.isRecordingShortcut);

    const hideIdx = delayToStepIdx(state.bannerAutoHideDelay);
    const hideSlider = $("slider-banner-autohide");
    const hideVal = $("val-banner-autohide");
    if (hideSlider) hideSlider.value = String(hideIdx);
    if (hideVal) hideVal.textContent = BANNER_HIDE_LABELS[hideIdx] || "Never";
    document.querySelectorAll("#ticks-banner-autohide .opt-range-tick").forEach((el) => {
      el.classList.toggle("is-active", Number(el.dataset.autohideIdx) === hideIdx);
    });

    $("toggle-btt-dark").checked = !!state.bitcointalkDarkTheme;
    $("toggle-show-snow").checked = state.showSnow !== false;
    $("toggle-show-lights").checked = state.showLights !== false;
    const btcSel = $("select-btc-price");
    if (btcSel) btcSel.value = state.btcPriceDisplay || "off";

    const tzSel = $("select-timezone");
    if (tzSel) {
      const curTz = state.timezone || "auto";
      if (!Array.from(tzSel.options).some((o) => o.value === curTz)) {
        const opt = document.createElement("option");
        opt.value = curTz;
        opt.textContent = curTz;
        tzSel.appendChild(opt);
      }
      tzSel.value = curTz;
      const autoOpt = tzSel.querySelector('option[value="auto"]');
      if (autoOpt) {
        try {
          const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
          autoOpt.textContent = detected ? `Auto (${detected})` : "Auto (Browser Local)";
        } catch (_) {}
      }
    }

    $("val-uuid").textContent = state.uuid || "Generating...";
    $("val-stats-id").textContent = state.statsId || "Generating...";
    $("link-personal-stats").href = state.statsUrl || "https://elon.report/stats/";
    const regLink = $("link-register");
    if (regLink) {
      regLink.href = state.registerUrl || "https://elon.report/register";
      regLink.hidden = !!state.isCommunityLinked;
    }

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

    renderSections();
    renderPillars();
    renderPrivacyLog();
  }

  async function refreshLiveStats() {
    try {
      const live = await chrome.runtime.sendMessage({ type: "GET_STATS_LIVE" });
      if (live) {
        if (live.stats) state.personalStats = live.stats;
        if (live.isCommunityLinked !== undefined) state.isCommunityLinked = !!live.isCommunityLinked;
        render();
      }
    } catch (_) {}
  }

  async function loadState() {
    try {
      const local = await chrome.storage.local.get(["optionsSectionState", "isCommunityLinked"]);
      if (local?.optionsSectionState) {
        state.optionsSectionState = normalizeSectionState(local.optionsSectionState);
        renderSections();
      }
      if (local?.isCommunityLinked !== undefined) {
        state.isCommunityLinked = !!local.isCommunityLinked;
        const regLink = $("link-register");
        if (regLink) regLink.hidden = !!state.isCommunityLinked;
      }
    } catch (_) {}

    try {
      const res = await chrome.runtime.sendMessage({ type: "GET_INITIAL_STATE", hostname: "", pathname: "" });
      if (res && !res.error) {
        state = { ...state, ...res };
        if (res.optionsSectionState) {
          state.optionsSectionState = normalizeSectionState(res.optionsSectionState);
        }
        render();
      }
    } catch (_) {}

    await refreshLiveStats();

    try {
      const log = await chrome.runtime.sendMessage({ type: "GET_PRIVACY_LOG" });
      if (log && Array.isArray(log.history)) {
        state.privacyHistory = log.history;
        renderPrivacyLog();
      }
    } catch (_) {}
  }

  $("btn-pause-toggle").addEventListener("click", async () => {
    try {
      const res = await chrome.runtime.sendMessage({ type: "TOGGLE_PAUSE" });
      if (res) {
        state.isPaused = !!res.isPaused;
        render();
        showToast(state.isPaused ? "Community tracking paused" : "Community tracking resumed");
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
      chrome.runtime.sendMessage({ type: "SAVE_SHORTCUT", shortcut: combo }).catch(() => {});
      render();
      showToast(`Shortcut saved: ${combo}`);
    };
    window.addEventListener("keydown", capture, true);
  });

  async function triggerPageReset() {
    const confirmed = await openConfirmDialog({
      title: "Reset Settings Page?",
      message: "This will restore all hidden or minimized sections and reset your banner shortcut (Alt+E), auto-hide delay (Never), timezone (Auto), and Bitcointalk Dark Theme to defaults. Your Private Backup Key and Pillar Points will not be changed.",
      confirmLabel: "Reset Page",
      isGold: false
    });
    if (!confirmed) return;

    try {
      const res = await chrome.runtime.sendMessage({ type: "RESET_ERE" });
      state.isRecordingShortcut = false;
      state.stripToggleShortcut = res?.stripToggleShortcut || "Alt+E";
      state.bannerAutoHideDelay = res?.bannerAutoHideDelay !== undefined ? res.bannerAutoHideDelay : -1;
      state.timezone = res?.timezone || "auto";
      state.bitcointalkDarkTheme = !!res?.bitcointalkDarkTheme;
      state.btcPriceDisplay = res?.btcPriceDisplay || "off";
      state.showSnow = res?.showSnow !== false;
      state.showLights = res?.showLights !== false;
      state.optionsSectionState = normalizeSectionState(res?.optionsSectionState);
      render();
      showToast("All page settings reset to defaults");
    } catch (_) {
      showToast("Could not reset settings");
    }
  }

  $("btn-reset-page").addEventListener("click", triggerPageReset);
  $("btn-restore-all-empty").addEventListener("click", triggerPageReset);

  document.querySelectorAll(".opt-card[data-section-id]").forEach((card) => {
    const sectionId = card.dataset.sectionId;
    const sectionTitle = card.dataset.sectionTitle || "this section";

    const minBtn = card.querySelector(".opt-sec-min");
    if (minBtn) {
      minBtn.addEventListener("click", () => {
        const cur = normalizeSectionState(state.optionsSectionState);
        const idx = cur.minimized.indexOf(sectionId);
        if (idx >= 0) {
          cur.minimized.splice(idx, 1);
        } else {
          cur.minimized.push(sectionId);
        }
        state.optionsSectionState = cur;
        persistSectionState();
      });
    }

    const closeBtn = card.querySelector(".opt-sec-close");
    if (closeBtn) {
      closeBtn.addEventListener("click", async () => {
        const confirmed = await openConfirmDialog({
          title: `Hide "${sectionTitle}"?`,
          message: "This section will stay hidden until you restore it with the Reset Page button in the top bar.",
          confirmLabel: "Hide Section",
          isGold: false
        });
        if (!confirmed) return;
        const cur = normalizeSectionState(state.optionsSectionState);
        if (!cur.hidden.includes(sectionId)) {
          cur.hidden.push(sectionId);
        }
        state.optionsSectionState = cur;
        persistSectionState();
        showToast(`Hid "${sectionTitle}" (use Reset Page to restore)`);
      });
    }

    const body = card.querySelector(".opt-card-body");
    if (body) {
      body.addEventListener("beforematch", () => {
        const cur = normalizeSectionState(state.optionsSectionState);
        const idx = cur.minimized.indexOf(sectionId);
        if (idx >= 0) {
          cur.minimized.splice(idx, 1);
          state.optionsSectionState = cur;
          persistSectionState();
        }
      });
    }
  });

  function applyBannerAutoHideIdx(idx, commit) {
    const safeIdx = Math.max(0, Math.min(BANNER_HIDE_STEPS.length - 1, Number(idx)));
    const delay = BANNER_HIDE_STEPS[safeIdx];
    state.bannerAutoHideDelay = delay;
    render();
    if (commit) {
      chrome.runtime.sendMessage({ type: "SAVE_BANNER_AUTOHIDE", delay }).catch(() => {});
      const lbl = BANNER_HIDE_LABELS[safeIdx];
      showToast(delay === 0 ? "Banner stays hidden unless toggled" : (delay === -1 ? "Banner stays pinned (Never auto-hide)" : `Banner auto-hides after ${lbl}`));
    }
  }

  $("slider-banner-autohide").addEventListener("input", (e) => {
    applyBannerAutoHideIdx(e.target.value, false);
  });

  $("slider-banner-autohide").addEventListener("change", (e) => {
    applyBannerAutoHideIdx(e.target.value, true);
  });

  document.querySelectorAll("#ticks-banner-autohide .opt-range-tick").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyBannerAutoHideIdx(btn.dataset.autohideIdx, true);
    });
  });

  $("toggle-btt-dark").addEventListener("change", (e) => {
    const enabled = !!e.target.checked;
    state.bitcointalkDarkTheme = enabled;
    chrome.runtime.sendMessage({ type: "SAVE_BTT_DARK_THEME", enabled }).catch(() => {});
    showToast(enabled ? "Bitcointalk Dark Theme enabled" : "Bitcointalk Dark Theme disabled");
  });

  $("toggle-show-snow").addEventListener("change", (e) => {
    const enabled = !!e.target.checked;
    state.showSnow = enabled;
    chrome.runtime.sendMessage({ type: "SAVE_SHOW_SNOW", enabled }).catch(() => {});
    showToast(enabled ? "Snow enabled (dark mode)" : "Snow hidden");
  });

  $("toggle-show-lights").addEventListener("change", (e) => {
    const enabled = !!e.target.checked;
    state.showLights = enabled;
    chrome.runtime.sendMessage({ type: "SAVE_SHOW_LIGHTS", enabled }).catch(() => {});
    showToast(enabled ? "Holiday lights enabled" : "Holiday lights hidden");
  });

  $("select-btc-price").addEventListener("change", (e) => {
    const mode = e.target.value || "off";
    state.btcPriceDisplay = mode;
    chrome.runtime.sendMessage({ type: "SAVE_BTC_PRICE_DISPLAY", mode }).catch(() => {});
    const labels = {
      off: "Bitcoin price hidden",
      usd: "Bitcoin price: USD",
      usd_change: "Bitcoin price: USD + 24h %",
      sats: "Bitcoin price: Sats per $1",
      eur: "Bitcoin price: EUR"
    };
    showToast(labels[mode] || "Bitcoin price updated");
  });

  $("select-timezone").addEventListener("change", (e) => {
    const timezone = e.target.value || "auto";
    state.timezone = timezone;
    chrome.runtime.sendMessage({ type: "SAVE_TIMEZONE", timezone }).catch(() => {});
    render();
    showToast(`Timezone: ${timezone === "auto" ? resolveTimezone() : timezone}`);
  });

  $("btn-confirm-uuid").addEventListener("click", async () => {
    try {
      await chrome.runtime.sendMessage({ type: "CONFIRM_UUID_SAVED" });
      state.isUuidSaved = true;
      render();
      showToast("Private Backup Key confirmed");
    } catch (_) {
      showToast("Could not save confirmation");
    }
  });

  $("btn-copy-uuid").addEventListener("click", () => {
    copyText(state.uuid, "Private Backup Key copied");
  });

  $("btn-copy-stats-id").addEventListener("click", () => {
    copyText(state.statsId, "Public Stats ID copied");
  });

  $("btn-copy-stats-url").addEventListener("click", () => {
    const url = state.statsUrl || `https://elon.report/stats/?id=${encodeURIComponent(state.statsId || "")}`;
    copyText(url, "Shareable stats link copied");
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
      if (res?.ok) {
        state.uuid = res.uuid;
        state.isUuidSaved = true;
        if (res.statsId) state.statsId = res.statsId;
        if (res.statsUrl) state.statsUrl = res.statsUrl;
        if (res.registerUrl) state.registerUrl = res.registerUrl;
        if (res.stats) state.personalStats = res.stats;
        if (res.bitcointalkDarkTheme !== undefined) state.bitcointalkDarkTheme = res.bitcointalkDarkTheme;
        if (res.btcPriceDisplay !== undefined) state.btcPriceDisplay = res.btcPriceDisplay;
        if (res.showSnow !== undefined) state.showSnow = res.showSnow !== false;
        if (res.showLights !== undefined) state.showLights = res.showLights !== false;
        if (res.timezone) state.timezone = res.timezone;
        if (res.bannerAutoHideDelay !== undefined) state.bannerAutoHideDelay = res.bannerAutoHideDelay;
        if (res.stripToggleShortcut) state.stripToggleShortcut = res.stripToggleShortcut;
        if (res.optionsSectionState) state.optionsSectionState = normalizeSectionState(res.optionsSectionState);
        if (res.isCommunityLinked !== undefined) state.isCommunityLinked = !!res.isCommunityLinked;
        $("form-restore-uuid").hidden = true;
        $("input-restore-uuid").value = "";
        fb.hidden = true;
        render();
        showToast("Private Backup Key restored!");
      } else {
        fb.style.color = "#ef4444";
        fb.textContent = res?.error || "Could not restore Private Backup Key.";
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
      if (res?.totalDomains) state.totalDomains = res.totalDomains;
      if (res?.lastSync) state.lastSyncTime = res.lastSync;
      btn.disabled = false;
      btn.textContent = "Sync Now";
      render();
      showToast(res?.status === "failed" ? "Sync failed" : "Registry synchronized");
    } catch (_) {
      btn.disabled = false;
      btn.textContent = "Sync Now";
      showToast("Sync failed");
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg?.type) return;
    if (msg.type === "DOMAINS_SYNC_COMPLETED") {
      const btn = $("btn-force-sync");
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Sync Now";
      }
      if (msg.totalDomains) state.totalDomains = msg.totalDomains;
      if (msg.lastSync) state.lastSyncTime = msg.lastSync;
      render();
    } else if (msg.type === "TIMEZONE_CHANGED") {
      state.timezone = msg.timezone || "auto";
      render();
    } else if (msg.type === "BANNER_AUTOHIDE_CHANGED") {
      state.bannerAutoHideDelay = msg.delay !== undefined ? msg.delay : -1;
      render();
    } else if (msg.type === "SECTION_STATE_CHANGED") {
      state.optionsSectionState = normalizeSectionState(msg.sectionState);
      renderSections();
    } else if (msg.type === "COMMUNITY_LINK_CHANGED") {
      state.isCommunityLinked = !!msg.isCommunityLinked;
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
    } else if (msg.type === "SHOW_SNOW_CHANGED") {
      state.showSnow = !!msg.enabled;
      render();
    } else if (msg.type === "SHOW_LIGHTS_CHANGED") {
      state.showLights = !!msg.enabled;
      render();
    } else if (msg.type === "BTC_PRICE_DISPLAY_CHANGED") {
      state.btcPriceDisplay = msg.mode || "off";
      render();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshLiveStats();
  });

  loadState();
})();
