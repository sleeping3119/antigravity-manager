# Architecture Overview

**AI Environment Manager** (`antigravity-manager`) is structured into three decoupled layers so that discovery, precedence resolution, BPE token accounting, and transactional file mutations work identically from Node/TypeScript scripts, Vitest suites, and the Electron desktop UI.

```mermaid
flowchart LR
  UI["React 19 Renderer (src/renderer/)<br/>6 Views · Material You M3 · &lt;dialog&gt;"] -->|window.envManager| Preload["Preload Bridge (src/electron/preload.ts)<br/>contextIsolation · sandbox"]
  Preload -->|ipcMain.handle| Main["Electron Main (src/electron/main.ts)<br/>EnvironmentManager instance"]
  Main --> Core["Decoupled Core (src/core/)<br/>Zero Electron imports"]
  Core --> Registry["AdapterRegistry + ToolAdapters<br/>App · IDE · CLI · Gemini"]
  Core --> Discovery["discoverEnvironment()<br/>Precedence · Shadowing · Diagnostics"]
  Core --> Ops["EnvironmentOperations<br/>Skills · Rules · MCP · Extensions"]
  Ops --> Tx["TransactionManager<br/>lstat guards · Atomic writes · Rollback"]
  Core --> Tok["tokenizer.ts<br/>gpt-tokenizer (o200k_base) · SHA-256"]
  Tx --> Disk["Local Configs &amp; ~/.ai-env-manager/<br/>backups/ · disabled/skills/"]
```

---

## 1. Decoupled Core (`src/core/`)

All business logic lives in pure TypeScript/Node with **zero imports from `electron`**:

- **[src/core/index.ts](../src/core/index.ts)** — Exports `EnvironmentManager`, the unified programmatic facade over scanning, mutations, transaction listing, and rollback.
- **[src/core/env.ts](../src/core/env.ts)** — Resolves cross-platform home, config, and OS system paths (`win32`, `darwin`, `linux`) via `createEnvironmentContext()` and `buildEnvironmentPaths()`. Supports injectable `homeDir`, `platform`, `env`, `managerDataDir`, `runCommand`, and `skipBinaryProbe` overrides for deterministic testing. Also provides `inspectPathLink()` (`fs.lstat` + Windows reparse-point comparison) to detect symlinks and NTFS junctions safely.
- **[src/core/adapters/base.ts](../src/core/adapters/base.ts)** & **[src/core/adapters/registry.ts](../src/core/adapters/registry.ts)** — Defines `ToolAdapter` and `AdapterRegistry`. Built-in adapters:
  - `AntigravityAppAdapter` (`src/core/adapters/antigravity-app.ts`)
  - `AntigravityIdeAdapter` (`src/core/adapters/antigravity-ide.ts`)
  - `AntigravityCliAdapter` (`src/core/adapters/antigravity-cli.ts`)
  - `GeminiAdapter` (`src/core/adapters/gemini.ts`)
- **[src/core/discovery.ts](../src/core/discovery.ts)** — Scans global, shared, app-specific, plugin/extension, legacy, built-in, and disabled-vault scopes; resolves per-app skill precedence and shadowing; redacts MCP `env` and `headers` secrets; computes deduplicated per-app and per-scope token summaries; and emits actionable `EnvironmentDiagnostic` findings.
- **[src/core/tokenizer.ts](../src/core/tokenizer.ts)** — Deterministic BPE token measurement using `gpt-tokenizer` (`o200k_base`). Separates `always-injected` payloads from `on-demand` and `cached-schema` payloads, storing `tokens`, `bytes`, `chars`, `lines`, `sha256`, `payloadPreview`, `exactPayload`, and `sourcePaths`.
- **[src/core/frontmatter.ts](../src/core/frontmatter.ts)** — Parses and serializes YAML frontmatter via `yaml`, validates `SKILL.md` fields, and classifies Antigravity rule triggers (`always_on`, `model_decision`, `glob`, `manual`, `unknown`).
- **[src/core/gemini-enablement.ts](../src/core/gemini-enablement.ts)** — Implements Gemini CLI's `~/.gemini/extensions/extension-enablement.json` glob override matching and mutation logic (`evaluateGeminiExtensionEnabled` and `computeUpdatedExtensionOverrides`).
- **[src/core/operations.ts](../src/core/operations.ts)** — Executes validated mutations for skills, instruction files, Antigravity rules, Gemini `context.fileName`, MCP servers (including cross-ecosystem copy and redacted-secret preservation), and plugin/extension toggles.
- **[src/core/transactions.ts](../src/core/transactions.ts)** & **[src/core/vault.ts](../src/core/vault.ts)** — Implements `TransactionManager` and the disabled-skills quarantine vault.

---

## 2. Transaction & Backup Storage Layout

Every write operation passes through `TransactionManager.run()` (`src/core/transactions.ts`):

1. **Pre-mutation validation & symlink guard:** Each target is checked with `fs.lstat()`; symbolic links and Windows NTFS junctions are refused before touching disk.
2. **Snapshot capture:** Existing target files/directories are copied into `~/.ai-env-manager/backups/<txId>/snapshots/` (or `$AI_ENV_MANAGER_DATA_DIR/backups/<txId>/snapshots/`) with SHA-256 pre-hashes.
3. **Atomic writes:** Files are written to a hidden temporary sibling file, flushed with `handle.sync()`, and moved into place via `fs.rename()`. Cross-device directory moves fall back cleanly to recursive copy + cleanup (`moveDirectorySafe`).
4. **Automatic recovery on error:** If the mutation throws, pre-write snapshots are restored automatically and the failed transaction folder is cleaned up.
5. **Reversible rollback:** Successful transactions write a `manifest.json` record (`id`, `timestamp`, `operation`, `description`, `entries`). Calling `rollbackTransaction(txId)` wraps the restoration itself in a new `rollback` transaction so even a rollback can be undone.

