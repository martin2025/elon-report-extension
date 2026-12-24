const TRACKING_API_URL = "https://elon.report/api/ere/track";
const DWELL_API_URL = "https://elon.report/api/ere/dwell";
const DEFAULT_SYNC_URL = "https://elon.report/api/ere/domains";
const SETTINGS_API_URL = "https://elon.report/api/ere/settings";
const VERSION_API_URL = "https://elon.report/api/ere/version";
const STATS_API_URL = "https://elon.report/api/ere/stats";
const BTC_PRICE_API_URL = "https://elon.report/api/ere/btc-price";
const GITHUB_RELEASES_URL = "https://api.github.com/repos/martin2025/elon-report-extension/releases/latest";

const ERE_VERSION = chrome.runtime?.getManifest?.()?.version || "1.5.1";
const DEFAULT_DOMAIN_COUNT = 432;
const DEFAULT_LEVEL_THRESHOLDS = { level_2: 10, level_3: 100, level_4: 1000 };
const TIMESTAMP_BURST_DEBOUNCE_MS = 2000;
const PRIVACY_LOG_TTL_MS = 60 * 60 * 1000;
const PRIVACY_LOG_MAX_ITEMS = 250;
const ALLOWED_BANNER_DELAYS = [0, 1, 2, 5, 10, 15, 30, -1];
const ALLOWED_BTC_DISPLAY_MODES = ["off", "usd", "usd_change", "sats", "eur"];
const PILLAR_RETURN_MAP_KEY = "pillarModalReturnMap";
const VALID_SECTION_IDS = [
  "banner-behavior",
  "bitcointalk",
  "identity-account",
  "site-registry",
  "activity-pillars",
  "privacy-telemetry"
];

const CATEGORIES = {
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

let btcPriceCache = { data: null, fetchedAt: 0 };
let recognizedMapCache = null;
let isSyncInProgress = false;
let lastTimestampCheckMs = 0;
const pillarModalReturnFallback = new Map();
const volatilePrivacyLog = [];

function prunePrivacyLog(now = Date.now()) {
  const cutoff = now - PRIVACY_LOG_TTL_MS;
  while (
    volatilePrivacyLog.length > PRIVACY_LOG_MAX_ITEMS ||
    (volatilePrivacyLog.length > 0 && volatilePrivacyLog[volatilePrivacyLog.length - 1].time < cutoff)
  ) {
    volatilePrivacyLog.pop();
  }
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

function normalizeBtcPriceDisplay(val) {
  return ALLOWED_BTC_DISPLAY_MODES.includes(val) ? val : "off";
}

function normalizeBannerDelay(val) {
  if (val === undefined || val === null || val === "") return -1;
  const n = Number(val);
  return ALLOWED_BANNER_DELAYS.includes(n) ? n : -1;
}

function normalizeSectionState(raw) {
  const valid = new Set(VALID_SECTION_IDS);
  const minimized = Array.isArray(raw?.minimized)
    ? [...new Set(raw.minimized.filter((id) => typeof id === "string" && valid.has(id)))]
    : [];
  const hidden = Array.isArray(raw?.hidden)
    ? [...new Set(raw.hidden.filter((id) => typeof id === "string" && valid.has(id)))]
    : [];
  return { minimized, hidden };
}

function generateUUID() {
  return "ere_" + crypto.randomUUID();
}

async function generateDerivedId(uuid, prefix = "erstats") {
  const cleanPrefix = String(prefix || "erstats").toLowerCase().replace(/[^a-z0-9_-]/g, "") || "erstats";
  const cleanUuid = String(uuid || "").trim();
  if (!cleanUuid) return "";

  const msgBuffer = new TextEncoder().encode(cleanPrefix + ":" + cleanUuid);
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  const hex = Array.from(new Uint8Array(hashBuffer), (b) => b.toString(16).padStart(2, "0")).join("");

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
  } catch (_) {}
}

async function syncSettingsToServer(uuid, settings) {
  if (!uuid) return;
  fetch(SETTINGS_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ uuid, settings })
  }).catch(() => {});
}

async function persistSetting(storageKey, value, broadcastMsg) {
  await chrome.storage.local.set({ [storageKey]: value });
  broadcastMessage(broadcastMsg);
  const { ere_uuid } = await chrome.storage.local.get("ere_uuid");
  await syncSettingsToServer(ere_uuid, { [storageKey]: value });
}

async function getPillarReturnMap() {
  try {
    if (chrome.storage?.session) {
      const res = await chrome.storage.session.get(PILLAR_RETURN_MAP_KEY);
      if (res?.[PILLAR_RETURN_MAP_KEY] && typeof res[PILLAR_RETURN_MAP_KEY] === "object") {
        return { ...res[PILLAR_RETURN_MAP_KEY] };
      }
    }
  } catch (_) {}
  return Object.fromEntries(pillarModalReturnFallback.entries());
}

async function setPillarReturnEntry(modalTabId, entry) {
  const key = String(modalTabId);
  pillarModalReturnFallback.set(key, entry);
  try {
    if (chrome.storage?.session) {
      const map = await getPillarReturnMap();
      map[key] = entry;
      await chrome.storage.session.set({ [PILLAR_RETURN_MAP_KEY]: map });
    }
  } catch (_) {}
}

