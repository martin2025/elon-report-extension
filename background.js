const TRACKING_API_URL = "https://elon.report/api/ere/track";
const DWELL_API_URL = "https://elon.report/api/ere/dwell";
const DEFAULT_SYNC_URL = "https://elon.report/api/ere/domains";
const SUBMIT_DOMAIN_API_URL = "https://elon.report/api/admin_queue.php?action=nominate_domain";
const GLOBAL_STATS_API_URL = "https://elon.report/api/ere/global-stats";
const SETTINGS_API_URL = "https://elon.report/api/ere/settings";
const VERSION_API_URL = "https://elon.report/api/ere/version";
const STATS_API_URL = "https://elon.report/api/ere/stats";
const SYNC_ALARM_NAME = "ere_daily_domain_sync";

export const CATEGORIES = {
  1: { id: 1, slug: "transport-av", name: "Transportation / Autonomous Vehicles", short: "AV / Transport" },
  2: { id: 2, slug: "neuro-robotics", name: "Neurotechnology / Robotics & Automation", short: "Neuro / Robotics" },
  3: { id: 3, slug: "ai-compute", name: "Artificial Intelligence / Frontier Compute", short: "AI / Compute" },
  4: { id: 4, slug: "space-orbital", name: "Space Exploration / Orbital & Deep Space", short: "Space / Orbital" },
  5: { id: 5, slug: "politics", name: "Politics (Reality)", short: "Politics", optional: true },
  6: { id: 6, slug: "energy-storage", name: "Energy Systems / Storage & Power", short: "Energy / Grid" },
  7: { id: 7, slug: "investments-equity", name: "Investments / Financial Realities & Equities", short: "Investments / TSLA" },
  8: { id: 8, slug: "crypto-digital", name: "Crypto Ecosystem / Mining & Digital Assets", short: "Crypto / Mining" },
  9: { id: 9, slug: "media-social", name: "Digital Town Square / Media & Social", short: "Media / X" }
};

const volatilePrivacyLog = [];

setInterval(() => {
  const pruneCutoff = Date.now() - (60 * 60 * 1000);
  while (volatilePrivacyLog.length && volatilePrivacyLog[volatilePrivacyLog.length - 1].time < pruneCutoff) {
    volatilePrivacyLog.pop();
  }
}, 60000);

function generateUUID() {
  return "ere_" + "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Deterministically generates a one-way hash derived ID from a master UUID and namespace prefix.
 * Produces identical output to server-side PHP implementation.
 * Example: generateDerivedId('ere_12345', 'erstats') -> 'erstats_4c3107d6-9b56-460c-9bee-6e54430bb084'
 */
async function generateDerivedId(uuid, prefix = "erstats") {
  const cleanPrefix = String(prefix || "erstats").toLowerCase().replace(/[^a-z0-9_-]/g, "") || "erstats";
  const cleanUuid = String(uuid || "").trim();
  if (!cleanUuid) return "";

  const msgBuffer = new TextEncoder().encode(cleanPrefix + ":" + cleanUuid);
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hex = hashArray.map(b => b.toString(16).padStart(2, "0")).join("");

  const p1 = hex.substring(0, 8);
  const p2 = hex.substring(8, 12);
  const p3 = "4" + hex.substring(13, 16);
  const b = (parseInt(hex.substring(16, 18), 16) & 0x3f) | 0x80;
  const p4 = b.toString(16).padStart(2, "0") + hex.substring(18, 20);
  const p5 = hex.substring(20, 32);

  return `${cleanPrefix}_${p1}-${p2}-${p3}-${p4}-${p5}`;
}

async function broadcastMessage(info) {
  try {
    chrome.runtime.sendMessage(info).catch(() => {});
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) {
      if (t.id) {
        chrome.tabs.sendMessage(t.id, info).catch(() => {});
      }
    }
  } catch (e) {}
}

let lastFetchTime = 0;
let cachedGlobalTotal = 0;

// Load persisted total and upgrade status immediately on boot
chrome.storage.local.get(["totalTrackedVisitors", "latestVersion"], (res) => {
  if (res && res.totalTrackedVisitors) {
    const val = parseInt(res.totalTrackedVisitors, 10);
    if (!isNaN(val) && val > 0) {
      cachedGlobalTotal = val;
    }
  }
  const currentVersion = chrome.runtime?.getManifest?.()?.version || "1.3.0";
  const isUpgrade = res && res.latestVersion ? isMajorOrMinorUpgrade(res.latestVersion, currentVersion) : false;
  chrome.storage.local.set({ isUpgradeAvailable: isUpgrade });
  updateExtensionBadge(isUpgrade, res?.latestVersion);
  fetchGlobalStats().catch(() => {});
});

function recordGlobalTotal(newTotal) {
  const n = parseInt(newTotal, 10);
  if (!isNaN(n) && n > 0) {
    if (n > cachedGlobalTotal) {
      cachedGlobalTotal = n;
      lastFetchTime = Date.now();
      chrome.storage.local.set({ totalTrackedVisitors: cachedGlobalTotal }).catch(() => {});
      broadcastMessage({ type: "GLOBAL_STATS_UPDATED", totalVisitors: cachedGlobalTotal });
    }
    return cachedGlobalTotal;
  }
  return cachedGlobalTotal;
}

let isFetchingStats = false;
async function fetchGlobalStats() {
  const now = Date.now();
  if (cachedGlobalTotal > 0 && (now - lastFetchTime) < 3000) {
    return cachedGlobalTotal;
  }
  if (isFetchingStats) {
    return cachedGlobalTotal;
  }
  isFetchingStats = true;
  try {
    const res = await fetch(`${GLOBAL_STATS_API_URL}?_t=${now}`, {
      headers: { "Accept": "application/json" },
      cache: "no-store"
    });
    if (res.ok) {
      const data = await res.json();
      const count = data ? (data.total_visits !== undefined ? data.total_visits : data.total_visitors) : null;
      if (count !== null && count !== undefined) {
        recordGlobalTotal(count);
      }
    }
  } catch (e) {} finally {
    isFetchingStats = false;
  }
  return cachedGlobalTotal;
}

// Background polling ticker to keep global visit stats fresh
setInterval(() => {
  fetchGlobalStats().catch(() => {});
}, 5000);

