# Privacy Policy & Data Architecture — The Elon Report Extension (ERE)

**Last Updated:** December 23, 2026  
**Version:** 1.5.0  
**Applies to:** The Elon Report Extension (ERE) for Chromium / Chrome

---

## 1. Core Philosophy: Recognized-Domains-Only, Zero Surveillance

Most browser extensions that observe web activity operate as surveillance tools—logging full URLs, collecting browsing histories, recording IP addresses, and monetizing behavioral profiles. **ERE is engineered with the exact opposite philosophy: a strict local-first allowlist where unrecognized websites are completely invisible to our servers.**

---

## 2. Local-First Allowlist Evaluation

When you browse the web with ERE installed, **your browsing history is NOT sent to our servers.**

1. **Offline Curated Registry**: ERE ships with a curated local allowlist (`data/recognized_domains.json`) matching the 9 Elon Report Pillars and verifies its server timestamp on page refresh over HTTPS with HTTP `304 Not Modified` caching.
2. **Local Evaluation**: Every domain is checked **entirely on your local machine** inside the extension's sandboxed service worker.
3. **Unrecognized Domains**:
   - If a website is **not** in the recognized allowlist (e.g., banking, email, private dashboards, search engines, messaging, personal work), **NO domain name or URL is sent to our servers** and the site is **not recorded** locally or remotely.
   - ERE only sends a lightweight allowlist timestamp check (`GET /api/ere/domains?since=<timestamp>`) on page refresh (returning `HTTP 304 Not Modified` when unchanged), which includes no site hostname or URL.
   - The top banner remains hidden and transparent unless you explicitly press your toggle shortcut (default `Alt+E`) to suggest the site for review.

---

## 3. What ERE Transmits (Recognized Pillar Domains Only)

If and **only if** you visit a recognized Pillar domain (e.g., `tesla.com`, `spacex.com`, `bitcointalk.org`, `x.com`), ERE sends a minimal payload stripped down to the root domain:

> 🔒 **WE DO NOT TRANSMIT PAGE URLS.**  
> Addresses are stripped to the clean root domain client-side before any network request is created. Page paths, thread titles, post IDs, search queries, and URL parameters are **NEVER transmitted, received, or stored.**

| Data Point | What Is Sent | Purpose |
| :--- | :--- | :--- |
| **Private Backup Key / UUID** | Pseudonymous random token (`ere_...`) | Credits Pillar Points to your installation |
| **Root Domain** | Clean host only (e.g., `spacex.com`, or `reddit.com/r/spacex` for recognized subreddits) | Calculates aggregate Pillar rankings & visitor counts |
| **Pillar ID** | Integer (`1` to `9`) | Assigns visit to its Strategic Pillar |
| **Foreground Dwell Seconds** | Integer seconds active on a recognized tab (sent on tab hide/leave) | Computes aggregate average dwell time & bounce rate on domain stats pages |

### Pillar Points Gating
Pillar Points scoring is strictly capped at **1 point per recognized domain per 24-hour period**. Repeated visits update aggregate domain statistics but cannot artificially inflate personal Pillar Points.

---

## 4. What ERE NEVER Collects or Stores

- **NO Page Paths, Thread Titles, or Query Strings**: Only root hostnames (or top-level recognized subreddit names) leave your device.
- **NO IP Address Logging**: Telemetry tables (`er_ere_visits`, `er_ere_clients`) contain no IP address column.
- **NO Personal Identifiable Information (PII)**: No names, emails, phone numbers, locations, or hardware IDs are collected by the extension.
- **NO Cookies or Credentials**: ERE never reads, captures, or transmits cookies, auth tokens, passwords, form inputs, or autofill data.
- **NO Browser Fingerprinting**: Zero canvas, audio, WebGL, or hardware fingerprinting.
- **NO Third-Party Trackers**: Zero third-party analytics SDKs, ad networks, or external beacons.
- **Bitcointalk Dark Theme Exception**: When enabled in Settings, ERE injects local dark-mode CSS exclusively on `bitcointalk.org`. Nothing from the page is read or transmitted.