async function consumePillarReturnEntry(modalTabId) {
  const key = String(modalTabId);
  const map = await getPillarReturnMap();
  const entry = map[key] || pillarModalReturnFallback.get(key) || null;
  pillarModalReturnFallback.delete(key);
  if (map[key]) {
    delete map[key];
    try {
      if (chrome.storage?.session) {
        await chrome.storage.session.set({ [PILLAR_RETURN_MAP_KEY]: map });
      }
    } catch (_) {}
  }
  return entry;
}

async function fetchBtcPriceCached() {
  const now = Date.now();
  if (btcPriceCache.data && (now - btcPriceCache.fetchedAt) < 55000) {
    return btcPriceCache.data;
  }
  try {
    const res = await fetch(BTC_PRICE_API_URL, { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      if (json?.ok && json.usd) {
        btcPriceCache = { data: json, fetchedAt: now };
        chrome.storage.local.set({ btcPriceData: json }).catch(() => {});
        return json;
      }
    }
  } catch (_) {}
  if (btcPriceCache.data) return btcPriceCache.data;
  try {
    const stored = await chrome.storage.local.get("btcPriceData");
    if (stored?.btcPriceData?.usd) {
      btcPriceCache = { data: stored.btcPriceData, fetchedAt: now - 45000 };
      return stored.btcPriceData;
    }
  } catch (_) {}
  return null;
}

function isMajorOrMinorUpgrade(latestVer, currentVer) {
  const p1 = (latestVer || "").replace(/^v/i, "").split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const p2 = (currentVer || "").replace(/^v/i, "").split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const major1 = p1[0] || 0;
  const minor1 = p1[1] || 0;
  const major2 = p2[0] || 0;
  const minor2 = p2[1] || 0;
  if (major1 > major2) return true;
  if (major1 === major2 && minor1 > minor2) return true;
  return false;
}

function updateExtensionBadge(isUpgradeAvailable) {
  try {
    if (!chrome.action) return;
    if (isUpgradeAvailable) {
      chrome.action.setTitle({ title: "Upgrade available" });
      chrome.action.setBadgeText({ text: "UP" });
      chrome.action.setBadgeBackgroundColor({ color: "#facc15" });
      if (chrome.action.setBadgeTextColor) {
        chrome.action.setBadgeTextColor({ color: "#000000" });
      }
    } else {
      chrome.action.setTitle({ title: `The Elon Report Extension v${ERE_VERSION}` });
      chrome.action.setBadgeText({ text: "" });
    }
  } catch (_) {}
}

async function checkExtensionVersion(reportedVer = null, force = false) {
  try {
    let latest = reportedVer;

    if (!latest) {
      const storage = await chrome.storage.local.get(["lastVersionCheckTime", "latestVersion"]);
      const now = Date.now();
      if (!force && storage.lastVersionCheckTime && (now - storage.lastVersionCheckTime < 15 * 60 * 1000) && storage.latestVersion) {
        const isUpgrade = isMajorOrMinorUpgrade(storage.latestVersion, ERE_VERSION);
        await chrome.storage.local.set({ isUpgradeAvailable: isUpgrade });
        updateExtensionBadge(isUpgrade);
        return { isUpgradeAvailable: isUpgrade, latest: storage.latestVersion };
      }

      try {
        const verRes = await fetch(VERSION_API_URL, { cache: "no-cache" });
        if (verRes.ok) {
          const verData = await verRes.json();
          if (verData?.version) latest = verData.version;
        }
      } catch (_) {}

      if (!latest) {
        try {
          const ghRes = await fetch(GITHUB_RELEASES_URL, {
            headers: { "User-Agent": "ElonReportExtension" }
          });
          if (ghRes.ok) {
            const ghData = await ghRes.json();
            if (ghData?.tag_name) latest = ghData.tag_name.replace(/^v/i, "");
          }
        } catch (_) {}
      }
    }

    if (!latest) return null;

    const isUpgradeAvailable = isMajorOrMinorUpgrade(latest, ERE_VERSION);
    await chrome.storage.local.set({
      latestVersion: latest,
      isUpgradeAvailable,
      lastVersionCheckTime: Date.now()
    });

    updateExtensionBadge(isUpgradeAvailable);
    broadcastMessage({
      type: "UPGRADE_STATUS_UPDATED",
      isUpgradeAvailable,
      latestVersion: latest,
      currentVersion: ERE_VERSION
    });

    return { isUpgradeAvailable, latest, current: ERE_VERSION };
  } catch (_) {
    return null;
  }
}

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
        if (!db.objectStoreNames.contains("domains")) db.createObjectStore("domains");
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      };
      req.onsuccess = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(req.result);
        } else {
          req.result.close();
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

async function applyDeltaSyncToIndexedDB(newDomains, removedDomains, lockedList, meta) {
  const db = await openDomainDB();
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(["domains", "meta"], "readwrite");
    } catch (e) {
      db.close();
      reject(e);
      return;
    }

    const domStore = tx.objectStore("domains");
    const metaStore = tx.objectStore("meta");
    const isFullSync = meta && meta.is_incremental === false;
    const newEntries = Object.entries(newDomains);

    if (isFullSync && newEntries.length > 0) {
      domStore.clear();
    }

    for (const [dom, cat] of newEntries) {
      domStore.put(cat, dom);
    }

    for (const dom of removedDomains) {
      domStore.delete(dom);
    }

    const writeMeta = () => {
      if (meta) {
        for (const [k, v] of Object.entries(meta)) {
          metaStore.put(v, k);
        }
      }
    };

    const metaReq = metaStore.get("excluded");
    metaReq.onsuccess = () => {
      const currentExcluded = isFullSync
        ? new Set(removedDomains)
        : new Set([...(metaReq.result || []), ...removedDomains]);

      for (const dom of Object.keys(newDomains)) {
        currentExcluded.delete(dom);
      }
      for (const d of currentExcluded) {
        if (!newDomains[d]) domStore.delete(d);
      }

      metaStore.put(Array.from(currentExcluded), "excluded");

      const lockedReq = metaStore.get("locked");
      lockedReq.onsuccess = () => {
        const currentLocked = isFullSync
          ? new Set(lockedList)
          : new Set([...(lockedReq.result || []), ...lockedList]);
        metaStore.put(Array.from(currentLocked), "locked");
        writeMeta();
      };
      lockedReq.onerror = () => {
        metaStore.put(lockedList, "locked");
        writeMeta();
      };
    };
    metaReq.onerror = () => {
      metaStore.put(removedDomains, "excluded");
      metaStore.put(lockedList, "locked");
      writeMeta();
    };

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error || new Error("IndexedDB transaction aborted"));
    };
  });
}

