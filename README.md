# AI Environment Manager

**Cross-platform desktop manager for Google Antigravity (App, IDE, CLI) and Gemini (CLI & Code Assist) configurations — skills, instructions, MCP servers, verifiable token audits, and atomic rollback.**

[![CI](https://github.com/sleeping3119/antigravity-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/sleeping3119/antigravity-manager/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Node >=22](https://img.shields.io/badge/Node-%3E%3D22-339933)
![Electron 36](https://img.shields.io/badge/Electron-36-47848F)

---

## Why This Exists

Developers using both **Google Antigravity** (`agy`, Antigravity IDE, Antigravity App) and **Gemini CLI / Code Assist** (`gemini`) quickly run into subtle configuration drift and hidden prompt bloat:

- **Directory names are misleading:** `~/.gemini/config/` lives inside `~/.gemini/`, yet Gemini CLI never reads `~/.gemini/config/skills/`, `rules/`, `plugins/`, or `mcp_config.json`. Conversely, `~/.gemini/AGENTS.md` is loaded by Antigravity automatically while Gemini CLI ignores it unless `context.fileName` is overridden in `settings.json`.
- **Incompatible MCP schemas:** Antigravity expects standalone `mcp_config.json` (`serverUrl`/`url` for Streamable HTTP, no legacy SSE, `"disabled": true` per entry), whereas Gemini CLI embeds `mcpServers` inside `settings.json` (`httpUrl` vs `url`, `mcp.excluded` / `mcp.allowed`).
- **Silent shadowing and legacy traps:** On Antigravity IDE `v2.9.0+`, the IDE spawns `agy --hub --app_data_dir=antigravity` and ignores stale `~/.gemini/antigravity-ide/` configs. Meanwhile, `~/.gemini/antigravity-cli/skills/` loads in the interactive CLI TUI but **not** under `agy remote-control serve`.
- **Opaque token overhead:** Skills, global `GEMINI.md` / `AGENTS.md`, `always_on` rules, extension contexts, and cached MCP tool schemas add up across tools with no unified way to audit what is injected every turn vs. loaded on demand.
- **Fragile manual edits:** Hand-editing JSON/YAML configs risks corrupting files, accidentally exposing env/header secrets, or mutating symlinked/NTFS-junctioned directories without backups.

**AI Environment Manager** models these verified runtime rules explicitly, surfaces conflicts before they surprise you, audits exact BPE token counts down to the SHA-256 digest of every payload, and backs every mutation with pre-write snapshots and reversible rollback.

---

## Screenshots

| Overview (Dark Theme) | Token Audit (Light Theme) |
| :---: | :---: |
| ![Overview view in dark mode](docs/assets/overview-dark.png) | ![Token Audit view in light mode](docs/assets/token-audit-light.png) |

---

## Key Features & Differentiators

- **4 Built-in Tool Adapters (`src/core/adapters/`):** Models **Google Antigravity** (`antigravity-app`), **Antigravity IDE** (`antigravity-ide`), **Antigravity CLI** (`antigravity-cli`), and **Gemini CLI & Code Assist** (`gemini`) with cross-platform path discovery (`win32`, `darwin`, `linux`) and binary/version probing.
- **Scope-Aware Agent Skills Manager:**
  - Discovers skills across global (`~/.agents/skills`), Antigravity shared (`~/.gemini/config/skills`), Gemini/CLI TUI shared (`~/.gemini/skills`), CLI-only (`~/.gemini/antigravity-cli/skills`), plugins, extensions, legacy directories, and built-in skills.
  - Resolves per-application precedence and highlights shadowed skills with the exact winning path.
  - Safely moves skills between writable scopes, creates/edits `SKILL.md` with YAML frontmatter validation, toggles native Gemini `skills.disabled`, and quarantines globally disabled skills in a reversible vault (`~/.ai-env-manager/disabled/skills/`).
- **Instructions & Rules Workspace:**
  - Manages `~/.gemini/GEMINI.md`, `~/.gemini/AGENTS.md`, `~/.gemini/config/{AGENTS,GEMINI}.md`, Antigravity `~/.gemini/config/rules/*.md` (`always_on`, `model_decision`, `glob`, `manual`), and Gemini extension context files.
  - Enforces Antigravity's 24 KB per-file warning and tracks the 20,000-token rules budget.
  - Provides a one-click toggle for Gemini's `settings.json` `context.fileName` to opt in/out of loading `~/.gemini/AGENTS.md`.
- **MCP Servers, Plugins & Extensions:**
  - Manages Antigravity `mcp_config.json` and Gemini `settings.json` (`mcpServers`, `mcp.excluded`, `mcp.allowed`) natively without conflating schemas.
  - Supports cross-ecosystem copying (automatically blocking unsupported SSE servers from being copied into Antigravity).
  - Redacts `env` and `headers` values (`••••••••`) in snapshots while preserving existing on-disk secrets during edits.
  - Inspects cached lazy-loaded MCP tool schemas (`~/.gemini/antigravity/mcp/` and `~/.gemini/antigravity-cli/mcp/`) and toggles Antigravity plugins (`config.json`) and Gemini extensions (`extension-enablement.json`).
- **Verifiable BPE Token Audit (`o200k_base`):**
  - Uses `gpt-tokenizer` (`o200k_base`) on exact payload strings to separate **Always-Injected** tokens (instructions, `always_on` rules, skill catalog metadata lines, extension contexts) from **On-Demand / Lazy** tokens (full `SKILL.md` bodies, conditional rules, cached MCP schemas).
  - Separates **Global**, **Shared**, **App-Specific**, and **Legacy** scopes, with an interactive payload inspector displaying exact text, byte/char/line counts, and full SHA-256 digests.
- **Transactional Mutations & Atomic Rollback:**
  - Every write flows through `TransactionManager` (`src/core/transactions.ts`): `fs.lstat()` symlink/NTFS-junction protection, pre-write snapshots under `~/.ai-env-manager/backups/`, `fs.sync()` + atomic `fs.rename()`, automatic rollback on error, and one-click reversible rollback in the UI.
- **Local-First Desktop UI:**
  - Electron + React 19 Material You interface with `Auto` / `Light` / `Dark` (`light-dark()`) themes, responsive layout down to 640px, sandboxed preload bridge (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`), and zero telemetry or outbound network requests.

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

`src/core/` has **zero Electron dependencies** and can be embedded directly in CLI scripts, automated tests, or custom tooling. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for module details and how to add a new `ToolAdapter`.

---

## Requirements & Compatibility

- **Operating Systems:** Windows, macOS, and Linux
- **Node.js:** `>= 22.0.0` (bundled `npm`)
- **Desktop Runtime:** Electron `36` (installed via `npm install`)
- **Optional AI CLIs:**
  - `agy` (Antigravity CLI `v1.5.25+` / Antigravity IDE `v2.9.0+`)
  - `gemini` (Gemini CLI `v0.47.0+`)
  - Neither CLI is required to launch the app or manage config files on disk, though live compatibility tests validate against them when present on `PATH`.

---

## Installation & Running

Clone the repository, install dependencies, and start the desktop app:

```bash
git clone https://github.com/sleeping3119/antigravity-manager.git
cd antigravity-manager
npm install
npm start
```

### Development & Verification Scripts

```bash
npm run typecheck      # Strict TypeScript check across core, Electron, renderer, and tests
npm test               # Run all Vitest suites (unit, integration, and optional CLI compat)
npm run build          # Build dist-electron/ (esbuild) and dist-renderer/ (Vite)
npm run dev:renderer   # Start Vite dev server on http://localhost:5173
```

### Environment Variables

- `AI_ENV_MANAGER_DATA_DIR` — Override where transaction backups (`backups/`) and the disabled-skills quarantine vault (`disabled/skills/`) are stored (defaults to `~/.ai-env-manager`).
- `GEMINI_CLI_SYSTEM_SETTINGS_PATH` / `GEMINI_CLI_SYSTEM_DEFAULTS_PATH` — Honored when discovering machine-wide Gemini CLI system settings.
- `GEMINI_SYSTEM_MD` — Detected and surfaced when pointing to a custom global Gemini CLI system prompt file.
- `AI_ENV_SMOKE_TEST=1` — Runs the built-in non-mutating Electron UI smoke test (`src/electron/main.ts`) and exits with a JSON summary.

### Programmatic Core Usage

Because `src/core/` is decoupled from Electron, you can inspect or audit any home directory directly from TypeScript/Node:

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
- **Run from source:** Pre-built OS installers (`.exe`, `.dmg`, `.AppImage`) are not yet packaged in GitHub Releases; launch from source with `npm start`.
- **Local disk configs only:** Cloud-only Antigravity Remote Agents (`antigravity.google.com`) and programmatic Antigravity Python SDK (`LocalAgentConfig`) configurations do not reside in standard user config directories and are outside local discovery.
- **Gemini CLI MCP schemas:** Gemini CLI discovers MCP tool schemas at runtime without a persistent disk cache directory, so on-demand cached MCP schema counts apply to Antigravity surfaces only.

### Roadmap

- [ ] Packaged cross-platform installers via Electron Forge / `electron-builder`
- [ ] Optional project-workspace scanner for `<repo>/.agents/` and `<repo>/.gemini/`
- [ ] Additional `ToolAdapter` implementations for other Agent Skills / MCP tools
- [ ] Exportable JSON/Markdown token audit reports

---

## Documentation & Governance

- [info.md](info.md) — Verified configuration paths, precedence rules, disable mechanisms, and pitfalls
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Layered architecture, backup/vault layout, and adapter guide
- [AGENTS.md](AGENTS.md) — Engineering and verification guidelines for contributors and coding agents
- [CONTRIBUTING.md](CONTRIBUTING.md) — Development setup, adapter guide, and PR checklist
- [SECURITY.md](SECURITY.md) — Private vulnerability reporting and local-first security design
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — Contributor Covenant v2.1

## Contributing & Support

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and use the structured forms in [.github/ISSUE_TEMPLATE/](.github/ISSUE_TEMPLATE/) when reporting bugs or requesting features/adapters.

## License

Licensed under the [MIT License](LICENSE). Copyright (c) 2026 Abdullah (sleeping3119).
