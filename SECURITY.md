# Security Policy

## Supported Versions

Security fixes are applied to the active `main` branch and current `1.0.x` series.

| Version / Branch | Supported |
| :--- | :--- |
| `main` (`1.0.x`) | Yes |

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Instead, report vulnerabilities privately through GitHub Security Advisories:

- [Open a Private Security Advisory](https://github.com/sleeping3119/antigravity-manager/security/advisories/new)

When reporting an issue, please include:
- Exact project version or Git commit SHA (`git rev-parse --short HEAD`)
- Operating system and version
- Node.js and Electron versions
- Detailed reproduction steps or proof of concept
- Any affected configuration paths, IPC handlers, or filesystem boundaries

---

## Security Architecture & Local-First Guarantees

AI Environment Manager edits local developer tool configurations (`~/.gemini/`, `~/.agents/`, `~/.ai-env-manager/`). Its threat model focuses on safe filesystem mutations, Electron process isolation, and credential hygiene:

1. **Electron Sandboxing (`src/electron/main.ts` & `src/electron/preload.ts`):**
   - `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` are enabled on the `BrowserWindow`.
   - The renderer communicates strictly through typed `ipcRenderer.invoke` wrappers exposed on `window.envManager`.
   - `index.html` enforces a restrictive `Content-Security-Policy` (`default-src 'self'`).
2. **No Telemetry or Outbound Requests:**
   - The application makes zero network calls, analytics requests, or background uploads.
3. **Filesystem & Symlink Safety (`src/core/transactions.ts` & `src/core/operations.ts`):**
   - Writes use temporary staging files, `handle.sync()`, and atomic `fs.rename` replacement.
   - `TransactionManager` inspects every mutation target with `fs.lstat` and refuses to directly mutate symbolic links or Windows NTFS junctions.
   - Skill moves, edits, and deletions are restricted to validated managed roots and direct-child paths.
   - Every mutation records a pre-write snapshot and SHA-256 checksums under `~/.ai-env-manager/backups/` (or `AI_ENV_MANAGER_DATA_DIR`).
4. **Credential Redaction (`src/core/discovery.ts` & `src/core/operations.ts`):**
   - MCP server `env` and `headers` values are redacted to `••••••••` in discovery snapshots sent to the renderer; editing an entry with unchanged sentinel placeholders preserves existing on-disk secrets without exposing them to the UI.