async function syncDomains(force = false) {
  if (isSyncInProgress) return { status: "in_progress" };
  const now = Date.now();
  if (!force && lastTimestampCheckMs > 0 && (now - lastTimestampCheckMs < TIMESTAMP_BURST_DEBOUNCE_MS)) {
    return { status: "debounced" };
  }
  isSyncInProgress = true;
  lastTimestampCheckMs = now;

  try {
    const storage = await chrome.storage.local.get(["lastSyncTime", "domainUpdatedAt", "domainCount"]);
    let domainTs = parseInt(storage.domainUpdatedAt, 10) || 0;

    if (!domainTs && !force) {
      try {
        const metaRes = await fetch(chrome.runtime.getURL("data/meta.json"));
        if (metaRes.ok) {
          const meta = await metaRes.json();
          domainTs = meta.updated_at ? (parseInt(meta.updated_at, 10) || 0) : 0;
        }
      } catch (_) {}
    }

    const sinceParam = force ? 0 : domainTs;
    const url = `${DEFAULT_SYNC_URL}?since=${sinceParam}${force ? "&force=1" : ""}`;
    const res = await fetch(url, { cache: "no-store" });

    if (res.status === 304) {
      const serverTs = parseInt(res.headers.get("X-ERE-Domains-Timestamp"), 10) || domainTs;
      const tsUpdates = { lastSyncTime: now };
      if (serverTs > 0) tsUpdates.domainUpdatedAt = serverTs;
      await chrome.storage.local.set(tsUpdates);
      const currentCount = storage.domainCount || DEFAULT_DOMAIN_COUNT;
      const reportedVer = res.headers.get("X-ERE-Latest-Version") || null;
      checkExtensionVersion(reportedVer, force).catch(() => {});
      if (force) {
        broadcastMessage({
          type: "DOMAINS_SYNC_COMPLETED",
          totalDomains: currentCount,
          lastSync: now,
          domainUpdatedAt: serverTs || domainTs,
          newCount: 0,
          removedCount: 0
        });
      }
      isSyncInProgress = false;
      return {
        status: "not_modified",
        lastSync: now,
        domainUpdatedAt: serverTs || domainTs,
        totalDomains: currentCount,
        newCount: 0,
        removedCount: 0
      };
    }

    if (res.ok) {
      const data = await res.json();
      const newDomains = data.domains || {};
      const removedDomains = Array.isArray(data.removed) ? data.removed : [];
      const lockedList = Array.isArray(data.locked) ? data.locked : [];
      const newCount = Object.keys(newDomains).length;
      const removedCount = removedDomains.length;
      const totalCount = data.count || ((storage.domainCount || DEFAULT_DOMAIN_COUNT) + newCount - removedCount);
      const serverTs = parseInt(data.updated_at || res.headers.get("X-ERE-Domains-Timestamp"), 10) || Math.floor(now / 1000);
      const reportedVer = data.latest_extension_version || res.headers.get("X-ERE-Latest-Version") || null;
      checkExtensionVersion(reportedVer, force).catch(() => {});

      if (newCount > 0 || removedCount > 0 || data.is_incremental === false || lockedList.length > 0) {
        await applyDeltaSyncToIndexedDB(newDomains, removedDomains, lockedList, {
          count: totalCount,
          lastSync: now,
          updatedAt: serverTs,
          is_incremental: data.is_incremental
        });
      }

      const toSet = {
        lastSyncTime: now,
        domainUpdatedAt: serverTs,
        domainCount: totalCount
      };
      if (data.level_thresholds) {
        toSet.levelThresholds = data.level_thresholds;
      }
      await chrome.storage.local.set(toSet);

      broadcastMessage({
        type: "DOMAINS_SYNC_COMPLETED",
        totalDomains: totalCount,
        lastSync: now,
        domainUpdatedAt: serverTs,
        newCount,
        removedCount
      });
      isSyncInProgress = false;
      return {
        status: "updated",
        totalDomains: totalCount,
        lastSync: now,
        domainUpdatedAt: serverTs,
        newCount,
        removedCount
      };
    }
  } catch (_) {}

  isSyncInProgress = false;
  checkExtensionVersion(null, force).catch(() => {});
  const storage = await chrome.storage.local.get(["domainCount", "lastSyncTime", "domainUpdatedAt"]);
  if (force) {
    broadcastMessage({ type: "SYNC_FAILED" });
  }
  return {
    status: "failed",
    lastSync: storage.lastSyncTime || null,
    domainUpdatedAt: storage.domainUpdatedAt || null,
    totalDomains: storage.domainCount || DEFAULT_DOMAIN_COUNT,
    newCount: 0,
    removedCount: 0
  };
}