chrome.runtime.onInstalled.addListener(async () => {
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: "ere-open-settings",
        title: "Open ERE Settings",
        contexts: ["action"]
      });
      chrome.contextMenus.create({
        id: "ere-toggle-pause",
        title: "Pause / Resume Tracking",
        contexts: ["action"]
      });
    });
  } catch (e) {}

  const data = await chrome.storage.local.get([
    "ere_uuid",
    "isPaused",
    "trackedDomains",
    "excludedDomains",
    "domainCount",
    "lastSyncTime",
    "personalStats",
    "pillarFilters",
    "idleOpacity",
    "bitcointalkDarkTheme",
    "hudDisplayMode",
    "totalTrackedVisitors"
  ]);

  const updates = {};

  if (!data.ere_uuid) {
    updates.ere_uuid = generateUUID();
  }

  if (data.isPaused === undefined) {
    updates.isPaused = false;
  }

  if (data.hudDisplayMode === undefined) {
    updates.hudDisplayMode = "total";
  }

  if (data.totalTrackedVisitors === undefined) {
    updates.totalTrackedVisitors = 0;
  }

  if (data.idleOpacity === undefined) {
    updates.idleOpacity = 100;
  }

  if (data.bitcointalkDarkTheme === undefined) {
    updates.bitcointalkDarkTheme = false;
  }

  if (!data.personalStats) {
    updates.personalStats = {
      totalPagesTracked: 0,
      meritPoints: 25,
      pillarCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 }
    };
  }

  if (!data.pillarFilters) {
    updates.pillarFilters = { 1: true, 2: true, 3: true, 4: true, 5: true, 6: true, 7: true, 8: true, 9: true };
  }

  if (!data.domainCount) {
    try {
      const metaRes = await fetch(chrome.runtime.getURL("data/meta.json"));
      if (metaRes.ok) {
        const meta = await metaRes.json();
        updates.domainCount = meta.count || 422;
        updates.lastSyncTime = meta.updated_at ? meta.updated_at * 1000 : Date.now();
        if (meta.level_thresholds) {
          updates.levelThresholds = meta.level_thresholds;
        }
      }
    } catch (e) {
      updates.domainCount = 422;
      updates.lastSyncTime = Date.now();
    }
  }

  if (Object.keys(updates).length > 0) {
    await chrome.storage.local.set(updates);
  }

  fetchGlobalStats().catch(() => {});
  chrome.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 1440 });
  syncDomains().catch(() => {});
});

chrome.action.onClicked.addListener((tab) => {
  if (tab && tab.id) {
    chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_STRIP" }).catch(() => {});
  }
});

if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command === "toggle-ere-strip") {
      try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tabs && tabs[0] && tabs[0].id) {
          chrome.tabs.sendMessage(tabs[0].id, { type: "TOGGLE_STRIP" }).catch(() => {});
        }
      } catch (e) {}
    }
  });
}

async function openSettingsTab() {
  const optUrl = chrome.runtime.getURL("options.html");
  try {
    const existing = await chrome.tabs.query({ url: optUrl });
    if (existing && existing.length > 0) {
      const targetTab = existing[0];
      await chrome.tabs.update(targetTab.id, { active: true });
      if (targetTab.windowId) {
        await chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => {});
      }
      return;
    }
    await chrome.tabs.create({ url: optUrl });
  } catch (e) {
    chrome.runtime.openOptionsPage();
  }
}

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId === "ere-toggle-pause") {
    const { isPaused } = await chrome.storage.local.get("isPaused");
    const next = !isPaused;
    await chrome.storage.local.set({ isPaused: next });
    broadcastMessage({ type: "PAUSE_STATE_CHANGED", isPaused: next });
  } else if (info.menuItemId === "ere-open-settings") {
    await openSettingsTab();
  }
});

chrome.runtime.onStartup.addListener(() => {
  syncDomains().catch(() => {});
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === SYNC_ALARM_NAME) {
    await syncDomains();
  }
});

function openDomainDB(timeoutMs = 200) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error("IndexedDB timeout"));
      }
    }, timeoutMs);

    try {
      const req = indexedDB.open("ere_domain_db", 1);
      req.onblocked = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error("IndexedDB blocked"));
        }
      };
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("domains")) {
          db.createObjectStore("domains");
        }
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta");
        }
      };
      req.onsuccess = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(req.result);
        }
      };
      req.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(req.error);
        }
      };
    } catch (e) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(e);
      }
    }
  });
}

