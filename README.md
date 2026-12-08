<div align="center">

<img src="build/icon.svg" alt="AI Environment Manager logo" width="88" height="88" />

# AI Environment Manager

**One local-first control plane for Google Antigravity and Gemini environments — skills, instructions, MCP servers, verifiable token audits, and atomic rollback.**

[![CI](https://github.com/sleeping3119/antigravity-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/sleeping3119/antigravity-manager/actions/workflows/ci.yml)
[![Release](https://github.com/sleeping3119/antigravity-manager/actions/workflows/release.yml/badge.svg)](https://github.com/sleeping3119/antigravity-manager/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Platforms: Windows | macOS | Linux](https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux-0b57d0)

</div>

---

## Why It Exists

Using **Google Antigravity** (App, IDE, CLI) alongside **Gemini CLI / Code Assist** means juggling `~/.agents/skills/`, `~/.gemini/config/`, `~/.gemini/skills/`, `~/.gemini/antigravity-cli/`, and `~/.gemini/settings.json`—and the directory names lie:

- **Shared-looking folders aren't shared:** `~/.gemini/config/` lives inside `~/.gemini/`, yet Gemini CLI never reads it. `~/.gemini/AGENTS.md` loads in Antigravity automatically, while Gemini CLI ignores it unless explicitly enabled in `settings.json`.
- **MCP schemas don't match:** Antigravity reads `mcp_config.json` (`serverUrl`, no SSE, `"disabled": true`); Gemini CLI reads `settings.json` (`httpUrl`/`url`, `mcp.excluded`/`allowed`).
- **Precedence breaks silently:** One shadowed `SKILL.md`, a legacy `~/.gemini/antigravity-ide/` folder ignored by IDE `v2.9.0+`, or an interactive-only CLI skill missed under `agy remote-control serve` leaves you debugging invisible behavior.
- **Every instruction carries a token tax:** Global markdown, `always_on` rules, skill catalog lines, extension contexts, and cached MCP tool schemas quietly eat context on every turn with no unified receipt.
- **Hand-editing configs is unforgiving:** One bad JSON edit or unguarded write to an NTFS junction/symlink can break tools or lose secrets.

**AI Environment Manager** replaces that guesswork with one visual, deterministic workspace—showing exactly which tool loads what, how many tokens it injects, and backing every edit with pre-write snapshots and one-click rollback.

---

## Screenshots

| Overview (Dark Theme) | Token Audit (Light Theme) |
| :---: | :---: |
| ![Overview view in dark mode](docs/assets/overview-dark.png) | ![Token Audit view in light mode](docs/assets/token-audit-light.png) |

---

## Features

- **Cross-Tool Discovery & Pitfall Alerts** — Detects **Google Antigravity**, **Antigravity IDE (`v2.9.0+`)**, **Antigravity CLI (`agy`)**, and **Gemini CLI / Code Assist** across Windows, macOS, and Linux, surfacing stale legacy paths, symlinks/junctions, and daemon caveats immediately.
- **Scope-Aware Skills Control** — Tracks skill precedence and name shadowing across global, shared, plugin, extension, CLI-only, and built-in scopes. Move skills safely between scopes, validate `SKILL.md` frontmatter, toggle Gemini's native `skills.disabled`, or quarantine skills globally in a reversible vault.
- **Instructions & Rules Studio** — Edit `~/.gemini/GEMINI.md`, `AGENTS.md`, `config/{AGENTS,GEMINI}.md`, and Antigravity `rules/*.md` (`always_on`, `model_decision`, `glob`, `manual`) with 24 KB / 20k-token budget warnings and a one-click toggle for Gemini CLI `AGENTS.md` loading.
- **Unified MCP, Plugin & Extension Manager** — Manage Antigravity and Gemini MCP servers without mixing schemas, copy servers across ecosystems (with automatic SSE safety guards), inspect cached tool schemas, toggle plugins/extensions, and keep `env`/`headers` secrets redacted in UI snapshots.
- **Exact `o200k_base` Token Receipts** — Deterministically measures **Always-Injected** vs. **On-Demand** payloads via `gpt-tokenizer` across Global, Shared, App-Specific, and Legacy scopes—inspect any item's exact text and SHA-256 digest in one click.
- **Fearless Edits with Atomic Rollback** — Every mutation checks symlinks/NTFS junctions with `fs.lstat()`, snapshots targets to `~/.ai-env-manager/backups/`, writes atomically via `fs.sync()` + `fs.rename()`, and supports reversible one-click rollback. Runs 100% locally with zero telemetry.

---

## Supported Tools & Config Scope Matrix

| Surface | App Data Dir | Skills Precedence (High -> Low) | MCP Config & Disable Mechanism | Instructions & Rules |
| :--- | :--- | :--- | :--- | :--- |
| **Google Antigravity (App / Hub)** | `~/.gemini/antigravity` | `~/.gemini/config/skills` -> plugins -> `~/.agents/skills` -> built-in | `~/.gemini/config/mcp_config.json` (`"disabled": true` or legacy `disabledMcpServers`) | `GEMINI.md`, `AGENTS.md`, `config/{AGENTS,GEMINI}.md`, `config/rules/*.md` |
| **Antigravity IDE (`v2.9.0+`)** | `~/.gemini/antigravity` *(via `agy --hub`)* | Same as App + legacy `~/.gemini/antigravity/skills` | Same as App *(ignores legacy `antigravity-ide/mcp_config.json`)* | Same as App |
| **Antigravity CLI (`agy`)** | `~/.gemini/antigravity-cli` | `~/.gemini/antigravity-cli/skills` *(TUI only)* -> `~/.gemini/skills` -> `~/.gemini/config/skills` -> plugins -> `~/.agents/skills` -> built-in | Same as App | Same as App |
| **Gemini (`gemini` CLI / Code Assist)** | `~/.gemini` | `~/.agents/skills` -> `~/.gemini/skills` -> extensions -> built-in | `~/.gemini/settings.json` (`mcpServers`, `mcp.excluded`, `mcp.allowed`) & extensions | `~/.gemini/GEMINI.md` *(plus `AGENTS.md` if `context.fileName` configured)*, extensions, `GEMINI_SYSTEM_MD` |

For the complete, empirically verified path, precedence, and pitfall reference, see [info.md](info.md).

---

## Architecture Overview

```mermaid
flowchart LR
  Renderer["React 19 Renderer<br/>src/renderer/"] -->|window.envManager| Preload["Sandboxed Preload<br/>src/electron/preload.ts"]
  Preload -->|IPC invoke| Main["Electron Main<br/>src/electron/main.ts"]
  Main --> Core["Pure Node/TS Core<br/>src/core/"]
  Core --> Adapters["ToolAdapter Registry<br/>App · IDE · CLI · Gemini"]
  Core --> Discovery["Discovery &amp; Token Audit<br/>o200k_base · SHA-256"]
  Core --> Transactions["TransactionManager<br/>Snapshots · Atomic Writes · Rollback"]
```

`src/core/` has **zero Electron dependencies** and runs identically in desktop, Node scripts, and tests. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full details and how to implement a new `ToolAdapter`.

---

## Download & Install

### Option 1: Standalone Desktop Releases (Recommended)

Pre-built standalone binaries for **Windows**, **macOS**, and **Linux** are published on [GitHub Releases](https://github.com/sleeping3119/antigravity-manager/releases) via [`.github/workflows/release.yml`](.github/workflows/release.yml), bundled with Electron and zero external Node.js requirement:

| OS | Artifacts | Architectures |
| :--- | :--- | :--- |
| **Windows** | `*-win-x64-setup.exe`, `*-win-arm64-setup.exe`, `*-win-x64-portable.exe` | `x64`, `arm64` |
| **macOS** | `*-mac-arm64.dmg`, `*-mac-arm64.zip`, `*-mac-x64.dmg`, `*-mac-x64.zip` | Apple Silicon (`arm64`), Intel (`x64`) |
| **Linux** | `*-linux-x64.AppImage`, `*-linux-arm64.AppImage`, `*-linux-x64.deb`, `*-linux-x64.tar.gz` | `x64`, `arm64` |

Every release includes `SHA256SUMS.txt` for integrity verification.

> **First-launch note:** Community release binaries are currently unsigned. On Windows SmartScreen, click **More info -> Run anyway**; on macOS Gatekeeper, right-click the app and choose **Open** (or remove the quarantine attribute with `xattr -cr "/Applications/AI Environment Manager.app"`).

### Option 2: Run or Package from Source

**Requirements:** Node.js `>= 22.0.0` and `npm`. Optional `agy` (`v1.5.25+`) and `gemini` (`v0.47.0+`) CLIs are probed when installed on `PATH`, though not required.

```bash
git clone https://github.com/sleeping3119/antigravity-manager.git
cd antigravity-manager
npm install
npm start
```

Available scripts:

```bash
npm run typecheck      # Strict TypeScript check across core, Electron, renderer, and tests
npm test               # Run all Vitest suites (unit, integration, and optional CLI compat)
npm run build          # Build dist-electron/ (esbuild) and dist-renderer/ (Vite)
npm run icons:generate # Regenerate build/icon.{png,ico,icns} from build/icon.svg
npm run dist:win       # Package standalone Windows installers & portable exe into release/
npm run dist:mac       # Package standalone macOS .dmg and .zip into release/ (on macOS)
npm run dist:linux     # Package standalone Linux AppImage, .deb, and .tar.gz into release/ (on Linux)
npm run dev:renderer   # Start Vite dev server on http://localhost:5173
```

### Publishing a Tagged Release (Maintainers)

Tagging `vX.Y.Z` matching `version` in [package.json](package.json) automatically runs tests, builds and smoke-tests standalone installers on Windows, macOS, and Linux, generates `SHA256SUMS.txt`, and publishes the GitHub Release:

```bash
git tag v1.0.0
git push origin v1.0.0
```

### Environment Variables

- `AI_ENV_MANAGER_DATA_DIR` — Override where transaction backups (`backups/`) and the disabled-skills quarantine vault (`disabled/skills/`) are stored (defaults to `~/.ai-env-manager`).
- `GEMINI_CLI_SYSTEM_SETTINGS_PATH` / `GEMINI_CLI_SYSTEM_DEFAULTS_PATH` — Honored when discovering machine-wide Gemini CLI system settings.
- `GEMINI_SYSTEM_MD` — Detected and surfaced when pointing to a custom global Gemini CLI system prompt file.
- `AI_ENV_SMOKE_TEST=1` — Runs the built-in non-mutating UI smoke test (`src/electron/main.ts`) and exits with a JSON status summary.

### Programmatic Core Usage

```ts
import { createEnvironmentContext, EnvironmentManager } from './src/core';

const ctx = createEnvironmentContext({
  homeDir: '/path/to/home',
  skipBinaryProbe: true,
});
const manager = new EnvironmentManager({ ctx });

const snapshot = await manager.scan();
for (const app of snapshot.tokenSummaryByApp) {
  console.log(`${app.appName}: ${app.alwaysInjectedTokens} always, ${app.onDemandTokens} on-demand`);
}
```

---

## Limitations & Roadmap

### Current Limitations

- **User-global scope focus:** Manages user-level `~/.gemini/` and `~/.agents/` configurations; project-local `.agents/` or `.gemini/` workspace overrides are not yet managed in the UI.
- **Unsigned community installers:** Standalone releases are built and smoke-tested cleanly in CI, without paid Apple Developer / Windows Authenticode signing certificates yet.
- **Local disk configs only:** Cloud-only Antigravity Remote Agents (`antigravity.google.com`) and programmatic Antigravity Python SDK (`LocalAgentConfig`) configurations do not reside in standard user config directories and are outside local discovery.
- **Gemini CLI MCP schemas:** Gemini CLI discovers MCP tool schemas at runtime without a persistent disk cache directory, so on-demand cached MCP schema counts apply to Antigravity surfaces only.

### Roadmap

- [x] Packaged standalone cross-platform installers via `electron-builder` and tag-triggered GitHub Releases
- [ ] Optional project-workspace scanner for `<repo>/.agents/` and `<repo>/.gemini/`
- [ ] Additional `ToolAdapter` implementations for other Agent Skills / MCP tools
- [ ] Exportable JSON/Markdown token audit reports
- [ ] Code signing and notarization for Windows and macOS releases

---

## Documentation & Governance

- [info.md](info.md) — Verified configuration paths, precedence rules, disable mechanisms, and pitfalls
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Layered architecture, packaging layout, and adapter guide
- [AGENTS.md](AGENTS.md) — Engineering and verification guidelines for contributors and coding agents
- [CONTRIBUTING.md](CONTRIBUTING.md) — Development setup, adapter guide, and PR checklist
- [SECURITY.md](SECURITY.md) — Private vulnerability reporting and local-first security design
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — Contributor Covenant v2.1

## License

Licensed under the [MIT License](LICENSE). Copyright (c) 2026 Abdullah (sleeping3119).