async function lookupBundledShard(domain) {
  if (!domain) return null;
  if (!recognizedMapCache) {
    try {
      const res = await fetch(chrome.runtime.getURL("data/recognized_domains.json"));
      recognizedMapCache = res.ok ? await res.json() : {};
    } catch (_) {
      recognizedMapCache = {};
    }
  }
  return recognizedMapCache && recognizedMapCache[domain] !== undefined
    ? recognizedMapCache[domain]
    : null;
}

function buildDomainStatus(categoryId, locked) {
  if (categoryId !== null) {
    return {
      status: "tracked",
      categoryId,
      category: CATEGORIES[categoryId] || null,
      isTracked: true,
      isPillarLocked: locked
    };
  }
  return {
    status: locked ? "pillar_locked" : "not_tracked_yet",
    categoryId: null,
    category: null,
    isTracked: false,
    isPillarLocked: locked
  };
}

async function getDomainStatusAsync(hostname, pathname) {
  if (!hostname) return buildDomainStatus(null, false);

  const lookupKey = getBaseDomain(hostname, pathname);
  if (!lookupKey) return buildDomainStatus(null, false);

  const isSubreddit = lookupKey.startsWith("reddit.com/r/");
  const parts = isSubreddit ? [] : lookupKey.split(".");
  const rootDomain = parts.length > 2 ? parts.slice(-2).join(".") : null;

  const bundledDirect = await lookupBundledShard(lookupKey);
  const bundledRoot = (bundledDirect === null && rootDomain) ? await lookupBundledShard(rootDomain) : null;

  let idbDirect = null;
  let idbRoot = null;
  let removedSet = new Set();
  let lockedSet = new Set();

  try {
    const db = await openDomainDB(100);
    await new Promise((resolve) => {
      let isDone = false;
      const done = () => {
        if (!isDone) {
          isDone = true;
          clearTimeout(timer);
          db.close();
          resolve();
        }
      };
      const timer = setTimeout(done, 80);

      try {
        const tx = db.transaction(["domains", "meta"], "readonly");
        const domStore = tx.objectStore("domains");
        const metaStore = tx.objectStore("meta");
        tx.oncomplete = done;
        tx.onerror = done;
        tx.onabort = done;

        const domReq = domStore.get(lookupKey);
        domReq.onsuccess = () => {
          if (domReq.result !== undefined) idbDirect = domReq.result;
          const metaReq = metaStore.get("excluded");
          metaReq.onsuccess = () => {
            removedSet = new Set(Array.isArray(metaReq.result) ? metaReq.result : []);
            const lockReq = metaStore.get("locked");
            lockReq.onsuccess = () => {
              if (Array.isArray(lockReq.result)) lockedSet = new Set(lockReq.result);
              if (rootDomain) {
                const rootReq = domStore.get(rootDomain);
                rootReq.onsuccess = () => {
                  if (rootReq.result !== undefined) idbRoot = rootReq.result;
                  done();
                };
                rootReq.onerror = done;
              } else {
                done();
              }
            };
            lockReq.onerror = done;
          };
          metaReq.onerror = done;
        };
        domReq.onerror = done;
      } catch (_) {
        done();
      }
    });
  } catch (_) {}

  if (removedSet.has(lookupKey)) {
    return buildDomainStatus(null, lockedSet.has(lookupKey));
  }

  const directCat = (idbDirect !== null && idbDirect > 0)
    ? idbDirect
    : ((bundledDirect !== null && bundledDirect > 0) ? bundledDirect : null);
  if (directCat !== null) {
    return buildDomainStatus(directCat, lockedSet.has(lookupKey));
  }

  if (rootDomain && removedSet.has(rootDomain)) {
    return buildDomainStatus(null, lockedSet.has(lookupKey) || lockedSet.has(rootDomain));
  }

  const rootCat = (idbRoot !== null && idbRoot > 0)
    ? idbRoot
    : ((bundledRoot !== null && bundledRoot > 0) ? bundledRoot : null);
  if (rootCat !== null) {
    return buildDomainStatus(rootCat, lockedSet.has(lookupKey) || (rootDomain ? lockedSet.has(rootDomain) : false));
  }

  return buildDomainStatus(null, lockedSet.has(lookupKey) || (rootDomain ? lockedSet.has(rootDomain) : false));
}

async function openSettingsTab() {
  const optUrl = chrome.runtime.getURL("options.html");
  try {
    const existing = await chrome.tabs.query({ url: optUrl });
    if (existing?.length > 0) {
      const targetTab = existing[0];
      await chrome.tabs.update(targetTab.id, { active: true });
      if (targetTab.windowId) {
        await chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => {});
      }
      return;
    }
    await chrome.tabs.create({ url: optUrl });
  } catch (_) {
    chrome.runtime.openOptionsPage();
  }
}

async function buildDerivedLinks(uuid) {
  const statsId = await generateDerivedId(uuid, "erstats");
  const registerId = await generateDerivedId(uuid, "erreg");
  return {
    statsId,
    statsUrl: `https://elon.report/stats/?id=${encodeURIComponent(statsId)}`,
    registerUrl: `https://elon.report/register/?ref=${encodeURIComponent(registerId)}`
  };
}