async function applyDeltaSyncToIndexedDB(newDomains, removedDomains, excludedList, finalList, meta) {
  const db = await openDomainDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["domains", "meta"], "readwrite");
    const domStore = tx.objectStore("domains");
    const metaStore = tx.objectStore("meta");

    for (const [dom, cat] of Object.entries(newDomains)) {
      domStore.put(cat, dom);
    }

    if (Array.isArray(removedDomains)) {
      for (const dom of removedDomains) {
        domStore.delete(dom);
      }
    }

    const isFullSync = meta && meta.is_incremental === false;

    // 1. Process Excluded List (Domains we do NOT track)
    const metaReq = metaStore.get("excluded");
    metaReq.onsuccess = () => {
      let currentExcluded;
      if (isFullSync && Array.isArray(excludedList)) {
        currentExcluded = new Set(excludedList);
      } else {
        currentExcluded = new Set(metaReq.result || []);
        if (Array.isArray(excludedList)) {
          for (const d of excludedList) currentExcluded.add(d);
        }
      }
      if (Array.isArray(removedDomains)) {
        for (const d of removedDomains) currentExcluded.add(d);
      }
      // CRITICAL: Any domain in newDomains is active and must NOT be excluded
      for (const dom of Object.keys(newDomains)) {
        currentExcluded.delete(dom);
      }
      // Ensure domStore does not retain excluded domains
      for (const d of currentExcluded) {
        if (!newDomains[d]) {
          domStore.delete(d);
        }
      }

      metaStore.put(Array.from(currentExcluded), "excluded");

      // 2. Process Final List (Domains permanently locked)
      const finalReq = metaStore.get("final");
      finalReq.onsuccess = () => {
        let currentFinal;
        if (isFullSync && Array.isArray(finalList)) {
          currentFinal = new Set(finalList);
        } else {
          currentFinal = new Set(finalReq.result || []);
          if (Array.isArray(finalList)) {
            for (const d of finalList) currentFinal.add(d);
          }
        }
        metaStore.put(Array.from(currentFinal), "final");

        if (meta) {
          for (const [k, v] of Object.entries(meta)) {
            metaStore.put(v, k);
          }
        }
      };
      finalReq.onerror = () => {
        if (Array.isArray(finalList)) {
          metaStore.put(finalList, "final");
        }
        if (meta) {
          for (const [k, v] of Object.entries(meta)) {
            metaStore.put(v, k);
          }
        }
      };
    };
    metaReq.onerror = () => {
      if (Array.isArray(excludedList)) {
        metaStore.put(excludedList, "excluded");
      }
      if (Array.isArray(finalList)) {
        metaStore.put(finalList, "final");
      }
      if (meta) {
        for (const [k, v] of Object.entries(meta)) {
          metaStore.put(v, k);
        }
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function isMajorOrMinorUpgrade(latestVer, currentVer) {
  const p1 = (latestVer || "").replace(/^v/i, "").split(/[\.-]/).map(n => parseInt(n, 10) || 0);
  const p2 = (currentVer || "").replace(/^v/i, "").split(/[\.-]/).map(n => parseInt(n, 10) || 0);
  const major1 = p1[0] || 0;
  const minor1 = p1[1] || 0;
  const major2 = p2[0] || 0;
  const minor2 = p2[1] || 0;

  if (major1 > major2) return true;
  if (major1 === major2 && minor1 > minor2) return true;
  return false;
}

function updateExtensionBadge(isUpgradeAvailable, latest) {
  try {
    if (chrome.action) {
      if (isUpgradeAvailable) {
        chrome.action.setTitle({ title: "Upgrade available" });
        chrome.action.setBadgeText({ text: "UP" });
        chrome.action.setBadgeBackgroundColor({ color: "#facc15" });
        if (chrome.action.setBadgeTextColor) {
          chrome.action.setBadgeTextColor({ color: "#000000" });
        }
      } else {
        const ver = chrome.runtime?.getManifest?.()?.version || "1.3.0";
        chrome.action.setTitle({ title: `The Elon Report Extension v${ver}` });
        chrome.action.setBadgeText({ text: "" });
      }
    }
  } catch (e) {}
}

async function checkExtensionVersion(reportedVer = null, force = false) {
  try {
    let latest = reportedVer;

    if (!latest) {
      const storage = await chrome.storage.local.get(["lastVersionCheckTime", "latestVersion"]);
      const now = Date.now();
      const currentVersion = chrome.runtime?.getManifest?.()?.version || "1.3.0";
      if (!force && storage.lastVersionCheckTime && (now - storage.lastVersionCheckTime < 15 * 60 * 1000) && storage.latestVersion) {
        const isUpgrade = isMajorOrMinorUpgrade(storage.latestVersion, currentVersion);
        await chrome.storage.local.set({ isUpgradeAvailable: isUpgrade });
        updateExtensionBadge(isUpgrade, storage.latestVersion);
        return { isUpgradeAvailable: isUpgrade, latest: storage.latestVersion };
      }

      // 1. Try elon.report version API
      try {
        const verRes = await fetch(VERSION_API_URL, { cache: "no-cache" });
        if (verRes.ok) {
          const verData = await verRes.json();
          if (verData && verData.version) {
            latest = verData.version;
          }
        }
      } catch (e) {}

      // 2. Fallback to GitHub Releases API if needed
      if (!latest) {
        try {
          const ghRes = await fetch("https://api.github.com/repos/mlawrence06-lab/elon-report-extension/releases/latest", {
            headers: { "User-Agent": "ElonReportExtension" }
          });
          if (ghRes.ok) {
            const ghData = await ghRes.json();
            if (ghData && ghData.tag_name) {
              latest = ghData.tag_name.replace(/^v/i, "");
            }
          }
        } catch (e) {}
      }
    }

    if (!latest) return null;

    const currentVersion = chrome.runtime?.getManifest?.()?.version || "1.3.0";
    const isUpgradeAvailable = isMajorOrMinorUpgrade(latest, currentVersion);

    await chrome.storage.local.set({
      latestVersion: latest,
      isUpgradeAvailable: isUpgradeAvailable,
      lastVersionCheckTime: Date.now()
    });

    updateExtensionBadge(isUpgradeAvailable, latest);

    broadcastMessage({
      type: "UPGRADE_STATUS_UPDATED",
      isUpgradeAvailable,
      latestVersion: latest,
      currentVersion
    });

    return { isUpgradeAvailable, latest, current: currentVersion };
  } catch (err) {
    console.warn("Version check error:", err);
    return null;
  }
}

let isSyncInProgress = false;

async function syncDomains(force = false) {
  if (isSyncInProgress) return { status: "in_progress" };
  isSyncInProgress = true;

  try {
    const storage = await chrome.storage.local.get(["lastSyncTime", "domainCount"]);
    let lastSync = storage.lastSyncTime || 0;
    const now = Date.now();

    if (!lastSync) {
      try {
        const metaRes = await fetch(chrome.runtime.getURL("data/meta.json"));
        if (metaRes.ok) {
          const meta = await metaRes.json();
          lastSync = meta.updated_at ? meta.updated_at * 1000 : 0;
        }
      } catch (e) {}
    }

    if (!force && storage.domainCount > 0 && lastSync > 0 && (now - lastSync < 24 * 60 * 60 * 1000)) {
      isSyncInProgress = false;
      checkExtensionVersion(null, force).catch(() => {});
      return { status: "cached", lastSync, totalDomains: storage.domainCount };
    }

    broadcastMessage({ type: "SYNC_PROGRESS", text: "Checking for new records..." });

    const sinceParam = force ? 0 : (lastSync > 0 ? lastSync : 0);
    const url = `${DEFAULT_SYNC_URL}?since=${sinceParam}${force ? "&force=1" : ""}`;
    const fetchHeaders = { cache: "no-cache" };
    if (!force && lastSync > 0) {
      fetchHeaders.headers = { "If-Modified-Since": new Date(lastSync).toUTCString() };
    }
    const res = await fetch(url, fetchHeaders);

    if (res.status === 304) {
      await chrome.storage.local.set({ lastSyncTime: now });
      const currentCount = storage.domainCount || 422;
      const reportedVer = res.headers.get("X-ERE-Latest-Version") || null;
      checkExtensionVersion(reportedVer, force).catch(() => {});
      broadcastMessage({ type: "DOMAINS_SYNC_COMPLETED", totalDomains: currentCount, lastSync: now, newCount: 0, removedCount: 0 });
      isSyncInProgress = false;
      return { status: "not_modified", lastSync: now, totalDomains: currentCount, newCount: 0, removedCount: 0 };
    }

    if (res.ok) {
      const data = await res.json();
      const newDomains = data.domains || {};
      const removedDomains = Array.isArray(data.removed) ? data.removed : [];
      const newCount = Object.keys(newDomains).length;
      const removedCount = removedDomains.length;
      const totalCount = data.count || ((storage.domainCount || 422) + newCount - removedCount);
      const reportedVer = data.latest_extension_version || res.headers.get("X-ERE-Latest-Version") || null;
      checkExtensionVersion(reportedVer, force).catch(() => {});

      if (newCount > 0 || removedCount > 0 || data.is_incremental === false || Array.isArray(data.excluded) || Array.isArray(data.final)) {
        broadcastMessage({ type: "SYNC_PROGRESS", text: `Syncing ${newCount} added, ${removedCount} removed...` });
        const excluded = Array.isArray(data.excluded) ? data.excluded : [];
        const finalList = Array.isArray(data.final) ? data.final : [];
        await applyDeltaSyncToIndexedDB(newDomains, removedDomains, excluded, finalList, { count: totalCount, lastSync: now, is_incremental: data.is_incremental });
      }

      const toSet = {
        lastSyncTime: now,
        domainCount: totalCount
      };
      if (data.level_thresholds) {
        toSet.levelThresholds = data.level_thresholds;
      }
      await chrome.storage.local.set(toSet);
      await chrome.storage.local.remove(["trackedDomains", "excludedDomains"]);

      broadcastMessage({ type: "DOMAINS_SYNC_COMPLETED", totalDomains: totalCount, lastSync: now, newCount, removedCount });
      isSyncInProgress = false;
      return { status: "updated", count: totalCount, totalDomains: totalCount, lastSync: now, newCount, removedCount };
    }
  } catch (err) {
    broadcastMessage({ type: "SYNC_FAILED" });
  }

  isSyncInProgress = false;
  checkExtensionVersion(null, force).catch(() => {});
  const storage = await chrome.storage.local.get(["domainCount", "lastSyncTime"]);
  const currentCount = storage.domainCount || 422;
  broadcastMessage({ type: "DOMAINS_SYNC_COMPLETED", totalDomains: currentCount, lastSync: storage.lastSyncTime || null, newCount: 0, removedCount: 0 });
  return { status: "fallback", lastSync: storage.lastSyncTime || null, totalDomains: currentCount, newCount: 0, removedCount: 0 };
}

const SUBREDDIT_MAP = {
  "teslamotors": 1, "teslalounge": 1, "cybertruck": 1, "selfdrivingcars": 1, "rivian": 1, "lucidmotors": 1, "electricvehicles": 1, "boringcompany": 1, "loop": 1,
  "neuralink": 2, "bci": 2, "robotics": 2, "humanoidrobots": 2, "cybernetics": 2,
  "xai": 3, "grok": 3, "openai": 3, "chatgpt": 3, "anthropic": 3, "claudeai": 3, "localllama": 3, "machinelearning": 3, "artificial": 3, "singularity": 3,
  "spacex": 4, "spacexlounge": 4, "starlink": 4, "space": 4, "nasa": 4, "astronomy": 4, "rocketry": 4,
  "politics": 5, "politicaldiscussion": 5, "geopolitics": 5, "neutralpolitics": 5,
  "teslasolar": 6, "solar": 6, "renewableenergy": 6, "batteries": 6, "energy": 6,
  "teslainvestorsclub": 7, "tsla": 7, "stocks": 7, "wallstreetbets": 7, "investing": 7, "options": 7, "valueinvesting": 7,
  "bitcoin": 8, "dogecoin": 8, "cryptocurrency": 8, "cryptomarkets": 8, "btc": 8, "solana": 8, "ethereum": 8, "defi": 8,
  "elonmusk": 9, "twitter": 9, "x_twitter": 9, "freespeech": 9
};

function getBaseDomain(hostname, pathname) {
  const cleanHost = (hostname || "").toLowerCase().replace(/^www\./, "");
  if (cleanHost === "reddit.com" || cleanHost.endsWith(".reddit.com")) {
    const p = pathname || "";
    const match = p.match(/^\/r\/([a-zA-Z0-9_]+)/i);
    if (match && match[1]) {
      return `reddit.com/r/${match[1].toLowerCase()}`;
    }
    return "reddit.com";
  }
  return cleanHost;
}

let RECOGNIZED_MAP_CACHE = null;

async function lookupBundledShard(domain) {
  if (!domain) return null;
  if (!RECOGNIZED_MAP_CACHE) {
    try {
      const url = chrome.runtime.getURL("data/recognized_domains.json");
      const res = await fetch(url);
      if (res.ok) {
        RECOGNIZED_MAP_CACHE = await res.json();
      }
    } catch (e) {
      RECOGNIZED_MAP_CACHE = {};
    }
  }
  return RECOGNIZED_MAP_CACHE && RECOGNIZED_MAP_CACHE[domain] !== undefined
    ? RECOGNIZED_MAP_CACHE[domain]
    : null;
}

const CORE_FINAL_SEEDS = new Set([
  "tesla.com", "electrek.co", "insideevs.com", "boringcompany.com",
  "neuralink.com", "biorxiv.org", "cybernetics.org",
  "x.ai", "grok.com", "openai.com", "anthropic.com", "arxiv.org",
  "spacex.com", "starlink.com", "nasa.gov", "spacenews.com", "space.com",
  "solar.com", "pv-magazine.com",
  "sec.gov", "tradingview.com", "bloomberg.com", "wsj.com", "seekingalpha.com", "robinhood.com",
  "bitcointalk.org", "mempool.space", "binance.com", "coinbase.com", "stake.com", "dexscreener.com", "pump.fun",
  "x.com", "twitter.com",
  "google.com", "gmail.com", "mail.google.com", "inbox.google.com", "google.ca", "google.co.uk",
  "outlook.com", "outlook.live.com", "hotmail.com", "live.com", "msn.com", "mail.live.com",
  "yahoo.com", "mail.yahoo.com", "aol.com", "mail.aol.com",
  "proton.me", "protonmail.com", "mail.proton.me",
  "icloud.com", "mail.icloud.com",
  "zoho.com", "mail.zoho.com",
  "fastmail.com", "gmx.com", "gmx.net", "tuta.com", "tutanota.com",
  "mail.ru", "yandex.com", "mail.yandex.com", "mail.com",
  "reddit.com"
]);

async function getDomainStatusAsync(hostname, pathname) {
  if (!hostname) {
    return {
      status: "not_tracked_yet",
      categoryId: null,
      category: null,
      isTracked: false,
      isDoNotTrack: false,
      isNotTrackedYet: true,
      isFinal: false
    };
  }
  const cleanHost = hostname.toLowerCase().replace(/^www\./, "");

  if (cleanHost === "reddit.com" || cleanHost.endsWith(".reddit.com")) {
    if (pathname) {
      const match = pathname.match(/^\/r\/([a-zA-Z0-9_]+)/i);
      if (match && match[1]) {
        const sub = match[1].toLowerCase();
        if (SUBREDDIT_MAP[sub]) {
          const catId = SUBREDDIT_MAP[sub];
          return {
            status: "tracked",
            categoryId: catId,
            category: CATEGORIES[catId] || null,
            isTracked: true,
            isDoNotTrack: false,
            isNotTrackedYet: false,
            isFinal: true
          };
        }
      }
    }
    return {
      status: "do_not_track",
      categoryId: null,
      category: null,
      isTracked: false,
      isDoNotTrack: true,
      isNotTrackedYet: false,
      isFinal: true
    };
  }

  // 1. Fast path: Check bundled shards first (instant < 1ms, zero lock)
  let bundledDirect = await lookupBundledShard(cleanHost);
  const parts = cleanHost.split(".");
  let bundledRoot = null;
  if (bundledDirect === null && parts.length > 2) {
    const rootDomain = parts.slice(-2).join(".");
    bundledRoot = await lookupBundledShard(rootDomain);
  }
  const bundledMatch = (bundledDirect !== null && bundledDirect !== undefined) ? bundledDirect : bundledRoot;

  // 2. Fallback to IndexedDB (for dynamically synced domains, excluded domains, and finalized status)
  let isExcluded = false;
  let isFinal = CORE_FINAL_SEEDS.has(cleanHost) || (parts.length > 2 && CORE_FINAL_SEEDS.has(parts.slice(-2).join(".")));
  let idbMatch = null;
  let idbRootMatch = null;

  try {
    const db = await openDomainDB(100);
    await new Promise((resolve) => {
      let isDone = false;
      const done = () => {
        if (!isDone) {
          isDone = true;
          clearTimeout(timer);
          resolve();
        }
      };
      const timer = setTimeout(done, 80);

      try {
        const tx = db.transaction(["domains", "meta"], "readonly");
        const domStore = tx.objectStore("domains");
        const metaStore = tx.objectStore("meta");

        const domReq = domStore.get(cleanHost);
        domReq.onsuccess = () => {
          if (domReq.result !== undefined) {
            idbMatch = domReq.result;
          }

          const metaReq = metaStore.get("excluded");
          metaReq.onsuccess = () => {
            const excludedArr = metaReq.result || [];
            const excludedSet = new Set(excludedArr);
            if (excludedSet.has(cleanHost)) {
              isExcluded = true;
            } else if (parts.length > 2) {
              const rootDomain = parts.slice(-2).join(".");
              if (excludedSet.has(rootDomain)) {
                isExcluded = true;
              }
            }

            const finalReq = metaStore.get("final");
            finalReq.onsuccess = () => {
              const finalArr = finalReq.result || [];
              const finalSet = new Set(finalArr);
              if (finalSet.has(cleanHost)) {
                isFinal = true;
              } else if (parts.length > 2) {
                const rootDomain = parts.slice(-2).join(".");
                if (finalSet.has(rootDomain)) {
                  isFinal = true;
                }
              }

              if (idbMatch === null && parts.length > 2) {
                const rootDomain = parts.slice(-2).join(".");
                const rootReq = domStore.get(rootDomain);
                rootReq.onsuccess = () => {
                  if (rootReq.result !== undefined) {
                    idbRootMatch = rootReq.result;
                  }
                  done();
                };
                rootReq.onerror = () => done();
              } else {
                done();
              }
            };
            finalReq.onerror = () => done();
          };
          metaReq.onerror = () => done();
        };
        domReq.onerror = () => done();
      } catch (txErr) {
        done();
      }
    });
  } catch (err) {}

  if (isExcluded) {
    return {
      status: "do_not_track",
      categoryId: null,
      category: null,
      isTracked: false,
      isDoNotTrack: true,
      isNotTrackedYet: false,
      isFinal: !!isFinal
    };
  }

  const finalCatId = (idbMatch !== null && idbMatch !== undefined)
    ? idbMatch
    : ((bundledMatch !== null && bundledMatch !== undefined)
        ? bundledMatch
        : (idbRootMatch !== null && idbRootMatch !== undefined ? idbRootMatch : null));

  if (finalCatId !== null && finalCatId !== undefined && finalCatId > 0) {
    return {
      status: "tracked",
      categoryId: finalCatId,
      category: CATEGORIES[finalCatId] || null,
      isTracked: true,
      isDoNotTrack: false,
      isNotTrackedYet: false,
      isFinal: !!isFinal
    };
  }

  return {
    status: "not_tracked_yet",
    categoryId: null,
    category: null,
    isTracked: false,
    isDoNotTrack: false,
    isNotTrackedYet: true,
    isFinal: !!isFinal
  };
}

async function classifyUrlAsync(hostname, pathname) {
  const info = await getDomainStatusAsync(hostname, pathname);
  return info.categoryId;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case "GET_INITIAL_STATE": {
        const data = await chrome.storage.local.get([
          "ere_uuid",
          "ere_uuid_saved",
          "isPaused",
          "hudPosition",
          "personalStats",
          "pillarFilters",
          "lastSyncTime",
          "domainCount",
          "levelThresholds",
          "recentRankings",
          "idleOpacity",
          "bitcointalkDarkTheme",
          "stripToggleShortcut",
          "activeTab",
          "hudDisplayMode",
          "totalTrackedVisitors",
          "trendMode",
          "trendRange",
          "visitRange",
          "isUpgradeAvailable",
          "latestVersion"
        ]);

        if (!data.ere_uuid) {
          data.ere_uuid = generateUUID();
          await chrome.storage.local.set({ ere_uuid: data.ere_uuid });
        }

        if (!data.domainCount || !data.lastSyncTime) {
          syncDomains().catch(() => {});
        }

        if (!cachedGlobalTotal) {
          try {
            await Promise.race([
              fetchGlobalStats(),
              new Promise((r) => setTimeout(r, 600))
            ]);
          } catch (e) {}
        }

        const cleanHost = (msg.hostname || "").toLowerCase().replace(/^www\./, "");
        const domainInfo = await getDomainStatusAsync(msg.hostname, msg.pathname);
        const categoryId = domainInfo.categoryId;
        const category = domainInfo.category;
        const recentRankings = data.recentRankings || {};
        const cachedRanking = recentRankings[cleanHost] || null;

        const statsId = await generateDerivedId(data.ere_uuid, "erstats");
        const registerId = await generateDerivedId(data.ere_uuid, "erreg");
        const statsUrl = `https://elon.report/stats/?id=${encodeURIComponent(statsId)}`;
        const registerUrl = `https://elon.report/register/?ref=${encodeURIComponent(registerId)}`;

        sendResponse({
          uuid: data.ere_uuid,
          statsId,
          statsUrl,
          registerUrl,
          isUuidSaved: !!data.ere_uuid_saved,
          isPaused: !!data.isPaused,
          isModalOpen: false,
          activeTab: data.activeTab !== undefined ? data.activeTab : 1,
          hudDisplayMode: data.hudDisplayMode || "total",
          totalTrackedVisitors: Math.max(cachedGlobalTotal, parseInt(data.totalTrackedVisitors, 10) || 0),
          trendMode: data.trendMode || "rank",
          trendRange: data.trendRange || "28d",
          visitRange: data.visitRange || "24h",
          hudPosition: data.hudPosition || { x: null, y: null },
          idleOpacity: data.idleOpacity !== undefined ? data.idleOpacity : 100,
          bitcointalkDarkTheme: !!data.bitcointalkDarkTheme,
          stripToggleShortcut: data.stripToggleShortcut || "Alt+E",
          privacyHistory: volatilePrivacyLog.filter(item => Date.now() - item.time < 60 * 60 * 1000),
          category,
          categoryId,
          domainStatus: domainInfo.status,
          isDoNotTrack: domainInfo.isDoNotTrack,
          isNotTrackedYet: domainInfo.isNotTrackedYet,
          isFinal: domainInfo.isFinal,
          ranking: cachedRanking || { rank: 1, unique_visitors_24h: 1, total_category_domains_24h: 1, total_category_urls_24h: 1 },
          personalStats: data.personalStats,
          pillarFilters: data.pillarFilters,
          lastSyncTime: data.lastSyncTime || null,
          totalDomains: data.domainCount || 422,
          categories: CATEGORIES,
          levelThresholds: data.levelThresholds || { level_2: 10, level_3: 100, level_4: 1000 },
          isUpgradeAvailable: data.latestVersion ? isMajorOrMinorUpgrade(data.latestVersion, chrome.runtime?.getManifest?.()?.version || "1.3.0") : false,
          latestVersion: data.latestVersion || null,
          version: chrome.runtime?.getManifest?.()?.version || "1.3.0"
        });
        break;
      }

      case "GET_DERIVED_ID": {
        const { ere_uuid } = await chrome.storage.local.get("ere_uuid");
        const prefix = (msg.prefix || "erstats").trim();
        const derivedId = await generateDerivedId(ere_uuid, prefix);
        sendResponse({
          ok: true,
          prefix,
          derivedId,
          statsUrl: `https://elon.report/stats/?id=${encodeURIComponent(derivedId)}`
        });
        break;
      }

      case "GET_GLOBAL_STATS": {
        const total = await fetchGlobalStats();
        sendResponse({ ok: true, totalVisitors: total });
        break;
      }

      case "CONFIRM_UUID_SAVED": {
        await chrome.storage.local.set({ ere_uuid_saved: true });
        sendResponse({ ok: true, isUuidSaved: true });
        break;
      }

      case "RESTORE_UUID": {
        const newUuid = (msg.uuid || "").trim();
        let stats = { totalPagesTracked: 0, meritPoints: 0, pillarCounts: {} };
        let bttDark = true;
        let idleOpacity = 100;
        let hudPosition = { x: null, y: null };

        try {
          const statsFetchUrl = `${TRACKING_API_URL.replace('/track', '/stats')}?uuid=${encodeURIComponent(newUuid)}`;
          const res = await fetch(statsFetchUrl);
          if (res.ok) {
            const remote = await res.json();
            if (remote && (remote.exists || remote.total_visits !== undefined)) {
              stats.totalPagesTracked = remote.total_visits || (remote.client ? remote.client.total_visits : 0);
              stats.meritPoints = remote.merit_points || (remote.client ? remote.client.merit_points : 0);
              stats.pillarCounts = remote.pillar_counts || (remote.client ? remote.pillar_breakdown : {});

              if (remote.settings && remote.settings.bitcointalkDarkTheme !== undefined) {
                bttDark = !!remote.settings.bitcointalkDarkTheme;
              } else if (remote.bitcointalk_dark_theme !== undefined) {
                bttDark = !!remote.bitcointalk_dark_theme;
              }

              if (remote.settings && remote.settings.idleOpacity !== undefined) {
                const parsed = parseInt(remote.settings.idleOpacity, 10);
                if (!isNaN(parsed)) idleOpacity = Math.max(0, Math.min(100, parsed));
              }

              if (remote.settings && remote.settings.hudPosition !== undefined) {
                hudPosition = remote.settings.hudPosition;
              }
            }
          }
        } catch (err) {}

        await chrome.storage.local.set({
          ere_uuid: newUuid,
          ere_uuid_saved: true,
          personalStats: stats,
          bitcointalkDarkTheme: bttDark,
          idleOpacity: idleOpacity,
          hudPosition: hudPosition
        });

        broadcastMessage({ type: "BTT_DARK_THEME_CHANGED", enabled: bttDark });
        broadcastMessage({ type: "IDLE_OPACITY_CHANGED", opacity: idleOpacity });
        broadcastMessage({ type: "HUD_POS_CHANGED", x: hudPosition.x, y: hudPosition.y });

        fetch(SETTINGS_API_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ uuid: newUuid, settings: { bitcointalkDarkTheme: bttDark, idleOpacity: idleOpacity, hudPosition: hudPosition } })
        }).catch(() => {});

        const restoredStatsId = await generateDerivedId(newUuid, "erstats");
        const restoredRegisterId = await generateDerivedId(newUuid, "erreg");
        const restoredStatsUrl = `https://elon.report/stats/?id=${encodeURIComponent(restoredStatsId)}`;
        const restoredRegisterUrl = `https://elon.report/register/?ref=${encodeURIComponent(restoredRegisterId)}`;

        sendResponse({
          ok: true,
          uuid: newUuid,
          stats,
          bitcointalkDarkTheme: bttDark,
          idleOpacity,
          hudPosition,
          statsId: restoredStatsId,
          statsUrl: restoredStatsUrl,
          registerUrl: restoredRegisterUrl
        });
        break;
      }

      case "GET_RANK_TREND": {
        const domain = (msg.domain || "").toLowerCase().trim();
        const catId = msg.categoryId || 0;
        const range = msg.range || "28d";

        try {
          const trendUrl = `${TRACKING_API_URL.replace('/track', '/rank-trend')}?domain=${encodeURIComponent(domain)}&category_id=${catId}&range=${encodeURIComponent(range)}`;
          const res = await fetch(trendUrl);
          if (res.ok) {
            const data = await res.json();
            sendResponse(data);
            break;
          }
        } catch (err) {}

        sendResponse({
          success: true,
          domain,
          category_id: catId,
          range,
          current_rank: 1,
          peak: 1,
          low: 1,
          delta: 0,
          delta_str: "0 (Stable)",
          points: []
        });
        break;
      }

      case "OPEN_SETTINGS_PAGE": {
        await openSettingsTab();
        sendResponse({ ok: true });
        break;
      }

      case "TOGGLE_PAUSE": {
        const { isPaused } = await chrome.storage.local.get("isPaused");
        const nextState = !isPaused;
        await chrome.storage.local.set({ isPaused: nextState });

        broadcastMessage({ type: "PAUSE_STATE_CHANGED", isPaused: nextState });
        sendResponse({ isPaused: nextState });
        break;
      }

      case "SAVE_HUD_POS": {
        const hudPos = { x: msg.x, y: msg.y };
        await chrome.storage.local.set({ hudPosition: hudPos });
        broadcastMessage({ type: "HUD_POS_CHANGED", x: hudPos.x, y: hudPos.y });
        const { ere_uuid } = await chrome.storage.local.get("ere_uuid");
        if (ere_uuid) {
          fetch(SETTINGS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ uuid: ere_uuid, settings: { hudPosition: hudPos } })
          }).catch(() => {});
        }
        sendResponse({ ok: true });
        break;
      }

      case "LOG_PAGE_TRACK": {
        const { isPaused, personalStats, ere_uuid, levelThresholds } = await chrome.storage.local.get([
          "isPaused",
          "personalStats",
          "ere_uuid",
          "levelThresholds"
        ]);

        if (isPaused) {
          sendResponse({ tracked: false, reason: "paused" });
          return;
        }

        const catId = msg.categoryId;
        if (catId) {
          const stats = personalStats || { totalPagesTracked: 0, meritPoints: 0, pillarCounts: {}, visitedSites: {} };
          stats.visitedSites = stats.visitedSites || {};
          
          const cleanDomain = msg.domain || getBaseDomain(msg.hostname, msg.pathname);
          const now = Date.now();
          const lastVisitTime = stats.visitedSites[cleanDomain] || 0;
          const isWithin24h = (now - lastVisitTime) < (24 * 60 * 60 * 1000);

          let rankData = { rank: 1, unique_visitors_24h: 1, total_category_domains_24h: 1, total_category_urls_24h: 1 };
          let thresholds = levelThresholds || { level_2: 10, level_3: 100, level_4: 1000 };

          const { recentRankings } = await chrome.storage.local.get("recentRankings");
          const rankingsMap = recentRankings || {};
          if (rankingsMap[cleanDomain]) {
            rankData = rankingsMap[cleanDomain];
          }

          const domainInfo = await getDomainStatusAsync(cleanDomain);

          // If the domain is at the top of the list, edit it. Otherwise, add a new record.
          if (volatilePrivacyLog.length > 0 && volatilePrivacyLog[0].domain === cleanDomain) {
            volatilePrivacyLog[0].time = now;
            volatilePrivacyLog[0].isTracked = true;
            volatilePrivacyLog[0].categoryId = catId;
            volatilePrivacyLog[0].status = "tracked";
            volatilePrivacyLog[0].isDoNotTrack = false;
            volatilePrivacyLog[0].isNotTrackedYet = false;
            volatilePrivacyLog[0].isFinal = domainInfo.isFinal;
          } else {
            volatilePrivacyLog.unshift({
              domain: cleanDomain,
              time: now,
              isTracked: true,
              categoryId: catId,
              status: "tracked",
              isDoNotTrack: false,
              isNotTrackedYet: false,
              isFinal: domainInfo.isFinal
            });
          }
          const pruneCutoff = now - (60 * 60 * 1000);
          while (volatilePrivacyLog.length > 250 || (volatilePrivacyLog.length > 0 && volatilePrivacyLog[volatilePrivacyLog.length - 1].time < pruneCutoff)) {
            volatilePrivacyLog.pop();
          }

          // Local merit points & visit gate (strictly increments once per 24h per domain)
          if (!isWithin24h) {
            stats.visitedSites[cleanDomain] = now;
            stats.pillarCounts[catId] = (stats.pillarCounts[catId] || 0) + 1;
            stats.meritPoints = (stats.meritPoints || 0) + 1;
            stats.totalPagesTracked = (stats.totalPagesTracked || 0) + 1;
          }

          let updatedGlobalTotal = null;
          let visitId = null;

          // Always send telemetry to server on every visit/refresh (UUID, domain, category_id ONLY)
          try {
            const res = await fetch(TRACKING_API_URL, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                uuid: ere_uuid,
                domain: cleanDomain,
                category_id: catId
              })
            });
            if (res.ok) {
              const remote = await res.json();
              if (remote && remote.success) {
                visitId = remote.visit_id || null;
                stats.totalPagesTracked = remote.total_visits || stats.totalPagesTracked;
                stats.meritPoints = remote.merit_points !== undefined ? remote.merit_points : stats.meritPoints;
                if (remote.pillar_counts) {
                  stats.pillarCounts = remote.pillar_counts;
                }
                if (remote.level_thresholds) {
                  thresholds = remote.level_thresholds;
                }
                rankData = {
                  rank: remote.rank || 1,
                  total_pillar_domains: remote.total_pillar_domains || remote.total_category_domains_24h || 1,
                  unique_visitors_24h: remote.unique_visitors_24h || 1,
                  domain_total_visits: remote.domain_total_visits || 1,
                  domain_unique_visitors: remote.domain_unique_visitors || remote.unique_visitors_24h || 1,
                  total_category_domains_24h: remote.total_category_domains_24h || remote.total_category_urls_24h || 1,
                  total_category_urls_24h: remote.total_category_domains_24h || remote.total_category_urls_24h || 1
                };
                if (remote.global_total_visits !== undefined) {
                  updatedGlobalTotal = recordGlobalTotal(remote.global_total_visits);
                }
              }
            }
          } catch (err) {}

          rankingsMap[cleanDomain] = rankData;

          await chrome.storage.local.set({ 
            personalStats: stats, 
            levelThresholds: thresholds,
            recentRankings: rankingsMap
          });

          sendResponse({
            tracked: true,
            visitId,
            stats,
            ranking: rankData,
            levelThresholds: thresholds,
            globalTotalVisits: updatedGlobalTotal
          });
        } else {
          sendResponse({ tracked: false, reason: "filtered" });
        }
        break;
      }

      case "LOG_DWELL_TIME": {
        const visitId = parseInt(msg.visitId || 0, 10);
        const dwellSeconds = Math.max(0, Math.min(86400, Math.round(msg.dwellSeconds || 0)));
        if (visitId > 0) {
          const { ere_uuid } = await chrome.storage.local.get("ere_uuid");
          if (ere_uuid) {
            fetch(DWELL_API_URL, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              keepalive: true,
              body: JSON.stringify({
                visit_id: visitId,
                uuid: ere_uuid,
                dwell_seconds: dwellSeconds
              })
            }).catch(() => {});
          }
        }
        sendResponse({ ok: true });
        break;
      }

      case "LOG_UNTRACKED_DOMAIN": {
        // Recognized-Domains-Only mode: never record unrecognized domains locally or remotely.
        sendResponse({ ok: true, ignored: true });
        break;
      }

      case "GET_PRIVACY_LOG": {
        const pruneCutoff = Date.now() - (60 * 60 * 1000);
        while (volatilePrivacyLog.length && volatilePrivacyLog[volatilePrivacyLog.length - 1].time < pruneCutoff) {
          volatilePrivacyLog.pop();
        }
        sendResponse({ history: volatilePrivacyLog });
        break;
      }

      case "SAVE_IDLE_OPACITY": {
        const parsed = parseInt(msg.opacity, 10);
        const op = Math.max(0, Math.min(100, isNaN(parsed) ? 100 : parsed));
        await chrome.storage.local.set({ idleOpacity: op });
        broadcastMessage({ type: "IDLE_OPACITY_CHANGED", opacity: op });
        const { ere_uuid } = await chrome.storage.local.get("ere_uuid");
        if (ere_uuid) {
          fetch(SETTINGS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ uuid: ere_uuid, settings: { idleOpacity: op } })
          }).catch(() => {});
        }
        sendResponse({ ok: true, opacity: op });
        break;
      }

      case "SAVE_BTT_DARK_THEME": {
        const enabled = !!msg.enabled;
        await chrome.storage.local.set({ bitcointalkDarkTheme: enabled });
        broadcastMessage({ type: "BTT_DARK_THEME_CHANGED", enabled });
        const { ere_uuid } = await chrome.storage.local.get("ere_uuid");
        if (ere_uuid) {
          fetch(SETTINGS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ uuid: ere_uuid, settings: { bitcointalkDarkTheme: enabled } })
          }).catch(() => {});
        }
        sendResponse({ ok: true, enabled });
        break;
      }

      case "SAVE_SHORTCUT": {
        const shortcut = (msg.shortcut || "Alt+E").trim() || "Alt+E";
        await chrome.storage.local.set({ stripToggleShortcut: shortcut });
        broadcastMessage({ type: "SHORTCUT_CHANGED", shortcut });
        sendResponse({ ok: true, shortcut });
        break;
      }

      case "SAVE_PILLAR_FILTERS": {
        await chrome.storage.local.set({ pillarFilters: msg.filters });
        sendResponse({ ok: true });
        break;
      }

      case "RESET_ERE": {
        await chrome.storage.local.set({
          hudPosition: { x: null, y: null },
          idleOpacity: 100,
          bitcointalkDarkTheme: false
        });
        broadcastMessage({ type: "HUD_POS_CHANGED", x: null, y: null });
        broadcastMessage({ type: "IDLE_OPACITY_CHANGED", opacity: 100 });
        broadcastMessage({ type: "BTT_DARK_THEME_CHANGED", enabled: false });
        const { ere_uuid } = await chrome.storage.local.get("ere_uuid");
        if (ere_uuid) {
          fetch(SETTINGS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              uuid: ere_uuid,
              settings: { hudPosition: { x: null, y: null }, idleOpacity: 100, bitcointalkDarkTheme: false }
            })
          }).catch(() => {});
        }
        sendResponse({ ok: true });
        break;
      }

      case "GET_STATS_LIVE": {
        const { ere_uuid, personalStats } = await chrome.storage.local.get(["ere_uuid", "personalStats"]);
        try {
          const res = await fetch(`${STATS_API_URL}?uuid=${encodeURIComponent(ere_uuid)}`);
          if (res.ok) {
            const data = await res.json();
            if (data.exists) {
              const updated = {
                totalPagesTracked: data.total_visits,
                meritPoints: data.merit_points,
                pillarCounts: data.pillar_counts || {}
              };
              await chrome.storage.local.set({ personalStats: updated });
              sendResponse({ ok: true, stats: updated });
              return;
            }
          }
        } catch (e) {}
        sendResponse({ ok: true, stats: personalStats });
        break;
      }

      case "SUBMIT_DOMAIN": {
        const { domain, category_id, is_report } = msg;
        const catId = parseInt(category_id !== undefined ? category_id : 0, 10);
        const { ere_uuid } = await chrome.storage.local.get("ere_uuid");
        const cleanHost = (domain || "").toLowerCase().replace(/^www\./, "");

        try {
          const res = await fetch(SUBMIT_DOMAIN_API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              domain: cleanHost,
              pillar_id: catId,
              category_id: catId,
              uuid: ere_uuid,
              is_report: !!is_report,
              note: is_report ? "Recategorization report via ERE" : "Submitted via ERE extension"
            })
          });
          const data = await res.json().catch(() => null);
          if (res.ok && (!data || data.ok !== false)) {
            sendResponse({
              success: true,
              pending: true,
              domain: cleanHost,
              categoryId: catId,
              isReport: !!is_report,
              message: data?.message || (is_report ? "Report submitted for review." : "Domain submitted for review."),
              category: CATEGORIES[catId] || { id: 0, name: "Exclude / Not Relevant", short: "Excluded" }
            });
          } else {
            sendResponse({
              success: false,
              error: data?.error || data?.message || (data?.code === 'domain_finalized' ? 'This domain classification is final and cannot be modified.' : `Submission failed (${res.status})`),
              domain: cleanHost,
              categoryId: catId,
              isReport: !!is_report
            });
          }
        } catch (e) {
          sendResponse({
            success: false,
            error: e.message,
            domain: cleanHost,
            categoryId: catId,
            isReport: !!is_report
          });
        }
        break;
      }

      case "CHECK_EXTENSION_VERSION": {
        const res = await checkExtensionVersion(null, !!msg.force);
        sendResponse(res || { isUpgradeAvailable: false });
        break;
      }

      case "FORCE_SYNC": {
        const result = await syncDomains(true);
        sendResponse({ ok: true, ...(result || { status: "complete" }) });
        break;
      }

      default:
        sendResponse({ error: "Unknown message type" });
    }
  })();
  return true;
});
