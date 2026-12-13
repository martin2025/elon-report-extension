# The Elon Report Extension (ERE)

> **Recognized-domains-only context tracking, real-time website popularity rankings, and verified human merit across the 9 Elon Report Pillars.**

The official Chrome Extension (Manifest V3) for [The Elon Report](https://elon.report). ERE evaluates curated domains locally in your browser, stays completely transparent on unrecognized sites, and connects verified reading merit with [forum.elon.report](https://forum.elon.report) and **SOL 42**.

---

## Key Capabilities

### 1. Recognized-Domains-Only Architecture (Zero Surveillance)
ERE ships with a curated, daily-synced allowlist (`data/recognized_domains.json`) covering the 9 Pillars:
- **100% Transparent Elsewhere**: On unrecognized websites (banking, email, private tools, search queries, personal browsing), the banner remains hidden and **zero network requests** are ever made.
- **Root Domain Only**: Only clean root domains (or subreddit names like `reddit.com/r/spacex`) are reported on recognized sites—never page paths, article titles, or query strings.
- **Customizable Keyboard Shortcut**: Press **`Alt+E`** (customizable in Settings) to smoothly slide the thin top banner open or closed on any tab, including suggesting a new site for tracking.

### 2. Thin Full-Width Top Banner & Domain Analytics
- Displays your current recognized domain, Pillar badge, live **Pillar rank**, total & unique visitor counts, and a direct **Full statistics** link to `https://elon.report/domain/<host>` (hourly traffic, active dwell time, and bounce rate).
- **Merit Gating**: Earn 1 merit point per recognized domain per 24 hours across Levels 1–4.

### 3. The 9 Strategic Knowledge Pillars
1. **P1: AV / Transport** — Autonomous Vehicles, Tesla FSD, Cybercab, The Boring Company, and EV transit.
2. **P2: Neuro / Robotics** — Neuralink BCIs, Tesla Optimus humanoid robotics, and automation.
3. **P3: AI / Compute** — xAI, Grok frontier models, Colossus superclusters, and frontier AI research.
4. **P4: Space / Orbital** — SpaceX Starship, Falcon 9 cadence, Starlink, and Mars colonization.
5. **P5: Politics** — Policy, regulation, and public discourse (optional).
6. **P6: Energy / Grid** — Tesla Megapack, solar, batteries, and grid-scale storage.
7. **P7: Investments / TSLA** — Equities, SEC filings, and financial markets.
8. **P8: Crypto / Mining** — Bitcoin, Proof-of-Work energy dynamics, and digital assets.
9. **P9: Media / X** — X.com, Community Notes, open discourse, and tech journalism.

### 4. Dedicated Settings Page & Community Linking
- Click **Settings** on the top strip (or right-click the extension icon → **Open ERE Settings**) to configure your banner shortcut, pause tracking, view your **Private Backup Key / UUID**, copy your shareable **Public Stats ID**, inspect the rolling 60-minute telemetry log, or click **Link With Community** to sync merit with [elon.report](https://elon.report) and [forum.elon.report](https://forum.elon.report).
- **Bitcointalk Dark Theme**: Optional FOUC-free dark styling exclusively on `bitcointalk.org`.

### 5. SOL 42 Integration (Coming Soon)
- ERE merit and community participation will connect directly with **SOL 42**—a 42-Sol persistent Mars MORTS strategy game on [elon.report/mars](https://elon.report/mars), including live tactical attack alerts.

---

## Installation (Developer Mode)

1. Download the latest release zip from [Releases](https://github.com/mlawrence06-lab/elon-report-extension/releases/latest) (or clone this repo):
   ```bash
   git clone https://github.com/mlawrence06-lab/elon-report-extension.git
   ```
2. Open Chrome and navigate to `chrome://extensions/`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the folder containing `manifest.json`.
5. ERE starts immediately—visit any recognized site (e.g., `elon.report`, `spacex.com`, `tesla.com`) or press **`Alt+E`** to slide open the top strip.

---

## Architecture & File Structure

```
├── manifest.json                # Manifest V3 configuration, permissions, commands & options_ui
├── background.js                # Service worker (ES module) — registry sync, merit, dwell & alarms
├── content.js                   # Shadow DOM top strip HUD, shortcut handler & dwell tracking
├── theme_boot.js                # Fast-boot dark theme injector for bitcointalk.org (document_start)
├── styles.css                   # Isolated Shadow DOM styling for the top banner
├── options.html / .css / .js    # Dedicated full-page ERE Settings, identity & telemetry log
├── icons/                       # Extension icons (16, 32, 48, 128, 512 px)
├── data/
│   ├── meta.json                # Bundled registry metadata, count, and level thresholds
│   └── recognized_domains.json  # Curated recognized-domain allowlist (synced daily)
├── PRIVACY.md                   # Zero-surveillance privacy policy & network specification
└── README.md                    # Documentation
```

---

## Links

- **Website**: [https://elon.report](https://elon.report)
- **Community Forum**: [https://forum.elon.report](https://forum.elon.report)
- **SOL 42 Mars Game**: [https://elon.report/mars](https://elon.report/mars)
- **Privacy Architecture**: [https://elon.report/extension-privacy](https://elon.report/extension-privacy) | [PRIVACY.md](./PRIVACY.md)