Disabled global skills are quarantined in `~/.ai-env-manager/disabled/skills/<vaultId>/` with per-skill `<vaultId>.meta.json` sidecar files (`src/core/vault.ts`), avoiding shared-manifest conflicts during out-of-order restores while remaining backward-compatible with legacy `vault-manifest.json`.

---

## 3. Electron Shell & React Renderer

- **Main process ([src/electron/main.ts](../src/electron/main.ts)):** Instantiates a single `EnvironmentManager`, registers `ipcMain.handle` channels returning `{ ok: true, data } | { ok: false, error }`, loads the window icon from `build/icon.png`, and opens a `BrowserWindow` with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. Includes an opt-in automated `AI_ENV_SMOKE_TEST=1` runner that exercises all 6 tabs, theme switching, modal validation, scope filter chips, and responsive 640px layout.
- **Preload bridge ([src/electron/preload.ts](../src/electron/preload.ts)):** Exposes the typed `EnvManagerBridge` onto `window.envManager`.
- **Renderer ([src/renderer/](../src/renderer/)):** Built with React 19 and Vite using a Material You-inspired CSS token system (`src/renderer/styles/tokens.css`, `src/renderer/styles/app.css`), inline SVG branding (`src/renderer/components/AppLogo.tsx`), `light-dark()` color schemes (`Auto` / `Light` / `Dark`), native `<dialog>` modals, and 6 dedicated views:
  - `OverviewView` — Global/shared/app-specific token summaries, per-app status cards, and environment diagnostics
  - `SkillsView` — Precedence/shadowing status, scope moves, global vault disable/restore, Gemini per-app disable, and `SKILL.md` editor
  - `InstructionsView` — `GEMINI.md`, `AGENTS.md`, Antigravity `rules/*.md` creation/editing, 24 KB / 20k-token budget warnings, and Gemini `AGENTS.md` toggle
  - `McpView` — Separate Antigravity (`mcp_config.json`) and Gemini (`settings.json`) MCP management, cross-ecosystem copy, cached tool schema inspection, and plugin/extension toggles
  - `TokensView` — Per-app comparison, scope filtering, and exact payload + SHA-256 inspection via `TokenPayloadDialog`
  - `BackupsView` — Transaction history and one-click rollback

---

## 4. Branding, Standalone Packaging & Releases

- **Icons (`build/` & `public/icon.svg`):** Canonical vector artwork lives at [build/icon.svg](../build/icon.svg) (mirrored to `public/icon.svg` for HTML favicon). [scripts/generate-icons.mjs](../scripts/generate-icons.mjs) rasterizes `build/icon.png` (`1024x1024`), multi-size `build/icon.ico`, and macOS `build/icon.icns` via Electron Chromium.
- **Standalone Packaging (`electron-builder.yml`):** Packages `dist-electron/` (where `esbuild` bundles all JS dependencies except `electron` and Node built-ins), `dist-renderer/`, and `build/icon.png` inside `app.asar` (`!node_modules/**/*`) for Windows (portable `zip` x64/arm64 — no installer), macOS (ad-hoc signed `dmg` + `zip` arm64/x64), and Linux (`AppImage` x64/arm64, `deb` x64, `tar.gz` x64 with `desktopName` + `syncDesktopName: true`).
- **Automated Releases ([.github/workflows/release.yml](../.github/workflows/release.yml)):** Triggered by `v*.*.*` git tags (or manual `workflow_dispatch`), verifies version parity against `package.json`, builds and smoke-tests the actual extracted/packaged archives on `windows-latest`, `macos-latest`, and `ubuntu-latest` (including `codesign --verify` and DMG mount check on macOS, plus `tar.gz`, `AppImage`, and `.deb` checks on Linux), generates `SHA256SUMS.txt`, and creates the GitHub Release.

---

## 5. Extending with a New `ToolAdapter`

Implement `ToolAdapter` (`src/core/adapters/base.ts`):

```ts
import type { EnvironmentContext, SkillScopeId, ToolAdapter, ToolStatus } from '../index';

export class CustomToolAdapter implements ToolAdapter {
  readonly id = 'custom-tool';
  readonly name = 'Custom AI Tool';
  readonly shortName = 'Custom Tool';
  readonly vendor = 'Example';

  getSkillScopePrecedence(): SkillScopeId[] {
    return ['global-agents', 'builtin'];
  }

  supportsMcpEcosystem(ecosystem: 'antigravity' | 'gemini' | 'legacy-antigravity-ide'): boolean {
    return false;
  }

  getMcpCacheDir(_ctx: EnvironmentContext): string | undefined {
    return undefined;
  }

  getBuiltinSkillsDir(_ctx: EnvironmentContext): string | undefined {
    return undefined;
  }

  async detectStatus(ctx: EnvironmentContext): Promise<ToolStatus> {
    return {
      id: this.id,
      name: this.name,
      shortName: this.shortName,
      vendor: this.vendor,
      installed: false,
      appDataDir: ctx.homeDir,
      appDataDirExists: true,
      notes: [],
      capabilities: {
        skills: true,
        nativeSkillDisable: false,
        mcp: false,
        mcpSchemaCache: false,
        instructions: true,
        rules: false,
        pluginsOrExtensions: false,
      },
    };
  }
}
```

Then register it in `createDefaultRegistry()` inside `src/core/adapters/registry.ts` and document the verified paths and behavior in [info.md](../info.md).
