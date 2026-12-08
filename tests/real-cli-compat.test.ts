import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createDefaultRegistry,
  createEnvironmentContext,
  EnvironmentManager,
  findBinaryInPath,
} from '../src/core';

const execFileAsync = promisify(execFile);

function runCli(
  binPath: string,
  args: string[],
  env: Record<string, string | undefined>,
  timeout = 15000,
) {
  const lower = binPath.toLowerCase();
  if (lower.endsWith('.ps1')) {
    return execFileAsync('powershell', ['-NoProfile', '-File', binPath, ...args], {
      env,
      timeout,
      windowsHide: true,
    });
  }
  if (lower.endsWith('.cmd') || lower.endsWith('.bat')) {
    return execFileAsync('cmd.exe', ['/c', binPath, ...args], {
      env,
      timeout,
      windowsHide: true,
    });
  }
  return execFileAsync(binPath, args, { env, timeout, windowsHide: true });
}

describe('Real CLI compatibility against isolated temp HOME', () => {
  it('writes Antigravity mcp_config.json that real `agy mcp list` reads and honors enable/disable', async () => {
    const agyBin = await findBinaryInPath(
      ['agy'],
      process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux',
      process.env,
      process.platform === 'win32' && process.env.LOCALAPPDATA
        ? [path.join(process.env.LOCALAPPDATA, 'agy', 'bin'), path.join(os.homedir(), '.gemini', 'bin')]
        : [],
    );
    if (!agyBin) return;

    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-env-agy-compat-'));
    try {
      const env = { ...process.env, HOME: tmpHome, USERPROFILE: tmpHome };
      const ctx = createEnvironmentContext({
        homeDir: tmpHome,
        platform: process.platform === 'win32' ? 'win32' : 'linux',
        env,
        skipBinaryProbe: true,
      });
      const manager = new EnvironmentManager({ ctx, registry: createDefaultRegistry() });

      await manager.upsertMcpServer('antigravity', {
        name: 'compat-http',
        transport: 'http',
        url: 'https://compat.example.com/mcp',
        enabled: true,
      });
      await manager.upsertMcpServer('antigravity', {
        name: 'compat-stdio',
        transport: 'stdio',
        command: 'node',
        args: ['demo.js'],
        enabled: true,
      });

      const list1 = await runCli(agyBin, ['mcp', 'list'], env, 8000);
      expect(list1.stdout).toMatch(/compat-http\s+http\s+enabled/);
      expect(list1.stdout).toMatch(/compat-stdio\s+stdio\s+enabled/);

      // Disable compat-stdio via EnvironmentManager -> matches native `agy mcp disable` (`STATUS: disabled`)
      await manager.setMcpServerEnabled('antigravity', 'compat-stdio', false);
      const list2 = await runCli(agyBin, ['mcp', 'list'], env, 8000);
      expect(list2.stdout).toMatch(/compat-http\s+http\s+enabled/);
      expect(list2.stdout).toMatch(/compat-stdio\s+stdio\s+disabled/);

      // Real `agy mcp enable` can re-enable what we disabled, and our scan sees it enabled again
      await runCli(agyBin, ['mcp', 'enable', 'compat-stdio'], env, 8000);
      const snapAfterCliEnable = await manager.scan();
      const srv = snapAfterCliEnable.mcpServers.find(
        (m) => m.name === 'compat-stdio' && m.ecosystem === 'antigravity',
      )!;
      expect(srv.enabled).toBe(true);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it(
    'writes Gemini settings.json & extension-enablement.json that real `gemini` CLI reads and interoperates with',
    async () => {
      const geminiBin = await findBinaryInPath(
        ['gemini'],
        process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux',
        process.env,
      );
      if (!geminiBin) return;

      const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-env-gemini-compat-'));
      try {
        const env = { ...process.env, HOME: tmpHome, USERPROFILE: tmpHome };
        const ctx = createEnvironmentContext({
          homeDir: tmpHome,
          platform: process.platform === 'win32' ? 'win32' : 'linux',
          env,
          skipBinaryProbe: true,
        });
        const manager = new EnvironmentManager({ ctx, registry: createDefaultRegistry() });

        // 1. Create a global skill & disable it for Gemini -> verify `gemini skills list --all` shows [Disabled]
        await manager.createSkill({
          targetScopeId: 'global-agents',
          folderName: 'compat-skill',
          name: 'compat-skill',
          description: 'Verifies live Gemini CLI skill disablement.',
          body: '# Compat Skill\n',
        });
        await manager.setGeminiSkillDisabled('compat-skill', true);

        const skillsOut1 = await runCli(geminiBin, ['skills', 'list', '--all'], env, 20000);
        expect(`${skillsOut1.stdout}\n${skillsOut1.stderr}`).toMatch(/compat-skill\s+\[Disabled\]/);

        await manager.setGeminiSkillDisabled('compat-skill', false);
        const skillsOut2 = await runCli(geminiBin, ['skills', 'list', '--all'], env, 20000);
        expect(`${skillsOut2.stdout}\n${skillsOut2.stderr}`).toMatch(/compat-skill\s+\[Enabled\]/);

        // 2. Create a Gemini MCP server and exclude it -> verify `gemini mcp list` reports Blocked
        await manager.upsertMcpServer('gemini', {
          name: 'compat-gem-mcp',
          transport: 'http',
          url: 'https://gemini-compat.example.com/mcp',
          enabled: false,
        });
        const mcpOut = await runCli(geminiBin, ['mcp', 'list'], env, 20000);
        expect(`${mcpOut.stdout}\n${mcpOut.stderr}`).toMatch(/compat-gem-mcp.*Blocked/);

        // 3. Create a mock Gemini extension and test round-trip disable/enable with real `gemini extensions`
        const extDir = path.join(tmpHome, '.gemini', 'extensions', 'compat-ext');
        await fs.mkdir(extDir, { recursive: true });
        await fs.writeFile(
          path.join(extDir, 'gemini-extension.json'),
          JSON.stringify({ name: 'compat-ext', version: '1.0.0' }, null, 2),
          'utf8',
        );

        // Disable via EnvironmentManager -> real `gemini extensions list` shows Enabled (User): false
        await manager.setPluginOrExtensionEnabled('gemini-extension', 'compat-ext', false);
        const extList1 = await runCli(geminiBin, ['extensions', 'list'], env, 20000);
        expect(`${extList1.stdout}\n${extList1.stderr}`).toContain('Enabled (User): false');

        // Re-enable via real `gemini extensions enable` -> both User and Workspace become true, and our scan agrees!
        await runCli(geminiBin, ['extensions', 'enable', 'compat-ext'], env, 20000);
        const extList2 = await runCli(geminiBin, ['extensions', 'list'], env, 20000);
        expect(`${extList2.stdout}\n${extList2.stderr}`).toContain('Enabled (User): true');
        expect(`${extList2.stdout}\n${extList2.stderr}`).toContain('Enabled (Workspace): true');

        const snapAfterEnable = await manager.scan();
        expect(
          snapAfterEnable.pluginsAndExtensions.find((p) => p.name === 'compat-ext')?.enabled,
        ).toBe(true);

        // Disable via real `gemini extensions disable` -> our scan accurately detects enabled=false!
        await runCli(geminiBin, ['extensions', 'disable', 'compat-ext'], env, 20000);
        const snapAfterCliDisable = await manager.scan();
        expect(
          snapAfterCliDisable.pluginsAndExtensions.find((p) => p.name === 'compat-ext')?.enabled,
        ).toBe(false);
      } finally {
        await fs.rm(tmpHome, { recursive: true, force: true });
      }
    },
    60000,
  );
});
