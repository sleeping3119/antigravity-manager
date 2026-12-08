import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EnvironmentManager } from '../src/core';

const execFileAsync = promisify(execFile);

describe('Read-only live environment verification (local workstation)', () => {
  const realGeminiDir = path.join(os.homedir(), '.gemini');
  const hasRealEnv = fs.existsSync(realGeminiDir);

  it.skipIf(!hasRealEnv)(
    'scans the real local ~/.gemini environment accurately without writing anything',
    async () => {
      const manager = new EnvironmentManager();
      const snap = await manager.scan();

      expect(snap.tools.length).toBe(4);
      expect(snap.tokenSummaryByApp.length).toBe(4);

      // Verify Antigravity CLI active MCP servers match live `agy mcp list` when agy is installed
      const agyTool = snap.tools.find((t) => t.id === 'antigravity-cli');
      if (agyTool?.binaryPath) {
        const { stdout } = await execFileAsync(agyTool.binaryPath, ['mcp', 'list'], {
          timeout: 8000,
          windowsHide: true,
        });
        const cliEnabledNames = stdout
          .split(/\r?\n/)
          .slice(1)
          .map((l) => l.trim().split(/\s+/))
          .filter((cols) => cols.length >= 3 && cols[2] === 'enabled')
          .map((cols) => cols[0]!)
          .filter(Boolean);

        const discoveredEnabledAgyMcps = snap.mcpServers
          .filter((m) => m.ecosystem === 'antigravity' && m.enabled && !m.ownerName)
          .map((m) => m.name)
          .sort();

        expect(discoveredEnabledAgyMcps).toEqual([...cliEnabledNames].sort());

        // Verify installed plugins match `agy plugin list --json`
        const pluginOut = await execFileAsync(agyTool.binaryPath, ['plugin', 'list', '--json'], {
          timeout: 8000,
          windowsHide: true,
        });
        const livePlugins = JSON.parse(pluginOut.stdout) as Array<{ name: string; enabled: boolean }>;
        for (const lp of livePlugins) {
          const found = snap.pluginsAndExtensions.find(
            (p) => p.ecosystem === 'antigravity-plugin' && p.name === lp.name,
          );
          expect(found).toBeDefined();
          expect(found?.enabled).toBe(lp.enabled);
        }
      }

      // Verify token summaries are strictly non-negative numbers with verifiable SHA-256 items
      for (const summary of snap.tokenSummaryByApp) {
        expect(summary.alwaysInjectedTokens).toBeGreaterThanOrEqual(0);
        expect(summary.onDemandTokens).toBeGreaterThanOrEqual(0);
        for (const item of summary.items) {
          expect(item.measurement.sha256).toMatch(/^[a-f0-9]{64}$/);
          expect(item.measurement.tokenizer).toBe('o200k_base');
        }
      }
    },
  );
});