chrome.storage.local.get("latestVersion", (res) => {
  const isUpgrade = res?.latestVersion ? isMajorOrMinorUpgrade(res.latestVersion, ERE_VERSION) : false;
  chrome.storage.local.set({ isUpgradeAvailable: isUpgrade }).catch(() => {});
  updateExtensionBadge(isUpgrade);
});

if (chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((removedTabId) => {
    consumePillarReturnEntry(removedTabId).catch(() => {});
  });
}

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
        title: "Pause / Resume Community Tracking",
        contexts: ["action"]
      });
    });
  } catch (_) {}

  const data = await chrome.storage.local.get([
    "ere_uuid",
    "isPaused",
    "domainCount",
    "personalStats",
    "bitcointalkDarkTheme",
    "btcPriceDisplay",
    "showSnow",
    "showLights",
    "timezone",
    "bannerAutoHideDelay",
    "optionsSectionState"
  ]);

  const updates = {};
  if (!data.ere_uuid) updates.ere_uuid = generateUUID();
  if (data.isPaused === undefined) updates.isPaused = false;
  if (data.bitcointalkDarkTheme === undefined) updates.bitcointalkDarkTheme = false;
  if (data.btcPriceDisplay === undefined) updates.btcPriceDisplay = "off";
  if (data.showSnow === undefined) updates.showSnow = true;
  if (data.showLights === undefined) updates.showLights = true;
  if (data.timezone === undefined) updates.timezone = "auto";
  if (data.bannerAutoHideDelay === undefined) updates.bannerAutoHideDelay = -1;
  if (data.optionsSectionState === undefined) updates.optionsSectionState = { minimized: [], hidden: [] };
  if (!data.personalStats) {
    updates.personalStats = {
      totalPagesTracked: 0,
      meritPoints: 0,
      pillarCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 }
    };
  }

  if (!data.domainCount) {
    try {
      const metaRes = await fetch(chrome.runtime.getURL("data/meta.json"));
      if (metaRes.ok) {
        const meta = await metaRes.json();
        updates.domainCount = meta.count || DEFAULT_DOMAIN_COUNT;
        updates.lastSyncTime = meta.updated_at ? meta.updated_at * 1000 : Date.now();
        if (meta.level_thresholds) updates.levelThresholds = meta.level_thresholds;
      } else {
        updates.domainCount = DEFAULT_DOMAIN_COUNT;
        updates.lastSyncTime = Date.now();
      }
    } catch (_) {
      updates.domainCount = DEFAULT_DOMAIN_COUNT;
      updates.lastSyncTime = Date.now();
    }
  }

  if (Object.keys(updates).length > 0) {
    await chrome.storage.local.set(updates);
  }

  syncDomains(true).catch(() => {});
});

chrome.action.onClicked.addListener((tab) => {
  if (tab?.id) {
    chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_STRIP" }).catch(() => {});
  }
});

