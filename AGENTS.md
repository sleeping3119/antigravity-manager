# AGENTS.md

## Project Overview

**AI Environment Manager** (`antigravity-manager`) is a lightweight, cross-platform (Windows, macOS, Linux) desktop application with a Material You-inspired UI for managing AI development environments through an extensible adapter architecture.

Initial adapters:
- **Google Antigravity** (App / Hub — `app_data_dir=antigravity`)
- **Antigravity IDE** (`v2.9.0+` via `agy --hub --app_data_dir=antigravity`, with legacy `antigravity-ide` detection)
- **Antigravity CLI** (`agy` — `app_data_dir=antigravity-cli`, interactive TUI + `remote-control serve` awareness)
- **Gemini** (`gemini` CLI + Gemini Code Assist Agent Mode shared `~/.gemini/` layout)

## Reference Context (`info.md`)

- **Always read [info.md](./info.md) before modifying adapters, discovery paths, schema handlers, or token-counting logic.**
- `info.md` is the curated, empirically verified source of truth for each supported tool's config paths, precedence rules, disable mechanisms, CLI capabilities, and known pitfalls.
- **Maintenance Rule:** Whenever you discover or verify a new path, schema field, version difference, CLI behavior, or platform nuance, update [info.md](./info.md) immediately. Keep it **concise, factual, and verified** — distinguish verified runtime behavior from documented-only behavior, and avoid machine-specific assumptions in code.

## Architecture Principles

1. **Decoupled Core (`src/core/`)**: All discovery, adapters, tokenization, safe transactions, backups, and rollback live in pure TypeScript/Node with zero Electron imports so they run identically in desktop, CLI, and automated tests.
2. **Cross-Platform Discovery**: Never hardcode user paths or drive letters. Resolve home/config/system paths via `EnvironmentContext` (`win32`, `darwin`, `linux`) with injectable overrides for testing.
3. **Adapter Extensibility**: New AI tools are added by implementing `ToolAdapter` in `src/core/adapters/` and registering them in the adapter registry.
4. **Safe Mutations Only**: Every write/move/disable/delete MUST go through `TransactionManager` (validation -> snapshot backup -> atomic temp-file write -> manifest record -> rollback support). Always use `lstat` to guard symlinks and NTFS junctions.
5. **Verifiable Token Accounting**: Use deterministic BPE tokenization (`o200k_base`) with inspectable exact payload strings, clearly separating **always-injected** vs **on-demand** tokens and **global** vs **shared** vs **app-specific** scopes.

## UI & Browser Support Policy

- Follow **Modern Web Guidance** (`modern-web-guidance`) for all HTML/CSS/UI work.
- **Browser Support:** Electron Chromium runtime (modern Baseline + Newly Available features such as `light-dark()`, `<dialog>`, Popover API, `@starting-style`, container queries, and CSS nesting are natively supported with clean progressive enhancement).
- Design aesthetic: Clean, restrained **Material You (M3)** tonal surfaces, rounded geometry, clear visual hierarchy, high legibility, and zero generic UI bloat.

## Verification Commands

- `npm test` — Run Vitest suite (core discovery, adapters, cross-platform paths, tokenization, safe writes, rollback, edge cases).
- `npm run typecheck` — TypeScript strict check across core, Electron main/preload, and renderer.
- `npm run build` — Production build for Electron main, preload, and Vite renderer.