---

## 5. Private Backup Key & One-Way Public Aliases

- **Client-Generated**: On install, ERE creates a cryptographically random Version-4 UUID (`ere_...`) using `crypto.randomUUID()` stored locally in `chrome.storage.local`.
- **One-Way Derived Aliases (SHA-256)**: Your Private Backup Key never appears in public URLs. Shareable stats links (`/stats/?id=erstats_...`) and community-linking URLs (`/register/?ref=erreg_...`) use deterministic one-way SHA-256 derived aliases.
- **Optional Community Linking**: ERE works with zero account required. Optionally clicking **Link With Community** in Settings binds your extension Pillar Points to your `elon.report` / `forum.elon.report` account.

---

## 6. Local Storage (`chrome.storage.local` & IndexedDB)

All preferences stay on your local device:
- `ere_uuid` & `ere_uuid_saved`: Your local Private Backup Key and backup confirmation flag.
- `isPaused`: Instant telemetry pause switch.
- `stripToggleShortcut`: Custom keyboard shortcut to slide the top strip open/closed (default `Alt+E`).
- `bannerAutoHideDelay`: Auto-hide delay for the top strip (`0`, `1`–`30` seconds, or `-1` for Never).
- `showSnow` & `showLights`: Optional visual toggles for snowfall (in dark mode) and holiday lights on the top strip.
- `timezone`: Display timezone preference for Settings timestamps.
- `optionsSectionState`: Minimized/hidden section layout for the Settings page.
- `bitcointalkDarkTheme`: Dark theme preference for `bitcointalk.org`.
- `btcPriceDisplay` & `btcPriceData`: Optional BTC ticker display mode and last cached price snapshot.
- `isCommunityLinked`: Whether this installation is linked to an `elon.report` account.
- `personalStats`, `recentRankings`, `domainCount`, `domainUpdatedAt`, `lastSyncTime`, `levelThresholds`: Local caches for zero-lag display.
- `latestVersion`, `isUpgradeAvailable`, `lastVersionCheckTime`: Local cache for major/minor update alerts.
- `ere_domain_db` (IndexedDB): Local cached copy of the curated recognized-domain allowlist.

---

## 7. Network Communications

ERE communicates exclusively with `https://elon.report` over HTTPS (plus optional version check fallback to GitHub Releases):

1. `POST https://elon.report/api/ere/track` — Records a recognized-domain visit (root domain + UUID + Pillar ID).
2. `POST https://elon.report/api/ere/dwell` — Records active foreground dwell seconds for a recognized-domain visit.
3. `GET https://elon.report/api/ere/domains` — Timestamp-gated sync of the curated recognized-domain allowlist and locked-pillar list (`HTTP 304` when unchanged).
4. `GET https://elon.report/api/ere/stats` — Syncs your personal Pillar Points & Pillar totals for Settings.
5. `GET https://elon.report/api/ere/version` — Checks whether a major/minor extension update is available.
6. `POST https://elon.report/api/ere/settings` — Optional settings backup for restoring your Private Backup Key on a new browser.
7. `GET https://elon.report/api/ere/btc-price` — Optional server-cached live Bitcoin price ticker (only called when enabled in Settings; zero third-party requests from your browser).

---

## 8. User Controls & Open-Source Verifiability

- **Pause Switch**: Toggle **Tracking Active / Tracking Paused** anytime in Settings or via the toolbar right-click menu.
- **60-Minute Telemetry Log**: View every recognized site reported in the past hour directly in Settings (held strictly in volatile memory).
- **Complete Removal**: Uninstalling ERE from Chrome immediately removes all local extension storage.
- **Unminified Open Source**: Every line of `background.js`, `content.js`, `theme_boot.js`, and `options.js` is readable and auditable directly in Chrome or on GitHub.

---

## 9. Links

- **Official Website**: [https://elon.report](https://elon.report)
- **Community Forum**: [https://forum.elon.report](https://forum.elon.report)
- **Web Privacy Policy**: [https://elon.report/extension-privacy](https://elon.report/extension-privacy)
