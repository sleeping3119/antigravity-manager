import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createDefaultRegistry,
  createEnvironmentContext,
  EnvironmentManager,
  type EnvironmentContext,
  type SkillScopeId,
  type ToolAdapter,
  type ToolStatus,
} from '../src/core';

async function writeText(filePath: string, text: string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, text, 'utf8');
}

describe('Multi-adapter discovery, precedence, isolation, and token audit', () => {
  let tmpHome: string;
  let manager: EnvironmentManager;

  beforeEach(async () => {
    tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-env-disc-'));
    const ctx = createEnvironmentContext({
      homeDir: tmpHome,
      platform: 'linux',
      env: {},
      skipBinaryProbe: true,
    });
    manager = new EnvironmentManager({ ctx, registry: createDefaultRegistry() });
  });

  afterEach(async () => {
    await fs.rm(tmpHome, { recursive: true, force: true });
  });

  it('enforces opposite skill precedence between Gemini and Antigravity CLI and avoids double counting', async () => {
    // Global ~/.agents/skills/shared-skill
    await writeText(
      path.join(tmpHome, '.agents', 'skills', 'shared-skill', 'SKILL.md'),
      '---\nname: shared-skill\ndescription: From global agents dir\n---\nGlobal body\n',
    );
    // Shared ~/.gemini/skills/shared-skill
    await writeText(
      path.join(tmpHome, '.gemini', 'skills', 'shared-skill', 'SKILL.md'),
      '---\nname: shared-skill\ndescription: From gemini skills dir\n---\nGemini dir body\n',
    );
    // Antigravity-only ~/.gemini/config/skills/agy-only
    await writeText(
      path.join(tmpHome, '.gemini', 'config', 'skills', 'agy-only', 'SKILL.md'),
      '---\nname: agy-only\ndescription: Only Antigravity loads this\n---\nBody\n',
    );

    const snap = await manager.scan();

    const globalCopy = snap.skills.find(
      (s) => s.name === 'shared-skill' && s.scopeId === 'global-agents',
    )!;
    const geminiDirCopy = snap.skills.find(
      (s) => s.name === 'shared-skill' && s.scopeId === 'shared-gemini-cli',
    )!;
    const agyOnly = snap.skills.find((s) => s.name === 'agy-only')!;

    // Gemini CLI: ~/.agents/skills wins over ~/.gemini/skills
    expect(globalCopy.activeInApps).toContain('gemini');
    expect(geminiDirCopy.activeInApps).not.toContain('gemini');
    expect(geminiDirCopy.shadowedInApps.gemini).toBeDefined();

    // Antigravity CLI: ~/.gemini/skills wins over ~/.agents/skills
    expect(geminiDirCopy.activeInApps).toContain('antigravity-cli');
    expect(globalCopy.activeInApps).not.toContain('antigravity-cli');
    expect(globalCopy.shadowedInApps['antigravity-cli']).toBeDefined();

    // Antigravity App does not read ~/.gemini/skills, so ~/.agents/skills is active
    expect(globalCopy.activeInApps).toContain('antigravity-app');

    // Gemini NEVER loads ~/.gemini/config/skills
    expect(agyOnly.activeInApps).not.toContain('gemini');
    expect(agyOnly.activeInApps).toEqual(['antigravity-app', 'antigravity-ide', 'antigravity-cli']);

    // Token summary must not double-count shadowed skill in Gemini
    const geminiSummary = snap.tokenSummaryByApp.find((s) => s.appId === 'gemini')!;
    expect(geminiSummary.activeSkillsCount).toBe(1);
    expect(geminiSummary.alwaysInjectedBreakdown.skillsMetadata).toBe(
      globalCopy.alwaysInjectedTokens.tokens,
    );

    // Scope token summary must include ~/.gemini/skills/ (`shared-gemini-cli`) without dropping it!
    expect(snap.scopeTokenSummary.sharedGeminiCliAlwaysTokens).toBe(
      geminiDirCopy.alwaysInjectedTokens.tokens,
    );
    expect(snap.scopeTokenSummary.sharedGeminiCliOnDemandTokens).toBe(
      geminiDirCopy.onDemandTokens.tokens,
    );
  });

  it('honors Gemini extension-enablement.json path overrides, mcp.allowed, GEMINI_SYSTEM_MD switches/~, and custom context.fileName', async () => {
    // Gemini extension disabled via real CLI-style homeDir path override
    await writeText(
      path.join(tmpHome, '.gemini', 'extensions', 'workspace-ext', 'gemini-extension.json'),
      JSON.stringify({
        name: 'workspace-ext',
        version: '1.2.0',
        mcpServers: { extSrv: { command: 'node', args: ['ext.js'] } },
      }),
    );
    const normHome = tmpHome.replace(/\\/g, '/').replace(/^\/?/, '/').replace(/\/?$/, '/');
    await writeText(
      path.join(tmpHome, '.gemini', 'extensions', 'extension-enablement.json'),
      JSON.stringify({
        'workspace-ext': { overrides: [`!${normHome}*`] },
      }),
    );

    // Gemini settings with mcp.allowed, custom context.fileName excluding GEMINI.md
    await writeText(
      path.join(tmpHome, '.gemini', 'settings.json'),
      JSON.stringify({
        mcpServers: {
          allowedSrv: { httpUrl: 'https://allowed.example/mcp' },
          blockedByAllowlist: { httpUrl: 'https://blocked.example/mcp' },
        },
        mcp: { allowed: ['AllowedSrv'] },
        context: { fileName: ['AGENTS.md', 'CUSTOM.md'] },
      }),
    );
    await writeText(path.join(tmpHome, '.gemini', 'GEMINI.md'), 'Global gemini doc');
    await writeText(path.join(tmpHome, '.gemini', 'CUSTOM.md'), 'Custom gemini doc');
    await writeText(path.join(tmpHome, 'my-sys.md'), 'System prompt override');

    // Test GEMINI_SYSTEM_MD="false" is ignored as a switch (NOT treated as a missing file!)
    const ctxFalse = createEnvironmentContext({
      homeDir: tmpHome,
      platform: 'linux',
      env: { GEMINI_SYSTEM_MD: 'false' },
      skipBinaryProbe: true,
    });
    const mgrFalse = new EnvironmentManager({ ctx: ctxFalse, registry: createDefaultRegistry() });
    const snapFalse = await mgrFalse.scan();
    expect(snapFalse.instructions.find((i) => i.id === 'env:gemini-system-md')).toBeUndefined();

    // Extension disabled via !/<homeDir>/* must be detected as disabled
    const ext = snapFalse.pluginsAndExtensions.find((p) => p.name === 'workspace-ext')!;
    expect(ext.enabled).toBe(false);

    // mcp.allowed is case-insensitive and disables servers outside the allowlist
    const allowedSrv = snapFalse.mcpServers.find((m) => m.name === 'allowedSrv')!;
    const blockedSrv = snapFalse.mcpServers.find((m) => m.name === 'blockedByAllowlist')!;
    expect(allowedSrv.enabled).toBe(true);
    expect(blockedSrv.enabled).toBe(false);
    expect(blockedSrv.disabledReason).toMatch(/mcp\.allowed/i);

    // GEMINI.md excluded from Gemini when context.fileName omits it; CUSTOM.md discovered
    const gemMd = snapFalse.instructions.find((i) => i.id === 'ctx:global-gemini-md')!;
    expect(gemMd.activeInApps).not.toContain('gemini');
    const customMd = snapFalse.instructions.find((i) => i.id === 'ctx:gemini-custom:CUSTOM.md')!;
    expect(customMd).toBeDefined();
    expect(customMd.activeInApps).toEqual(['gemini']);

    // Test GEMINI_SYSTEM_MD="~/my-sys.md" expands ~ to homeDir
    const ctxTilde = createEnvironmentContext({
      homeDir: tmpHome,
      platform: 'linux',
      env: { GEMINI_SYSTEM_MD: '~/my-sys.md' },
      skipBinaryProbe: true,
    });
    const mgrTilde = new EnvironmentManager({ ctx: ctxTilde, registry: createDefaultRegistry() });
    const snapTilde = await mgrTilde.scan();
    const sysInst = snapTilde.instructions.find((i) => i.id === 'env:gemini-system-md')!;
    expect(sysInst.exists).toBe(true);
    expect(sysInst.alwaysInjectedTokens.tokens).toBeGreaterThan(0);

    // Last matching override rule wins: re-enabling after !* must evaluate to enabled=true
    await writeText(
      path.join(tmpHome, '.gemini', 'extensions', 'extension-enablement.json'),
      JSON.stringify({
        'workspace-ext': { overrides: ['!*', `${normHome}*`] },
      }),
    );
    const snapReEnabled = await mgrFalse.scan();
    expect(
      snapReEnabled.pluginsAndExtensions.find((p) => p.name === 'workspace-ext')?.enabled,
    ).toBe(true);
  });

  it('isolates ~/.gemini/AGENTS.md from Gemini unless settings.json context.fileName includes it', async () => {
    await writeText(path.join(tmpHome, '.gemini', 'GEMINI.md'), 'Global instructions for everyone.');
    await writeText(path.join(tmpHome, '.gemini', 'AGENTS.md'), 'Antigravity agents instructions.');

    const snap1 = await manager.scan();
    const agents1 = snap1.instructions.find((i) => i.id === 'ctx:gemini-agents-md')!;
    expect(agents1.activeInApps).not.toContain('gemini');
    expect(agents1.activeInApps).toContain('antigravity-cli');

    // Now enable AGENTS.md in Gemini settings.json
    await manager.setGeminiLoadAgentsMd(true);
    const snap2 = await manager.scan();
    const agents2 = snap2.instructions.find((i) => i.id === 'ctx:gemini-agents-md')!;
    expect(agents2.activeInApps).toContain('gemini');
    expect(agents2.scopeTier).toBe('global');
  });

  it('discovers MCP servers across Antigravity & Gemini, measures cached tool schemas, and flags stale legacy IDE config', async () => {
    await writeText(
      path.join(tmpHome, '.gemini', 'config', 'mcp_config.json'),
      JSON.stringify({
        mcpServers: {
          demo: { command: 'node', args: ['server.js'], env: { API_KEY: 'super-secret' } },
        },
        disabledMcpServers: {
          offServer: { url: 'https://example.com/mcp' },
        },
      }),
    );
    await writeText(
      path.join(tmpHome, '.gemini', 'antigravity-cli', 'mcp', 'demo', 'ping.json'),
      JSON.stringify({ name: 'ping', description: 'Ping the service', parameters: { type: 'object' } }),
    );
    await writeText(
      path.join(tmpHome, '.gemini', 'settings.json'),
      JSON.stringify({
        mcpServers: {
          gemServer: { httpUrl: 'https://gem.example/mcp' },
        },
      }),
    );
    await writeText(
      path.join(tmpHome, '.gemini', 'antigravity-ide', 'mcp_config.json'),
      JSON.stringify({ mcpServers: { staleOne: { command: 'old' } } }),
    );

    const snap = await manager.scan();
    const demo = snap.mcpServers.find((m) => m.name === 'demo' && m.ecosystem === 'antigravity')!;
    expect(demo.enabled).toBe(true);
    expect(demo.envKeys).toEqual(['API_KEY']);
    // Secret must be redacted in discovery snapshot
    expect((demo.rawConfig.env as Record<string, string>).API_KEY).toBe('••••••••');
    expect(demo.cachedToolsByApp['antigravity-cli']?.length).toBe(1);
    expect(demo.cachedSchemaTokensByApp['antigravity-cli']?.tokens).toBeGreaterThan(0);

    const off = snap.mcpServers.find((m) => m.name === 'offServer')!;
    expect(off.enabled).toBe(false);
    expect(off.activeInApps).toEqual([]);

    const stale = snap.mcpServers.find((m) => m.name === 'staleOne')!;
    expect(stale.scopeTier).toBe('legacy');
    expect(stale.activeInApps).toEqual([]);
    expect(snap.diagnostics.some((d) => d.id === 'stale-legacy-ide-mcp')).toBe(true);
  });

  it('handles corrupt JSON gracefully without crashing discovery', async () => {
    await writeText(path.join(tmpHome, '.gemini', 'settings.json'), '{ broken json !!!');
    await writeText(path.join(tmpHome, '.gemini', 'config', 'mcp_config.json'), '[not-an-object');

    const snap = await manager.scan();
    expect(snap.diagnostics.some((d) => d.id === 'parse-gemini-settings')).toBe(true);
    expect(snap.diagnostics.some((d) => d.id === 'parse-agy-mcp')).toBe(true);
  });

  it('supports registering an additional custom ToolAdapter end-to-end (skills precedence, builtin dir, MCP ecosystem & cache, token summary)', async () => {
    class CustomAgentAdapter implements ToolAdapter {
      readonly id: string = 'custom-agent';
      readonly name: string = 'Custom Agent Studio';
      readonly shortName: string = 'Custom Agent';
      readonly vendor: string = 'ExampleCorp';

      getSkillScopePrecedence(): SkillScopeId[] {
        // Deliberately prefers global-agents over shared-antigravity (opposite of Antigravity App)
        return ['global-agents', 'shared-antigravity', 'builtin'];
      }

      supportsMcpEcosystem(ecosystem: 'antigravity' | 'gemini' | 'legacy-antigravity-ide'): boolean {
        return ecosystem === 'gemini';
      }

      getMcpCacheDir(ctx: EnvironmentContext): string {
        return path.join(ctx.homeDir, '.custom-agent', 'mcp');
      }

      getBuiltinSkillsDir(ctx: EnvironmentContext): string {
        return path.join(ctx.homeDir, '.custom-agent', 'builtin', 'skills');
      }

      async detectStatus(ctx: EnvironmentContext): Promise<ToolStatus> {
        const appDataDir = path.join(ctx.homeDir, '.custom-agent');
        return {
          id: this.id,
          name: this.name,
          shortName: this.shortName,
          vendor: this.vendor,
          installed: true,
          version: '1.0.0',
          appDataDir,
          appDataDirExists: true,
          notes: ['Custom third-party adapter test'],
          capabilities: {
            skills: true,
            nativeSkillDisable: false,
            mcp: true,
            mcpSchemaCache: true,
            instructions: true,
            rules: false,
            pluginsOrExtensions: false,
          },
        };
      }
    }

    // Seed global + shared skills with colliding name, custom builtin skill, global GEMINI.md, and Gemini MCP + custom cache
    await writeText(
      path.join(tmpHome, '.agents', 'skills', 'collide', 'SKILL.md'),
      '---\nname: collide\ndescription: Global copy\n---\nGlobal skill body\n',
    );
    await writeText(
      path.join(tmpHome, '.gemini', 'config', 'skills', 'collide', 'SKILL.md'),
      '---\nname: collide\ndescription: Shared Antigravity copy\n---\nShared skill body\n',
    );
    await writeText(
      path.join(tmpHome, '.custom-agent', 'builtin', 'skills', 'custom-builtin', 'SKILL.md'),
      '---\nname: custom-builtin\ndescription: Built-in custom skill\n---\nBuiltin body\n',
    );
    await writeText(path.join(tmpHome, '.gemini', 'GEMINI.md'), 'Shared global instructions.');
    await writeText(
      path.join(tmpHome, '.gemini', 'settings.json'),
      JSON.stringify({
        mcpServers: {
          sharedGemMcp: { httpUrl: 'https://gem-mcp.example/mcp' },
        },
      }),
    );
    await writeText(
      path.join(tmpHome, '.custom-agent', 'mcp', 'sharedGemMcp', 'search.json'),
      JSON.stringify({
        name: 'search',
        description: 'Search documents via custom adapter cache',
        inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
      }),
    );

    const registry = createDefaultRegistry();
    registry.register(new CustomAgentAdapter());
    const customCtx = createEnvironmentContext({
      homeDir: tmpHome,
      platform: 'linux',
      env: {},
      skipBinaryProbe: true,
    });
    const customMgr = new EnvironmentManager({ ctx: customCtx, registry });
    const snap = await customMgr.scan();

    // 1. Custom tool is present in tools & tokenSummaryByApp
    expect(snap.tools.some((t) => t.id === 'custom-agent')).toBe(true);
    const customSummary = snap.tokenSummaryByApp.find((s) => s.appId === 'custom-agent')!;
    expect(customSummary).toBeDefined();
    expect(customSummary.appName).toBe('Custom Agent');

    // 2. Skill precedence resolved dynamically via custom adapter's getSkillScopePrecedence()
    const globalCollide = snap.skills.find(
      (s) => s.name === 'collide' && s.scopeId === 'global-agents',
    )!;
    const sharedCollide = snap.skills.find(
      (s) => s.name === 'collide' && s.scopeId === 'shared-antigravity',
    )!;
    expect(globalCollide.activeInApps).toContain('custom-agent');
    expect(sharedCollide.activeInApps).not.toContain('custom-agent');
    expect(sharedCollide.shadowedInApps['custom-agent']).toBeDefined();
    // Meanwhile Antigravity App still prefers shared-antigravity
    expect(sharedCollide.activeInApps).toContain('antigravity-app');

    // 3. Builtin skills dir discovered from customAdapter.getBuiltinSkillsDir(ctx)
    const customBuiltin = snap.skills.find((s) => s.name === 'custom-builtin')!;
    expect(customBuiltin).toBeDefined();
    expect(customBuiltin.scopeTier).toBe('builtin');
    expect(customBuiltin.discoveredByApps).toEqual(['custom-agent']);

    // 4. MCP ecosystem & custom MCP cache dir wired dynamically via supportsMcpEcosystem() + getMcpCacheDir()
    const mcp = snap.mcpServers.find((m) => m.name === 'sharedGemMcp')!;
    expect(mcp.activeInApps).toContain('gemini');
    expect(mcp.activeInApps).toContain('custom-agent');
    expect(mcp.cachedToolsByApp['custom-agent']?.map((t) => t.name)).toEqual(['search']);
    expect(mcp.cachedSchemaTokensByApp['custom-agent']?.tokens).toBeGreaterThan(0);

    // 5. Token summary & dynamic scopeTokenSummary include custom-agent
    expect(customSummary.activeMcpServersCount).toBe(1);
    expect(customSummary.onDemandBreakdown.mcpCachedSchemas).toBe(
      mcp.cachedSchemaTokensByApp['custom-agent']!.tokens,
    );
    expect(customSummary.alwaysInjectedBreakdown.instructions).toBeGreaterThan(0);
    expect(customSummary.alwaysInjectedBreakdown.skillsMetadata).toBe(
      globalCollide.alwaysInjectedTokens.tokens,
    );
    expect(snap.scopeTokenSummary.appSpecificAlwaysTokens['custom-agent']).toBe(0);
    expect(snap.scopeTokenSummary.appSpecificOnDemandTokens['custom-agent']).toBe(0);

    // 6. Verify capabilities.instructions=false excludes adapter from instruction discovery
    class NoInstructionsAdapter extends CustomAgentAdapter {
      override readonly id = 'no-inst-agent';
      override readonly name = 'No Instructions Agent';
      override readonly shortName = 'NoInst';
      override async detectStatus(ctx: EnvironmentContext): Promise<ToolStatus> {
        const base = await super.detectStatus(ctx);
        return {
          ...base,
          id: this.id,
          name: this.name,
          shortName: this.shortName,
          capabilities: { ...base.capabilities, instructions: false },
        };
      }
    }
    await writeText(path.join(tmpHome, '.gemini', 'AGENTS.md'), 'Shared agents instructions.');
    registry.register(new NoInstructionsAdapter());
    const snap2 = await customMgr.scan();
    const globalGeminiMd = snap2.instructions.find((i) => i.id === 'ctx:global-gemini-md')!;
    expect(globalGeminiMd.activeInApps).toContain('custom-agent');
    expect(globalGeminiMd.activeInApps).not.toContain('no-inst-agent');
    const agentsDiag = snap2.diagnostics.find((d) => d.id === 'agents-md-not-loaded-by-gemini')!;
    expect(agentsDiag.affectedApps).toContain('gemini');
    expect(agentsDiag.affectedApps).toContain('custom-agent');
    expect(agentsDiag.affectedApps).not.toContain('no-inst-agent');
  });
});
