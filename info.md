Below is a verified technical reference combining official documentation ([Antigravity Docs](https://antigravity.google/llms.txt), [Gemini CLI Docs](https://github.com/google-gemini/gemini-cli/tree/main/docs), and Gemini Code Assist docs) with direct runtime inspection (running processes, bundled CLI/IDE code, filesystem links/junctions, and CLI outputs).

---

### Tool & Surface Overview (Verified Runtime vs. Documented)

| Surface / Tool | Verification Basis | Runtime & Path Behavior |
| :--- | :--- | :--- |
| **Antigravity CLI (`agy`)** | **Verified at runtime** (`v1.5.25+`) | Runs with `app_data_dir` at `~/.gemini/antigravity-cli`. Supports `agy mcp {add,remove,list,enable,disable}` and `agy plugin {list --json,enable,disable,install,uninstall,import,validate}`. |
| **Antigravity IDE (Standalone)** | **Verified at runtime** (`v2.9.0+`) | Bundled `google-antigravity` extension (`v1.13.0+`) spawns `agy --hub --app_data_dir=antigravity` (not `antigravity-ide`), sharing `~/.gemini/config/` and caching MCP schemas under `~/.gemini/antigravity/mcp/`. |
| **Antigravity GUI Chat — Web Remote Control** | **Verified at runtime** | Drives a local `agy remote-control serve` daemon. Has no separate local config of its own; inherits the connected local daemon's configuration. |
| **Antigravity GUI Chat — Native Antigravity App (Antigravity 2.0)** | **Documented** | Uses `~/.gemini/antigravity/` alongside shared `~/.gemini/config/`. |
| **Antigravity GUI Chat — Remote Agents (Cloud Web)** | **Documented (Cloud-only)** | Runs via `antigravity.google.com` or `agy --remote-agent` in an isolated Google cloud container; does **not** read local workstation folders. |
| **Gemini CLI (`gemini`)** | **Verified at runtime** (`v0.47.0+`) | Runtime paths verified directly in the `@google/gemini-cli` bundle and via `gemini skills`, `gemini mcp`, and `gemini extensions` CLI commands. |
| **Gemini Code Assist (IDE Extension)** | **Documented** | Documented Agent Mode shares Gemini CLI's `~/.gemini/` layout. (Consumer Gemini web chat at `gemini.google.com` reads no local files.) |
| **Other Documented Integrations** | **Documented** | **IDE Extensions** (VS Code, Cursor, Visual Studio 2026, Eclipse 2026-06+ via `agy --hub`), **ACP Editors** (JetBrains 2026.2.1+, Android Studio, Zed 0.140+, Xcode 27 beta 6+ via `agy acp`), and **Antigravity Python SDK** (`google-antigravity`). |

---

## 1. Skills

### Global (available across all compatible local tools)

| Exact Path | Tools That Load It | Loading Scope & Precedence |
| :--- | :--- | :--- |
| `~/.agents/skills/<name>/SKILL.md` | **Gemini CLI**, **Gemini Code Assist (Agent Mode)**, **Antigravity CLI** (`v1.5.16+`), **Antigravity App**, **Antigravity IDE** (`v2.9.0+` via `agy --hub`), **Antigravity IDE Extensions & ACP**, plus other [Agent Skills](https://agentskills.io) standard tools. | User-global across all projects. On name collision: in **Antigravity**, `~/.gemini/*` wins over `~/.agents/skills/`; in **Gemini CLI**, `~/.agents/skills/` wins over `~/.gemini/skills/` (verified in bundle logic). |

> **Excluded from Global:** Antigravity Remote Agents (cloud-isolated) and Antigravity Python SDK (only loads paths explicitly passed to `skills_paths`).
> *(Project-level note: `<repo>/.agents/skills/` is also shared across Antigravity and Gemini CLI, whereas `<repo>/.gemini/skills/` is Gemini CLI-only.)*

### Shared (used by multiple specific tools, NOT all)

| Exact Path | Tools That Load It | Tools That Do NOT Load It | Loading Scope |
| :--- | :--- | :--- | :--- |
| `~/.gemini/config/skills/<name>/SKILL.md` | **All local Antigravity surfaces:** CLI, App, IDE, Web Remote Control, IDE Extensions (VS Code, Cursor, VS, Eclipse), and ACP (`agy acp` in JetBrains, Zed, Xcode, Android Studio). | **Gemini CLI**, Gemini Code Assist, Antigravity Remote Agents, Antigravity SDK. | User-global across all workspaces (one-level scan). |
| `~/.gemini/config/plugins/<plugin>/skills/<name>/SKILL.md` | Same local Antigravity family as above (when the plugin is enabled in `~/.gemini/config/config.json`). | **Gemini CLI**, Gemini Code Assist, Remote Agents, SDK. | User-global while parent plugin is enabled. |
| `~/.gemini/config/skills.json` & `~/.gemini/config/plugins.json` | Same local Antigravity family (JSON discovery manifests pointing to external folders). | **Gemini CLI**, Gemini Code Assist. | User-global manifest extending standard discovery. |
| `~/.gemini/skills/<name>/SKILL.md` | **Gemini CLI** (verified via `Storage.getUserSkillsDir()`), **Gemini Code Assist (Agent Mode)**, and **Antigravity CLI interactive TUI** (labeled *Shared* in `/skills`). | **Antigravity App**, **Antigravity IDE** (`--hub`), and **Web Remote Control** (`agy remote-control serve`). | User-global. In Antigravity CLI TUI, overrides `~/.gemini/config/skills/` and cannot be hidden by manifest `exclude`. |
| `~/.gemini/antigravity/skills/<name>/SKILL.md` *(often a symlink or NTFS junction to `~/.gemini/antigravity-ide/skills`)* | Documented as legacy fallback for **Antigravity IDE** (and historically Antigravity 1.0/App). | **Antigravity CLI**, **Web Remote Control (`remote-control serve`)**, **Gemini CLI**. | Legacy user-global fallback. |

### App-Specific (used by a single tool)

| Exact Path | Tool | Loading Scope |
| :--- | :--- | :--- |
| `~/.gemini/antigravity-cli/skills/<name>/SKILL.md` | **Antigravity CLI interactive TUI (`cli/backend`) ONLY.** Explicitly documented as not read by Antigravity App. | User-global for CLI TUI (overrides `~/.gemini/config/skills/`). **Verified caveat:** when `agy` runs as `remote-control serve`, it does **not** load skills from this folder. |
| `~/.gemini/antigravity-ide/plugins/<plugin>/skills/` | **Legacy standalone Antigravity IDE (pre-migration) ONLY.** | Stale pre-migration IDE plugin directory. Ignored by `agy` (`agy plugin list --json` does not include it). |
| `~/.gemini/extensions/<ext>/skills/<name>/SKILL.md` | **Gemini CLI ONLY.** (Antigravity does not live-load `~/.gemini/extensions/`; requires one-time `agy plugin import gemini`.) | User-global while extension is enabled. |
| **Built-in skill directories** (per binary/app data dir):<br>• `~/.gemini/antigravity-cli/builtin/skills`<br>• `~/.gemini/antigravity/builtin/skills`<br>• `~/.gemini/antigravity-ide/builtin/skills` (legacy)<br>• `<gemini-cli-package>/bundle/builtin` | Each mounted strictly by its own application binary (`agy` CLI vs. `agy --hub` App/IDE vs. legacy IDE vs. `gemini`). | Built-in / lowest precedence (mounted by name, not traversed as user discovery). |
| Cloud uploaded personal skills (**Customizations > Skills**) | **Antigravity Remote Agents (Cloud/Web) ONLY.** | Account-level across cloud sessions (never synced to local disk). |
| `LocalAgentConfig(skills_paths=[...])` / `inline_skills=[...]` | **Antigravity Python SDK ONLY.** | Programmatic per-agent config (no automatic disk discovery). |

---

## 2. MCP Servers

### Global (across all compatible tools)

- **None.** There is **no** MCP configuration file shared between the Antigravity suite and Gemini CLI / Gemini Code Assist.
  - The schemas are incompatible: Antigravity uses standalone `mcp_config.json` with `serverUrl`/`url` for Streamable HTTP only (legacy SSE unsupported); Gemini CLI embeds `mcpServers` inside `settings.json` with `httpUrl` for Streamable HTTP and `url` for SSE.
  - Verified via CLI: `agy mcp list` reads `~/.gemini/config/mcp_config.json` (ignoring Gemini extensions/settings), while `gemini mcp list` reads `~/.gemini/settings.json` and `~/.gemini/extensions/*/gemini-extension.json` (ignoring Antigravity's `mcp_config.json`).

### Shared (used by multiple specific tools, NOT all)

| Exact Path | Tools That Load It | Tools That Do NOT Load It | Loading Scope |
| :--- | :--- | :--- | :--- |
| `~/.gemini/config/mcp_config.json` | **All local Antigravity surfaces:** CLI (`agy`), App, IDE `v2.9.0+` (`--hub`), Web Remote Control, IDE Extensions (VS Code, Cursor, VS, Eclipse), and ACP (`agy acp`). | **Gemini CLI**, Gemini Code Assist, Antigravity Remote Agents, Antigravity SDK. | User-global across all workspaces (merged with workspace `<workspace>/.agents/mcp_config.json`). |
| `~/.gemini/config/plugins/<plugin>/mcp_config.json` (or `mcp.json` for Agent Plugins spec) | Same local Antigravity family (while plugin is enabled). | **Gemini CLI**, Gemini Code Assist, SDK. | User-global while parent plugin is enabled; tools namespaced `<plugin>_<server>`. |
| `~/.gemini/settings.json` (`mcpServers` & `mcp` keys) | **Gemini CLI** and **Gemini Code Assist (Agent Mode)**. | **All Antigravity tools** (Antigravity does not read `mcpServers` from `~/.gemini/settings.json`). | User-global (merged with project `.gemini/settings.json` and system settings). |
| `~/.gemini/antigravity/mcp_oauth_tokens.json` | Documented OAuth token store for local **Antigravity App, CLI, and IDE**. | **Gemini CLI** (uses `~/.gemini/mcp-oauth-tokens.json` with hyphens). | User-global OAuth credential cache for remote MCP servers. |

### App-Specific (single tool, legacy artifact, or per-surface runtime cache)

| Exact Path | Tool | Role & Scope |
| :--- | :--- | :--- |
| `~/.gemini/extensions/<ext>/gemini-extension.json` (`mcpServers`) | **Gemini CLI ONLY.** | Extension-bundled MCP servers; loaded globally while extension is enabled. Ignored by Antigravity unless imported via `agy plugin import gemini`. |
| Windows: `%ProgramData%/gemini-cli/{settings.json,system-defaults.json}`<br>macOS: `/Library/Application Support/GeminiCli/{settings.json,system-defaults.json}`<br>Linux: `/etc/gemini-cli/{settings.json,system-defaults.json}`<br>*(env overrides: `GEMINI_CLI_SYSTEM_SETTINGS_PATH` / `GEMINI_CLI_SYSTEM_DEFAULTS_PATH`)* | **Gemini CLI ONLY.** | Machine-wide admin defaults (lowest precedence) and mandatory overrides (highest precedence) for `mcpServers` and `mcp.allowed`/`excluded`. Verified in Gemini CLI `0.47.0` bundle. |
| `~/.gemini/mcp-oauth-tokens.json` | **Gemini CLI ONLY.** | OAuth token store (verified via `Storage.getMcpOAuthTokensPath()`). |
| `~/.gemini/antigravity-ide/mcp_config.json` & `mcp_oauth_tokens.json` | **Legacy standalone Antigravity IDE (pre-migration) ONLY.** | Stale pre-migration config. **Verified NOT used** by Antigravity IDE `v2.9.0+`. |
| **Per-surface lazy-loaded MCP schema caches** *(generated caches, NOT config files)*:<br>• `~/.gemini/antigravity-cli/mcp` (`agy` CLI / Remote Control)<br>• `~/.gemini/antigravity/mcp` (Antigravity App & IDE `v2.9.0+` `--hub`)<br>• `~/.gemini/antigravity-ide/mcp` (legacy IDE cache) | Each written and read by its respective `<app_data_dir>` runtime. | Disk cache of `<server>/<tool>.json` schemas for lazy MCP tool invocation. |
| Cloud Marketplace MCP plugins | **Antigravity Remote Agents (Cloud/Web) ONLY.** | Cloud-managed OAuth/keyless/API-key MCP plugins; local `mcp_config.json` is not carried over. |
| `LocalAgentConfig(mcp_servers=[...])` | **Antigravity Python SDK ONLY.** | Programmatic `McpStdioServer` / `McpStreamableHttpServer` only; never reads `mcp_config.json`. |
| Native VS Code user `mcp.json` (`%APPDATA%/Code/User/mcp.json`, `~/Library/Application Support/Code/User/mcp.json`, `~/.config/Code/User/mcp.json`) | **VS Code (native) ONLY.** | Unrelated to Antigravity or Gemini CLI; noted to avoid confusion. |

---

## 3. Tool-Level Instructions *(Project-level files excluded)*

### Global (automatically loaded across all compatible local tools)

| Exact Path | Tools That Load It | Loading Scope & Behavior |
| :--- | :--- | :--- |
| `~/.gemini/GEMINI.md` | **Antigravity CLI**, **Antigravity IDE**, **Antigravity App**, **Web Remote Control**, **Antigravity IDE Extensions & ACP**, **Gemini CLI** (verified via `getGlobalMemoryPaths()`), and **Gemini Code Assist (Agent Mode)**. | Automatically loaded on every session regardless of project. In Antigravity: `always_on` (no frontmatter), 24 KB per-file cap, 20k-token aggregate rules budget. In Gemini CLI: top layer of hierarchical memory. |

> **Excluded from Global:** Antigravity Remote Agents (reads its own separate cloud `~/.gemini/GEMINI.md`) and Antigravity Python SDK (programmatic `system_instructions` only).

### Shared (automatically loaded by multiple specific tools, NOT all)

| Exact Path | Tools That Load It | Tools That Do NOT Load It | Loading Scope & Behavior |
| :--- | :--- | :--- | :--- |
| `~/.gemini/AGENTS.md` | **All local Antigravity surfaces:** CLI, App, IDE, Web Remote Control, IDE Extensions, ACP. | **Gemini CLI (by default)** — verified in bundle that `DEFAULT_CONTEXT_FILENAME` is `"GEMINI.md"` only. Gemini CLI loads `~/.gemini/AGENTS.md` only if `"context": { "fileName": ["AGENTS.md", "GEMINI.md"] }` is set in `~/.gemini/settings.json`. | Automatically loaded (`always_on`, no frontmatter) across all projects. |
| `~/.gemini/config/AGENTS.md` & `~/.gemini/config/GEMINI.md` | **Antigravity App**, **Antigravity CLI**, and **IDE `v2.9.0+` / IDE Extensions / ACP** (all using the shared `agy` customization engine). | **Gemini CLI**, Gemini Code Assist. | Automatically loaded (`always_on`, no frontmatter) across all projects. |
| `~/.gemini/config/rules/*.md` (+ optional `~/.gemini/config/rules.json`) | **All local Antigravity surfaces:** App, CLI, IDE, Web Remote Control, IDE Extensions, ACP. | **Gemini CLI**, Gemini Code Assist. | Flat one-level scan; YAML frontmatter required. `trigger: always_on` injects full text every turn; `trigger: model_decision` injects description every turn; `glob` activates by file pattern; `manual` requires `@`-mention (App/IDE only). |
| `~/.gemini/config/plugins/<plugin>/rules/*.md` (e.g., `rules/AGENTS.md`) | **All local Antigravity surfaces** while the plugin is enabled. | **Gemini CLI**, Gemini Code Assist. | Same trigger rules as `~/.gemini/config/rules/` (`AGENTS.md`/`GEMINI.md` always active). |

### App-Specific (automatically loaded by only one tool)

| Exact Path / Mechanism | Tool | Loading Scope & Behavior |
| :--- | :--- | :--- |
| `~/.gemini/extensions/<ext>/<contextFileName>` | **Gemini CLI ONLY.** | Declared via `contextFileName` in `gemini-extension.json` (defaults to `GEMINI.md`). Loaded globally on every Gemini CLI session while the extension is enabled. Ignored by Antigravity unless imported. |
| `GEMINI_SYSTEM_MD=<global-file-path>` (env var) | **Gemini CLI ONLY.** | Completely replaces Gemini CLI's built-in system prompt across all sessions when pointed at a global file (e.g., `~/my-system.md`). *(Setting `=1` loads project-level `.gemini/system.md`, excluded here.)* |
| Remote cloud `~/.gemini/AGENTS.md` & `~/.gemini/GEMINI.md` | **Antigravity Remote Agents (Cloud/Web) ONLY.** | Persisted in the remote cloud environment and auto-loaded into every remote conversation; separate from local `~/.gemini/`. |
| `LocalAgentConfig(system_instructions=...)` / `CustomSystemInstructions` | **Antigravity Python SDK ONLY.** | Programmatic instructions only; does not auto-read `GEMINI.md` or `AGENTS.md` from disk. |

---

### Key "Do Not Assume From Directory Names" Pitfalls

1. **`~/.gemini/config/` is NOT shared with Gemini CLI:** Despite living inside `~/.gemini/`, Gemini CLI (`v0.47.0`) never reads `~/.gemini/config/skills/`, `plugins/`, `rules/`, or `mcp_config.json` (verified in bundle code and via live CLI commands). It is an **Antigravity-only shared directory**.
2. **`~/.gemini/extensions/` and `~/.gemini/settings.json` are NOT live-shared with Antigravity:** Antigravity never loads Gemini CLI extensions or `settings.json` `mcpServers` directly — it requires explicit one-time migration (`agy plugin import gemini`).
3. **`~/.gemini/antigravity-ide/` is largely stale on Antigravity IDE `v2.9.0+`:** Live process inspection showed `Antigravity IDE` (`v2.9.0`) spawns `agy --hub --app_data_dir=antigravity`, reading `~/.gemini/config/mcp_config.json` and caching to `~/.gemini/antigravity/mcp/` — **ignoring** `~/.gemini/antigravity-ide/mcp_config.json` and `antigravity-ide/plugins/`. Meanwhile, `~/.gemini/antigravity/skills` may be a symlink or NTFS junction pointing into `antigravity-ide/skills`, which is not loaded by `agy` CLI or Gemini CLI.
4. **`~/.gemini/antigravity-cli/skills/` and `~/.gemini/skills/` are NOT shared with Antigravity App — and `antigravity-cli/skills/` does not load under `agy remote-control serve`:** Official docs state App does not read them; runtime checks under `agy remote-control serve` confirmed skills inside `~/.gemini/antigravity-cli/skills/` are not loaded.
5. **`~/.gemini/AGENTS.md` is NOT automatically loaded by Gemini CLI:** Unlike `~/.gemini/GEMINI.md`, Gemini CLI ignores `AGENTS.md` unless `context.fileName` is explicitly overridden in `~/.gemini/settings.json`.
6. **No machine-wide system `GEMINI.md`:** Gemini CLI's system directory (`%ProgramData%/gemini-cli` on Windows, `/Library/Application Support/GeminiCli` on macOS, `/etc/gemini-cli` on Linux) holds `settings.json`, `system-defaults.json`, and `policies/`, not a system-wide instruction file.
7. **Other tool dot-directories (such as `~/.codex/` or `~/.cline/`)** are **not** live-shared with Antigravity or Gemini; Antigravity imports them only on demand into `~/.gemini/config/plugins/`.

---

### Verified Native Disable Mechanisms & Adapter Capability Matrix

| Capability | Google Antigravity (App / Hub) | Antigravity IDE (`v2.9.0+`) | Antigravity CLI (`agy`) | Gemini (`gemini` CLI / Code Assist Agent Mode) |
| :--- | :--- | :--- | :--- | :--- |
| **App Data Dir** | `~/.gemini/antigravity` | `~/.gemini/antigravity` (via `agy --hub`; legacy `antigravity-ide` stale) | `~/.gemini/antigravity-cli` | `~/.gemini` |
| **Global Skills** | `~/.agents/skills` | `~/.agents/skills` | `~/.agents/skills` | `~/.agents/skills` (wins over `~/.gemini/skills`) |
| **Shared/App Skills** | `~/.gemini/config/skills`, `~/.gemini/config/plugins/*/skills`, `skills.json` | Same as App + legacy symlink/junction `~/.gemini/antigravity/skills` | `~/.gemini/config/skills`, plugins, `~/.gemini/skills` (TUI), `~/.gemini/antigravity-cli/skills` (TUI only, not `remote-control serve`) | `~/.gemini/skills`, `~/.gemini/extensions/*/skills` |
| **Disable Skill** | Managed quarantine vault (or `config.json` `plugins.<name>.enabled=false` for plugin skills) | Same as App | Same as App | Native `settings.json` `skills.disabled: string[]` (or managed vault for global disable) |
| **MCP Config** | `~/.gemini/config/mcp_config.json` (`mcpServers` with `serverUrl`/`url` & optional `disabled: true`; legacy `disabledMcpServers`) | Same as App (ignores stale `antigravity-ide/mcp_config.json`) | Same as App | `~/.gemini/settings.json` (`mcpServers`, `mcp.allowed`, `mcp.excluded`), `~/.gemini/extensions/*/gemini-extension.json` |
| **Disable MCP** | Set `"disabled": true` inside `mcpServers.<name>` (verified `agy mcp disable`; `agy mcp enable` removes it; legacy `disabledMcpServers` also recognized) | Same as App | Same as App | Add/remove server name in `settings.json` `mcp.excluded: string[]` (case-insensitive; `mcp.allowed` allowlist also honored) |
| **MCP Schema Cache** | `~/.gemini/antigravity/mcp/<server>/*.json` | `~/.gemini/antigravity/mcp/<server>/*.json` | `~/.gemini/antigravity-cli/mcp/<server>/*.json` | Runtime-only (no static disk cache) |
| **Global Instructions** | `~/.gemini/GEMINI.md` | `~/.gemini/GEMINI.md` | `~/.gemini/GEMINI.md` | `~/.gemini/GEMINI.md` |
| **Shared/App Instructions** | `~/.gemini/AGENTS.md`, `~/.gemini/config/{AGENTS,GEMINI}.md`, `~/.gemini/config/rules/*.md` (24 KB/file, 20k-token cap) | Same as App | Same as App | `~/.gemini/extensions/*/<contextFileName>`, `GEMINI_SYSTEM_MD` env, `settings.json` `context.fileName` |
| **Extension/Plugin Toggle** | `~/.gemini/config/config.json` (`plugins.<name>.enabled`) | Same as App | Same as App | `~/.gemini/extensions/extension-enablement.json` (`{ "<ext>": { "overrides": ["!/<homeDir>/*"] } }`, last matching glob rule wins; verified live via `gemini extensions disable/enable`) |
| **OS System Config** | N/A | N/A | N/A | Win: `%ProgramData%/gemini-cli`, macOS: `/Library/Application Support/GeminiCli`, Linux: `/etc/gemini-cli` |