if (chrome.commands?.onCommand) {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== "toggle-ere-strip") return;
    try {
      const { stripToggleShortcut } = await chrome.storage.local.get("stripToggleShortcut");
      if ((stripToggleShortcut || "Alt+E").trim().toLowerCase() !== "alt+e") return;
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs?.[0]?.id) {
        chrome.tabs.sendMessage(tabs[0].id, { type: "TOGGLE_STRIP" }).catch(() => {});
      }
    } catch (_) {}
  });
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
  syncDomains(false).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg?.type) {
        case "GET_INITIAL_STATE": {
          const data = await chrome.storage.local.get([
            "ere_uuid",
            "ere_uuid_saved",
            "isPaused",
            "personalStats",
            "lastSyncTime",
            "domainCount",
            "levelThresholds",
            "recentRankings",
            "bitcointalkDarkTheme",
            "btcPriceDisplay",
            "showSnow",
            "showLights",
            "stripToggleShortcut",
            "latestVersion",
            "timezone",
            "bannerAutoHideDelay",
            "optionsSectionState",
            "isCommunityLinked"
          ]);

          if (!data.ere_uuid) {
            data.ere_uuid = generateUUID();
            await chrome.storage.local.set({ ere_uuid: data.ere_uuid });
          }

          if (!msg.skipSync) {
            syncDomains(false).catch(() => {});
          }

          const lookupKey = getBaseDomain(msg.hostname, msg.pathname);
          const domainInfo = await getDomainStatusAsync(msg.hostname, msg.pathname);
          const cachedRanking = (data.recentRankings || {})[lookupKey] || null;
          const links = await buildDerivedLinks(data.ere_uuid);

          sendResponse({
            uuid: data.ere_uuid,
            ...links,
            isUuidSaved: !!data.ere_uuid_saved,
            isPaused: !!data.isPaused,
            bitcointalkDarkTheme: !!data.bitcointalkDarkTheme,
            btcPriceDisplay: normalizeBtcPriceDisplay(data.btcPriceDisplay),
            showSnow: data.showSnow !== false,
            showLights: data.showLights !== false,
            stripToggleShortcut: data.stripToggleShortcut || "Alt+E",
            bannerAutoHideDelay: normalizeBannerDelay(data.bannerAutoHideDelay),
            optionsSectionState: normalizeSectionState(data.optionsSectionState),
            isCommunityLinked: !!data.isCommunityLinked,
            category: domainInfo.category,
            categoryId: domainInfo.categoryId,
            domainStatus: domainInfo.status,
            isPillarLocked: domainInfo.isPillarLocked,
            ranking: cachedRanking || {
              rank: 1,
              unique_visitors_24h: 1,
              total_category_domains_24h: 1
            },
            personalStats: data.personalStats,
            lastSyncTime: data.lastSyncTime || null,
            totalDomains: data.domainCount || DEFAULT_DOMAIN_COUNT,
            timezone: data.timezone || "auto",
            categories: CATEGORIES,
            levelThresholds: data.levelThresholds || DEFAULT_LEVEL_THRESHOLDS,
            isUpgradeAvailable: data.latestVersion ? isMajorOrMinorUpgrade(data.latestVersion, ERE_VERSION) : false,
            latestVersion: data.latestVersion || null,
            version: ERE_VERSION
          });
          break;
        }

        case "CONFIRM_UUID_SAVED": {
          await chrome.storage.local.set({ ere_uuid_saved: true });
          sendResponse({ ok: true, isUuidSaved: true });
          break;
        }

        case "RESTORE_UUID": {
          const newUuid = String(msg.uuid || "").trim();
          if (!newUuid.startsWith("ere_") || newUuid.length < 15) {
            sendResponse({ ok: false, error: "Invalid Private Backup Key" });
            break;
          }

          let stats = { totalPagesTracked: 0, meritPoints: 0, pillarCounts: {} };
          let bttDark = false;
          let btcDisplay = "off";
          let showSnow = true;
          let showLights = true;
          let restoredTz = "auto";
          let restoredBannerDelay = -1;
          let restoredShortcut = "Alt+E";
          let restoredSections = { minimized: [], hidden: [] };
          let restoredIsLinked = false;

          try {
            const res = await fetch(`${STATS_API_URL}?uuid=${encodeURIComponent(newUuid)}`, { cache: "no-store" });
            if (res.ok) {
              const remote = await res.json();
              if (remote && (remote.exists || remote.total_visits !== undefined)) {
                stats.totalPagesTracked = remote.total_visits || 0;
                stats.meritPoints = remote.merit_points || 0;
                stats.pillarCounts = remote.pillar_counts || {};
                const rs = remote.settings || {};
                if (rs.bitcointalkDarkTheme !== undefined) bttDark = !!rs.bitcointalkDarkTheme;
                if (rs.btcPriceDisplay !== undefined) btcDisplay = normalizeBtcPriceDisplay(rs.btcPriceDisplay);
                if (rs.showSnow !== undefined) showSnow = !!rs.showSnow;
                if (rs.showLights !== undefined) showLights = !!rs.showLights;
                if (typeof rs.timezone === "string" && rs.timezone.trim()) restoredTz = rs.timezone.trim();
                if (rs.bannerAutoHideDelay !== undefined) restoredBannerDelay = normalizeBannerDelay(rs.bannerAutoHideDelay);
                if (typeof rs.stripToggleShortcut === "string" && rs.stripToggleShortcut.trim()) {
                  restoredShortcut = rs.stripToggleShortcut.trim();
                }
                if (rs.optionsSectionState !== undefined) restoredSections = normalizeSectionState(rs.optionsSectionState);
                if (remote.is_linked !== undefined) restoredIsLinked = !!remote.is_linked;
              }
            }
          } catch (_) {}

          await chrome.storage.local.set({
            ere_uuid: newUuid,
            ere_uuid_saved: true,
            personalStats: stats,
            bitcointalkDarkTheme: bttDark,
            btcPriceDisplay: btcDisplay,
            showSnow,
            showLights,
            timezone: restoredTz,
            bannerAutoHideDelay: restoredBannerDelay,
            stripToggleShortcut: restoredShortcut,
            optionsSectionState: restoredSections,
            isCommunityLinked: restoredIsLinked
          });

          broadcastMessage({ type: "BTT_DARK_THEME_CHANGED", enabled: bttDark });
          broadcastMessage({ type: "BTC_PRICE_DISPLAY_CHANGED", mode: btcDisplay });
          broadcastMessage({ type: "SHOW_SNOW_CHANGED", enabled: showSnow });
          broadcastMessage({ type: "SHOW_LIGHTS_CHANGED", enabled: showLights });
          broadcastMessage({ type: "TIMEZONE_CHANGED", timezone: restoredTz });
          broadcastMessage({ type: "BANNER_AUTOHIDE_CHANGED", delay: restoredBannerDelay });
          broadcastMessage({ type: "SHORTCUT_CHANGED", shortcut: restoredShortcut });
          broadcastMessage({ type: "SECTION_STATE_CHANGED", sectionState: restoredSections });
          broadcastMessage({ type: "COMMUNITY_LINK_CHANGED", isCommunityLinked: restoredIsLinked });

          await syncSettingsToServer(newUuid, {
            bitcointalkDarkTheme: bttDark,
            btcPriceDisplay: btcDisplay,
            showSnow,
            showLights,
            timezone: restoredTz,
            bannerAutoHideDelay: restoredBannerDelay,
            stripToggleShortcut: restoredShortcut,
            optionsSectionState: restoredSections
          });

          const links = await buildDerivedLinks(newUuid);
          sendResponse({
            ok: true,
            uuid: newUuid,
            stats,
            bitcointalkDarkTheme: bttDark,
            btcPriceDisplay: btcDisplay,
            showSnow,
            showLights,
            timezone: restoredTz,
            bannerAutoHideDelay: restoredBannerDelay,
            stripToggleShortcut: restoredShortcut,
            optionsSectionState: restoredSections,
            isCommunityLinked: restoredIsLinked,
            ...links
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

        case "LOG_PAGE_TRACK": {
          const { isPaused, personalStats, ere_uuid, levelThresholds, recentRankings } = await chrome.storage.local.get([
            "isPaused",
            "personalStats",
            "ere_uuid",
            "levelThresholds",
            "recentRankings"
          ]);

          if (isPaused) {
            sendResponse({ tracked: false, reason: "paused" });
            break;
          }

          const catId = msg.categoryId;
          if (!catId) {
            sendResponse({ tracked: false, reason: "filtered" });
            break;
          }

          const stats = personalStats || { totalPagesTracked: 0, meritPoints: 0, pillarCounts: {}, visitedSites: {} };
          stats.visitedSites = stats.visitedSites || {};
          stats.pillarCounts = stats.pillarCounts || {};

          const cleanDomain = msg.domain || getBaseDomain(msg.hostname, msg.pathname);
          const now = Date.now();
          const lastVisitTime = stats.visitedSites[cleanDomain] || 0;
          const isWithin24h = (now - lastVisitTime) < (24 * 60 * 60 * 1000);

          const rankingsMap = recentRankings || {};
          let rankData = rankingsMap[cleanDomain] || {
            rank: 1,
            unique_visitors_24h: 1,
            total_category_domains_24h: 1
          };
          let thresholds = levelThresholds || DEFAULT_LEVEL_THRESHOLDS;

          if (volatilePrivacyLog.length > 0 && volatilePrivacyLog[0].domain === cleanDomain) {
            volatilePrivacyLog[0].time = now;
            volatilePrivacyLog[0].isTracked = true;
            volatilePrivacyLog[0].categoryId = catId;
          } else {
            volatilePrivacyLog.unshift({
              domain: cleanDomain,
              time: now,
              isTracked: true,
              categoryId: catId
            });
          }
          prunePrivacyLog(now);

          if (!isWithin24h) {
            stats.visitedSites[cleanDomain] = now;
            stats.pillarCounts[catId] = (stats.pillarCounts[catId] || 0) + 1;
            stats.meritPoints = (stats.meritPoints || 0) + 1;
            stats.totalPagesTracked = (stats.totalPagesTracked || 0) + 1;
          }

          let visitId = null;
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
              if (remote?.success) {
                visitId = remote.visit_id || null;
                stats.totalPagesTracked = remote.total_visits || stats.totalPagesTracked;
                if (remote.merit_points !== undefined) stats.meritPoints = remote.merit_points;
                if (remote.pillar_counts) stats.pillarCounts = remote.pillar_counts;
                if (remote.level_thresholds) thresholds = remote.level_thresholds;
                rankData = {
                  rank: remote.rank || 1,
                  total_pillar_domains: remote.total_pillar_domains || remote.total_category_domains_24h || 1,
                  unique_visitors_24h: remote.unique_visitors_24h || 1,
                  domain_total_visits: remote.domain_total_visits || 1,
                  domain_unique_visitors: remote.domain_unique_visitors || remote.unique_visitors_24h || 1,
                  total_category_domains_24h: remote.total_category_domains_24h || 1
                };
              }
            }
          } catch (_) {}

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
            levelThresholds: thresholds
          });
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

        case "GET_PRIVACY_LOG": {
          prunePrivacyLog();
          sendResponse({ history: volatilePrivacyLog });
          break;
        }

        case "SAVE_BTT_DARK_THEME": {
          const enabled = !!msg.enabled;
          await persistSetting("bitcointalkDarkTheme", enabled, { type: "BTT_DARK_THEME_CHANGED", enabled });
          sendResponse({ ok: true, enabled });
          break;
        }

        case "SAVE_BTC_PRICE_DISPLAY": {
          const mode = normalizeBtcPriceDisplay(msg.mode);
          await persistSetting("btcPriceDisplay", mode, { type: "BTC_PRICE_DISPLAY_CHANGED", mode });
          sendResponse({ ok: true, mode });
          break;
        }

        case "SAVE_SHOW_SNOW": {
          const enabled = !!msg.enabled;
          await persistSetting("showSnow", enabled, { type: "SHOW_SNOW_CHANGED", enabled });
          sendResponse({ ok: true, enabled });
          break;
        }

        case "SAVE_SHOW_LIGHTS": {
          const enabled = !!msg.enabled;
          await persistSetting("showLights", enabled, { type: "SHOW_LIGHTS_CHANGED", enabled });
          sendResponse({ ok: true, enabled });
          break;
        }

        case "GET_BTC_PRICE": {
          const data = await fetchBtcPriceCached();
          sendResponse(data || { ok: false });
          break;
        }

        case "SAVE_SHORTCUT": {
          const shortcut = (msg.shortcut || "Alt+E").trim() || "Alt+E";
          await persistSetting("stripToggleShortcut", shortcut, { type: "SHORTCUT_CHANGED", shortcut });
          sendResponse({ ok: true, shortcut });
          break;
        }

        case "SAVE_TIMEZONE": {
          const timezone = (msg.timezone || "auto").trim() || "auto";
          await persistSetting("timezone", timezone, { type: "TIMEZONE_CHANGED", timezone });
          sendResponse({ ok: true, timezone });
          break;
        }

        case "SAVE_BANNER_AUTOHIDE": {
          const delay = normalizeBannerDelay(msg.delay);
          await persistSetting("bannerAutoHideDelay", delay, { type: "BANNER_AUTOHIDE_CHANGED", delay });
          sendResponse({ ok: true, delay });
          break;
        }

        case "SAVE_SECTION_STATE": {
          const sectionState = normalizeSectionState(msg.sectionState);
          await persistSetting("optionsSectionState", sectionState, { type: "SECTION_STATE_CHANGED", sectionState });
          sendResponse({ ok: true, sectionState });
          break;
        }

        case "RESET_ERE": {
          const defaultSections = { minimized: [], hidden: [] };
          const defaults = {
            bitcointalkDarkTheme: false,
            btcPriceDisplay: "off",
            showSnow: true,
            showLights: true,
            stripToggleShortcut: "Alt+E",
            bannerAutoHideDelay: -1,
            timezone: "auto",
            optionsSectionState: defaultSections
          };
          await chrome.storage.local.set(defaults);
          broadcastMessage({ type: "BTT_DARK_THEME_CHANGED", enabled: false });
          broadcastMessage({ type: "BTC_PRICE_DISPLAY_CHANGED", mode: "off" });
          broadcastMessage({ type: "SHOW_SNOW_CHANGED", enabled: true });
          broadcastMessage({ type: "SHOW_LIGHTS_CHANGED", enabled: true });
          broadcastMessage({ type: "SHORTCUT_CHANGED", shortcut: "Alt+E" });
          broadcastMessage({ type: "BANNER_AUTOHIDE_CHANGED", delay: -1 });
          broadcastMessage({ type: "TIMEZONE_CHANGED", timezone: "auto" });
          broadcastMessage({ type: "SECTION_STATE_CHANGED", sectionState: defaultSections });
          const { ere_uuid } = await chrome.storage.local.get("ere_uuid");
          await syncSettingsToServer(ere_uuid, defaults);
          sendResponse({ ok: true, ...defaults });
          break;
        }

        case "GET_STATS_LIVE": {
          const { ere_uuid, personalStats, isCommunityLinked } = await chrome.storage.local.get([
            "ere_uuid",
            "personalStats",
            "isCommunityLinked"
          ]);
          try {
            const res = await fetch(`${STATS_API_URL}?uuid=${encodeURIComponent(ere_uuid)}`, { cache: "no-store" });
            if (res.ok) {
              const data = await res.json();
              if (data?.exists) {
                const updated = {
                  totalPagesTracked: data.total_visits,
                  meritPoints: data.merit_points,
                  pillarCounts: data.pillar_counts || {},
                  visitedSites: personalStats?.visitedSites || {}
                };
                const nextLinked = data.is_linked !== undefined ? !!data.is_linked : !!isCommunityLinked;
                await chrome.storage.local.set({
                  personalStats: updated,
                  isCommunityLinked: nextLinked
                });
                if (nextLinked !== !!isCommunityLinked) {
                  broadcastMessage({ type: "COMMUNITY_LINK_CHANGED", isCommunityLinked: nextLinked });
                }
                sendResponse({ ok: true, stats: updated, isCommunityLinked: nextLinked });
                break;
              }
            }
          } catch (_) {}
          sendResponse({ ok: true, stats: personalStats, isCommunityLinked: !!isCommunityLinked });
          break;
        }

        case "OPEN_PILLAR_MODAL": {
          const targetUrl = String(msg.url || "").trim();
          let parsed;
          try {
            parsed = new URL(targetUrl);
          } catch (_) {
            sendResponse({ ok: false, error: "Invalid modal URL" });
            break;
          }
          if (parsed.origin !== "https://elon.report" || parsed.pathname !== "/extension") {
            sendResponse({ ok: false, error: "Invalid modal URL" });
            break;
          }
          const sourceTabId = sender?.tab?.id;
          const sourceWindowId = sender?.tab?.windowId;
          try {
            const newTab = await chrome.tabs.create({ url: parsed.toString(), active: true });
            if (newTab?.id && sourceTabId) {
              await setPillarReturnEntry(newTab.id, {
                sourceTabId,
                sourceWindowId: sourceWindowId || null,
                openedAt: Date.now()
              });
            }
            sendResponse({ ok: true, modalTabId: newTab?.id || null });
          } catch (e) {
            sendResponse({ ok: false, error: e.message });
          }
          break;
        }

        case "RETURN_TO_SOURCE_TAB": {
          const modalTabId = sender?.tab?.id;
          if (!modalTabId) {
            sendResponse({ ok: false });
            break;
          }
          const entry = await consumePillarReturnEntry(modalTabId);
          syncDomains(false).catch(() => {});
          if (entry?.sourceTabId) {
            try {
              if (entry.sourceWindowId) {
                await chrome.windows.update(entry.sourceWindowId, { focused: true }).catch(() => {});
              }
              await chrome.tabs.update(entry.sourceTabId, { active: true });
              await chrome.tabs.remove(modalTabId).catch(() => {});
              sendResponse({ ok: true, returnedTo: entry.sourceTabId });
              break;
            } catch (_) {}
          }
          sendResponse({ ok: false, reason: "no_source_tab" });
          break;
        }

        case "FORCE_SYNC": {
          const result = await syncDomains(true);
          sendResponse({ ok: result?.status !== "failed", ...(result || { status: "complete" }) });
          break;
        }

        default:
          sendResponse({ error: "Unknown message type" });
      }
    } catch (_) {
      sendResponse({ ok: false, error: "Internal error" });
    }
  })();
  return true;
});
