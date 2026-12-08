# Contributing to AI Environment Manager

Thank you for your interest in contributing to **AI Environment Manager** (`antigravity-manager`). Every improvement—whether a bug fix, a new `ToolAdapter`, documentation refinement, or a test case—helps keep AI developer configurations transparent, verifiable, and safe to edit.

---

## Development Prerequisites

- **Node.js**: `>= 22.0.0` (verified with Node 22+ and `npm`)
- **npm**: bundled with Node.js
- **Git**: for version control and pull requests
- **Optional CLIs**: `agy` (Antigravity CLI) and `gemini` (Gemini CLI) if you want to run live read-only verification (`tests/live-verification.test.ts`) or real CLI compatibility tests (`tests/real-cli-compat.test.ts`). Both suites automatically skip or no-op safely when those CLIs or `~/.gemini` are absent.

## Local Setup

```bash
git clone https://github.com/sleeping3119/antigravity-manager.git
cd antigravity-manager
npm install
```

Useful scripts defined in [package.json](package.json):

| Command | Purpose |
| :--- | :--- |
| `npm run typecheck` | Run strict TypeScript typechecking (`tsc --noEmit`) across core, Electron, renderer, and tests |
| `npm test` | Run the Vitest test suite (`tests/*.test.ts`) |
| `npm run test:watch` | Run Vitest in watch mode during development |
| `npm run build` | Build Electron main/preload (`dist-electron/`) and Vite renderer (`dist-renderer/`) |
| `npm start` | Build and launch the Electron desktop application |
| `npm run icons:generate` | Regenerate `build/icon.png`, `build/icon.ico`, and `build/icon.icns` from `build/icon.svg` |
| `npm run pack` | Build an unpacked standalone directory in `release/` without creating installers |
| `npm run dist:win` / `dist:mac` / `dist:linux` | Build standalone installers/bundles into `release/` for the target platform |
| `npm run dev:renderer` | Start the Vite renderer dev server (`http://localhost:5173`) |

> **Tip for testing against an isolated home directory:** Set `AI_ENV_MANAGER_DATA_DIR` to store transaction backups and the disabled-skills vault outside your real `~/.ai-env-manager` directory, or run tests with an isolated `HOME` / `USERPROFILE`.

---

## Architectural Guardrails

Please read [AGENTS.md](AGENTS.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and [info.md](info.md) before making substantial changes.

1. **Keep `src/core/` Electron-free:** All discovery, adapters, tokenization, safe transactions, backups, and rollback live in pure TypeScript/Node with zero `electron` imports so they run identically in desktop, programmatic Node scripts, and Vitest.
2. **Cross-platform paths only:** Never hardcode OS drive letters, usernames, or home paths. Resolve paths via `EnvironmentContext` (`src/core/env.ts`) across `win32`, `darwin`, and `linux`, and accept injectable overrides for testing.
3. **All mutations go through `TransactionManager`:** Every create, edit, move, disable, or delete operation in `src/core/operations.ts` must snapshot targets before mutating (`src/core/transactions.ts`), write atomically via temp files + `fs.rename`, and guard symlinks/NTFS junctions with `fs.lstat`.
4. **Verifiable token accounting:** Token counts use deterministic `o200k_base` BPE tokenization via `gpt-tokenizer` (`src/core/tokenizer.ts`), separating `always-injected` vs `on-demand` payloads with exact text and SHA-256 digests.
5. **Verify against `info.md`:** Whenever you verify or update a tool's configuration paths, precedence rules, schema format, or disable mechanism, update [info.md](info.md) in the same pull request and clearly distinguish runtime-verified facts from documented-only behavior.

---

## Adding a New AI Tool Adapter

1. Implement the `ToolAdapter` interface from [src/core/adapters/base.ts](src/core/adapters/base.ts) in a new file under `src/core/adapters/`:
   - `id`, `name`, `shortName`, `vendor`
   - `getSkillScopePrecedence()`: ordered `SkillScopeId[]` from highest to lowest precedence
   - `supportsMcpEcosystem(...)` and `getMcpCacheDir(ctx)`
   - `getBuiltinSkillsDir(ctx)`
   - `detectStatus(ctx)`: cross-platform detection of binary/app-data directories and runtime caveats
2. Register the adapter in `createDefaultRegistry()` inside [src/core/adapters/registry.ts](src/core/adapters/registry.ts).
3. Add or extend discovery/operation tests in `tests/` using isolated temporary directories via `createEnvironmentContext(...)`.
4. Document the new tool's verified paths and capabilities in [info.md](info.md).

---

## Pull Request Expectations

- Ensure `npm run typecheck`, `npm test`, and `npm run build` pass cleanly after your final edit.
- Add or update unit/integration tests in `tests/` for new behavior or bug fixes.
- Do not commit `node_modules/`, `dist-electron/`, `dist-renderer/`, personal `~/.gemini/` configs, API tokens, or machine-specific paths.
- Fill out the checklist in [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md) when opening a PR.

## Reporting Bugs & Requesting Features

- Use the structured forms in [.github/ISSUE_TEMPLATE/](.github/ISSUE_TEMPLATE/) so maintainers receive exact OS, Node.js, package manager, and AI CLI versions.
- For security vulnerabilities, **do not open a public issue**—follow [SECURITY.md](SECURITY.md).
