import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDefaultRegistry, createEnvironmentContext, EnvironmentManager } from '../src/core';

describe('Mutations, validation, safe writes, vault disable, and rollback', () => {
  let tmpHome: string;
  let manager: EnvironmentManager;

  beforeEach(async () => {
    tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-env-ops-'));
    const ctx = createEnvironmentContext({
      homeDir: tmpHome,
      platform: process.platform === 'win32' ? 'win32' : 'linux',
      env: {},
      skipBinaryProbe: true,
    });
    manager = new EnvironmentManager({ ctx, registry: createDefaultRegistry() });
  });

  afterEach(async () => {
    await fs.rm(tmpHome, { recursive: true, force: true });
  });

  it('creates, moves, disables globally (vault), re-enables, and rolls back a skill cleanly', async () => {
    const createRes = await manager.createSkill({
      targetScopeId: 'app-antigravity-cli',
      folderName: 'my-helper',
      name: 'my-helper',
      description: 'Helps verify migrations.',
      body: '# My Helper\n\nFollow these steps.\n',
    });
    expect(createRes.ok).toBe(true);

    let snap = await manager.scan();
    let skill = snap.skills.find((s) => s.name === 'my-helper')!;
    expect(skill.activeInApps).toEqual(['antigravity-cli']);

    // Move from CLI-only -> Global (~/.agents/skills)
    const moveRes = await manager.moveSkill(skill.dirPath, 'global-agents');
    expect(moveRes.ok).toBe(true);
    expect(moveRes.transactionId).toBeTruthy();

    snap = await manager.scan();
    skill = snap.skills.find((s) => s.name === 'my-helper')!;
    expect(skill.scopeId).toBe('global-agents');
    expect(skill.activeInApps).toEqual([
      'antigravity-app',
      'antigravity-ide',
      'antigravity-cli',
      'gemini',
    ]);

    // Disable for Gemini ONLY via native settings.json skills.disabled
    await manager.setGeminiSkillDisabled('my-helper', true);
    snap = await manager.scan();
    skill = snap.skills.find((s) => s.name === 'my-helper')!;
    expect(skill.disabledInApps).toContain('gemini');
    expect(skill.activeInApps).not.toContain('gemini');
    expect(skill.activeInApps).toContain('antigravity-cli');

    // Disable globally via managed vault
    await manager.disableSkillGlobally(skill.dirPath, skill.scopeId);
    snap = await manager.scan();
    skill = snap.skills.find((s) => s.name === 'my-helper')!;
    expect(skill.globallyDisabled).toBe(true);
    expect(skill.activeInApps).toEqual([]);
    expect(skill.alwaysInjectedTokens.tokens).toBe(0);

    // Re-enable from vault -> restores to exact original ~/.agents/skills path
    const vaultId = skill.id.replace(/^vault:/, '');
    await manager.enableSkillFromVault(vaultId);
    snap = await manager.scan();
    skill = snap.skills.find((s) => s.name === 'my-helper')!;
    expect(skill.globallyDisabled).toBe(false);
    expect(skill.scopeId).toBe('global-agents');

    // Rollback the earlier move -> moves skill back to app-antigravity-cli
    await manager.rollbackTransaction(moveRes.transactionId!);
    snap = await manager.scan();
    skill = snap.skills.find((s) => s.name === 'my-helper')!;
    expect(skill.scopeId).toBe('app-antigravity-cli');
  });

  it('toggles MCP servers, preserves redacted secrets on edit, converts across suites, and blocks SSE in Antigravity', async () => {
    // Add Antigravity stdio server with secret env
    await manager.upsertMcpServer('antigravity', {
      name: 'secret-srv',
      transport: 'stdio',
      command: 'node',
      args: ['index.js'],
      env: { TOKEN: 'top-secret-123' },
      enabled: true,
    });

    // Edit server sending redacted sentinel '••••••••' -> must preserve real secret!
    await manager.upsertMcpServer('antigravity', {
      name: 'secret-srv',
      transport: 'stdio',
      command: 'node',
      args: ['index.js', '--verbose'],
      env: { TOKEN: '••••••••' },
      enabled: true,
    });

    const rawAgyMcp = JSON.parse(
      await fs.readFile(manager.ctx.paths.antigravityMcpConfigPath, 'utf8'),
    );
    expect(rawAgyMcp.mcpServers['secret-srv'].env.TOKEN).toBe('top-secret-123');
    expect(rawAgyMcp.mcpServers['secret-srv'].args).toEqual(['index.js', '--verbose']);

    // Disable & re-enable Antigravity MCP server (matches native `agy mcp disable`: sets disabled: true)
    await manager.setMcpServerEnabled('antigravity', 'secret-srv', false);
    const disabledJson = JSON.parse(
      await fs.readFile(manager.ctx.paths.antigravityMcpConfigPath, 'utf8'),
    );
    expect(disabledJson.mcpServers['secret-srv'].disabled).toBe(true);
    expect(disabledJson.mcpServers['secret-srv'].env.TOKEN).toBe('top-secret-123');

    const snapDisabled = await manager.scan();
    const disabledSrv = snapDisabled.mcpServers.find(
      (m) => m.name === 'secret-srv' && m.ecosystem === 'antigravity',
    )!;
    expect(disabledSrv.enabled).toBe(false);
    expect(disabledSrv.activeInApps).toEqual([]);

    // Re-enable removes `disabled` flag cleanly
    await manager.setMcpServerEnabled('antigravity', 'secret-srv', true);
    const reEnabledJson = JSON.parse(
      await fs.readFile(manager.ctx.paths.antigravityMcpConfigPath, 'utf8'),
    );
    expect(reEnabledJson.mcpServers['secret-srv'].disabled).toBeUndefined();

    // Legacy `disabledMcpServers` entries can also be re-enabled into `mcpServers`
    reEnabledJson.disabledMcpServers = {
      'legacy-off': { command: 'node', args: ['old.js'], disabled: true },
    };
    await fs.writeFile(
      manager.ctx.paths.antigravityMcpConfigPath,
      JSON.stringify(reEnabledJson, null, 2),
      'utf8',
    );
    await manager.setMcpServerEnabled('antigravity', 'legacy-off', true);
    const afterLegacyEnable = JSON.parse(
      await fs.readFile(manager.ctx.paths.antigravityMcpConfigPath, 'utf8'),
    );
    expect(afterLegacyEnable.mcpServers['legacy-off']).toEqual({
      command: 'node',
      args: ['old.js'],
    });
    expect(afterLegacyEnable.disabledMcpServers).toBeUndefined();

    // Add HTTP server in Antigravity -> writes native `serverUrl`, copy/convert to Gemini (`httpUrl`)
    await manager.upsertMcpServer('antigravity', {
      name: 'remote-http',
      transport: 'http',
      url: 'https://mcp.example.com/mcp',
    });
    const agyAfterHttp = JSON.parse(
      await fs.readFile(manager.ctx.paths.antigravityMcpConfigPath, 'utf8'),
    );
    expect(agyAfterHttp.mcpServers['remote-http'].serverUrl).toBe('https://mcp.example.com/mcp');
    await manager.copyMcpServerAcrossEcosystems('antigravity', 'remote-http');

    const gemSettings = JSON.parse(
      await fs.readFile(manager.ctx.paths.geminiSettingsPath, 'utf8'),
    );
    expect(gemSettings.mcpServers['remote-http'].httpUrl).toBe('https://mcp.example.com/mcp');

    // Gemini SSE server cannot be copied to Antigravity
    await manager.upsertMcpServer('gemini', {
      name: 'legacy-sse',
      transport: 'sse',
      url: 'https://legacy.example.com/sse',
    });
    await expect(
      manager.copyMcpServerAcrossEcosystems('gemini', 'legacy-sse'),
    ).rejects.toThrow(/SSE/i);

    // Toggle Gemini MCP server via mcp.excluded
    await manager.setMcpServerEnabled('gemini', 'remote-http', false);
    const snap = await manager.scan();
    const gemRemote = snap.mcpServers.find(
      (m) => m.name === 'remote-http' && m.ecosystem === 'gemini',
    )!;
    expect(gemRemote.enabled).toBe(false);

    // Extra unrecognized fields on an existing MCP server must be preserved on edit
    const rawSettings = JSON.parse(await fs.readFile(manager.ctx.paths.geminiSettingsPath, 'utf8'));
    rawSettings.mcpServers['remote-http'].trust = true;
    rawSettings.mcpServers['remote-http'].timeout = 45000;
    rawSettings.mcpServers['remote-http'].excludeTools = ['danger_tool'];
    await fs.writeFile(
      manager.ctx.paths.geminiSettingsPath,
      JSON.stringify(rawSettings, null, 2),
      'utf8',
    );
    await manager.upsertMcpServer('gemini', {
      name: 'remote-http',
      transport: 'http',
      url: 'https://mcp.example.com/v2',
      enabled: true,
    });
    const afterEdit = JSON.parse(await fs.readFile(manager.ctx.paths.geminiSettingsPath, 'utf8'));
    expect(afterEdit.mcpServers['remote-http'].httpUrl).toBe('https://mcp.example.com/v2');
    expect(afterEdit.mcpServers['remote-http'].trust).toBe(true);
    expect(afterEdit.mcpServers['remote-http'].timeout).toBe(45000);
    expect(afterEdit.mcpServers['remote-http'].excludeTools).toEqual(['danger_tool']);
  });

  it('rejects path traversal, invalid URLs, invalid skill frontmatter, and direct symlink mutation', async () => {
    // Path traversal blocked
    await expect(
      manager.saveSkillContent(path.join(tmpHome, 'outside', 'SKILL.md'), '---\nname: x\ndescription: y\n---\n'),
    ).rejects.toThrow(/outside managed/i);

    await expect(
      manager.saveInstructionFile(path.join(tmpHome, 'random.md'), 'nope'),
    ).rejects.toThrow(/unmanaged/i);

    // Invalid URL protocol blocked
    await expect(
      manager.upsertMcpServer('antigravity', {
        name: 'bad-url',
        transport: 'http',
        url: 'javascript:alert(1)',
      }),
    ).rejects.toThrow(/http:\/\/ or https:\/\//i);

    // Invalid YAML frontmatter blocked
    await manager.createSkill({
      targetScopeId: 'global-agents',
      folderName: 'valid-one',
      name: 'valid-one',
      description: 'Initial',
      body: 'Body',
    });
    const skillFile = path.join(tmpHome, '.agents', 'skills', 'valid-one', 'SKILL.md');
    await expect(
      manager.saveSkillContent(skillFile, '---\nname: [unterminated\n---\n'),
    ).rejects.toThrow(/Invalid SKILL\.md/i);

    // Direct symlink mutation blocked by TransactionManager
    const realTarget = path.join(tmpHome, 'real-dir');
    const symSkill = path.join(tmpHome, '.agents', 'skills', 'sym-skill');
    await fs.mkdir(realTarget, { recursive: true });
    await fs.writeFile(
      path.join(realTarget, 'SKILL.md'),
      '---\nname: sym-skill\ndescription: link\n---\n',
    );
    await fs.symlink(realTarget, symSkill, process.platform === 'win32' ? 'junction' : 'dir');
    await expect(manager.moveSkill(symSkill, 'shared-antigravity')).rejects.toThrow(
      /symbolic link|junction/i,
    );

    // Nested subdirectory inside a skill must be rejected by deleteSkill / moveSkill
    const nestedDir = path.join(tmpHome, '.agents', 'skills', 'valid-one', 'assets');
    await fs.mkdir(nestedDir, { recursive: true });
    await expect(manager.deleteSkill(nestedDir)).rejects.toThrow(/direct skill directory/i);
    await expect(manager.moveSkill(nestedDir, 'shared-antigravity')).rejects.toThrow(
      /direct skill directory/i,
    );
  });

  it('maintains case-insensitive Gemini mcp.excluded and mcp.allowed parity across upsert and remove', async () => {
    await fs.mkdir(path.dirname(manager.ctx.paths.geminiSettingsPath), { recursive: true });
    await fs.writeFile(
      manager.ctx.paths.geminiSettingsPath,
      JSON.stringify(
        {
          mcpServers: {
            BlockedSrv: { httpUrl: 'https://blocked.example/mcp' },
          },
          mcp: {
            allowed: ['ExistingSrv'],
            excluded: ['CaseSrv'],
          },
        },
        null,
        2,
      ),
      'utf8',
    );

    // Upsert with enabled: true must remove CaseSrv case-insensitively from excluded AND add to active allowed list
    await manager.upsertMcpServer('gemini', {
      name: 'casesrv',
      transport: 'http',
      url: 'https://case.example/mcp',
      enabled: true,
    });

    let settings = JSON.parse(await fs.readFile(manager.ctx.paths.geminiSettingsPath, 'utf8'));
    expect(settings.mcp.excluded).toBeUndefined();
    expect(settings.mcp.allowed).toEqual(['ExistingSrv', 'casesrv']);

    let snap = await manager.scan();
    const caseSrv = snap.mcpServers.find((m) => m.name === 'casesrv' && m.ecosystem === 'gemini')!;
    const blockedSrv = snap.mcpServers.find(
      (m) => m.name === 'BlockedSrv' && m.ecosystem === 'gemini',
    )!;
    expect(caseSrv.enabled).toBe(true);
    expect(blockedSrv.enabled).toBe(false);

    // Upsert with enabled: false adds to excluded without duplicating different-case entries
    await manager.upsertMcpServer('gemini', {
      name: 'casesrv',
      transport: 'http',
      url: 'https://case.example/mcp',
      enabled: false,
    });
    settings = JSON.parse(await fs.readFile(manager.ctx.paths.geminiSettingsPath, 'utf8'));
    expect(settings.mcp.excluded).toEqual(['casesrv']);

    // Remove server cleans up both mcp.excluded and mcp.allowed case-insensitively
    await manager.removeMcpServer('gemini', 'casesrv');
    settings = JSON.parse(await fs.readFile(manager.ctx.paths.geminiSettingsPath, 'utf8'));
    expect(settings.mcpServers.casesrv).toBeUndefined();
    expect(settings.mcp.excluded).toBeUndefined();
    expect(settings.mcp.allowed).toEqual(['ExistingSrv']);

    // Remove even when case in settings.mcp lists differs; removing last allowed server keeps empty allowlist
    // so BlockedSrv stays blocked instead of silently becoming allowed
    settings.mcp.excluded = ['BLOCKEDSRV'];
    settings.mcp.allowed = ['EXISTINGSERV_NONE', 'ExistingSrv'];
    await fs.writeFile(
      manager.ctx.paths.geminiSettingsPath,
      JSON.stringify(settings, null, 2),
      'utf8',
    );
    await manager.removeMcpServer('gemini', 'existingsrv');
    settings = JSON.parse(await fs.readFile(manager.ctx.paths.geminiSettingsPath, 'utf8'));
    expect(settings.mcp.allowed).toEqual(['EXISTINGSERV_NONE']);

    await manager.removeMcpServer('gemini', 'existingserv_none');
    settings = JSON.parse(await fs.readFile(manager.ctx.paths.geminiSettingsPath, 'utf8'));
    expect(settings.mcp.allowed).toEqual([]);
    snap = await manager.scan();
    expect(
      snap.mcpServers.find((m) => m.name === 'BlockedSrv' && m.ecosystem === 'gemini')?.enabled,
    ).toBe(false);

    // Adding a brand-new Gemini server with enabled omitted defaults to enabled (added to active mcp.allowed)
    await manager.upsertMcpServer('gemini', {
      name: 'default-enabled-srv',
      transport: 'http',
      url: 'https://default-enabled.example/mcp',
    });
    settings = JSON.parse(await fs.readFile(manager.ctx.paths.geminiSettingsPath, 'utf8'));
    expect(settings.mcp.allowed).toEqual(['default-enabled-srv']);
    snap = await manager.scan();
    expect(
      snap.mcpServers.find((m) => m.name === 'default-enabled-srv' && m.ecosystem === 'gemini')
        ?.enabled,
    ).toBe(true);

    // Editing an existing disabled server with enabled omitted preserves its disabled state
    await manager.upsertMcpServer('gemini', {
      name: 'BlockedSrv',
      transport: 'http',
      url: 'https://blocked-v2.example/mcp',
    });
    snap = await manager.scan();
    expect(
      snap.mcpServers.find((m) => m.name === 'BlockedSrv' && m.ecosystem === 'gemini')?.enabled,
    ).toBe(false);
  });

  it('supports out-of-order rollback of vaulted skills without orphaning other vaulted skills and preserves legacy vault compatibility', async () => {
    await manager.createSkill({
      targetScopeId: 'global-agents',
      folderName: 'skill-a',
      name: 'skill-a',
      description: 'First vaulted skill',
      body: '# Skill A\n',
    });
    await manager.createSkill({
      targetScopeId: 'shared-antigravity',
      folderName: 'skill-b',
      name: 'skill-b',
      description: 'Second vaulted skill',
      body: '# Skill B\n',
    });

    // Also seed a legacy vault-manifest.json entry to verify backward compatibility
    const legacyVaultId = 'legacy-skill-001';
    const legacyVaultDir = path.join(manager.ctx.paths.managerDisabledSkillsDir, legacyVaultId);
    const legacyOriginalDir = path.join(manager.ctx.paths.agentsSkillsDir, 'legacy-skill');
    await fs.mkdir(legacyVaultDir, { recursive: true });
    await fs.writeFile(
      path.join(legacyVaultDir, 'SKILL.md'),
      '---\nname: legacy-skill\ndescription: Legacy vaulted entry\n---\nLegacy body\n',
      'utf8',
    );
    await fs.mkdir(path.dirname(manager.ctx.paths.managerVaultManifestPath), { recursive: true });
    await fs.writeFile(
      manager.ctx.paths.managerVaultManifestPath,
      JSON.stringify(
        {
          version: 1,
          skills: [
            {
              vaultId: legacyVaultId,
              name: 'legacy-skill',
              folderName: 'legacy-skill',
              originalScopeId: 'global-agents',
              originalDirPath: legacyOriginalDir,
              vaultDirPath: legacyVaultDir,
              disabledAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        },
        null,
        2,
      ),
      'utf8',
    );

    let snap = await manager.scan();
    const skillA = snap.skills.find((s) => s.name === 'skill-a')!;
    const skillB = snap.skills.find((s) => s.name === 'skill-b')!;

    // Disable A, then disable B
    const disableA = await manager.disableSkillGlobally(skillA.dirPath, skillA.scopeId);
    const disableB = await manager.disableSkillGlobally(skillB.dirPath, skillB.scopeId);
    expect(disableA.transactionId).toBeTruthy();
    expect(disableB.transactionId).toBeTruthy();

    snap = await manager.scan();
    expect(snap.skills.find((s) => s.name === 'skill-a')?.globallyDisabled).toBe(true);
    expect(snap.skills.find((s) => s.name === 'skill-b')?.globallyDisabled).toBe(true);
    expect(snap.skills.find((s) => s.name === 'legacy-skill')?.globallyDisabled).toBe(true);

    // Out-of-order rollback of A: A must be restored while B and legacy-skill remain vaulted & tracked
    const rollbackA = await manager.rollbackTransaction(disableA.transactionId!);

    snap = await manager.scan();
    const restoredA = snap.skills.find((s) => s.name === 'skill-a')!;
    const stillVaultedB = snap.skills.find((s) => s.name === 'skill-b')!;
    const stillVaultedLegacy = snap.skills.find((s) => s.name === 'legacy-skill')!;

    expect(restoredA.globallyDisabled).toBe(false);
    expect(restoredA.scopeId).toBe('global-agents');
    expect(stillVaultedB).toBeDefined();
    expect(stillVaultedB.globallyDisabled).toBe(true);
    expect(stillVaultedLegacy).toBeDefined();
    expect(stillVaultedLegacy.globallyDisabled).toBe(true);

    // Rolling back the rollback of A re-vaults A while still keeping B and legacy-skill intact
    expect(rollbackA.transactionId).toBeTruthy();
    await manager.rollbackTransaction(rollbackA.transactionId!);
    snap = await manager.scan();
    const reVaultedA = snap.skills.find((s) => s.name === 'skill-a')!;
    expect(reVaultedA.globallyDisabled).toBe(true);
    expect(snap.skills.find((s) => s.name === 'skill-b')?.globallyDisabled).toBe(true);

    // Deleting a vaulted skill WITHOUT explicitly passing vaultId still cleans up its .meta.json sidecar
    const aVaultId = reVaultedA.id.replace(/^vault:/, '');
    const aMetaPath = path.join(manager.ctx.paths.managerDisabledSkillsDir, `${aVaultId}.meta.json`);
    const deleteA = await manager.deleteSkill(reVaultedA.dirPath);
    await expect(fs.access(aMetaPath)).rejects.toThrow();
    snap = await manager.scan();
    expect(snap.skills.find((s) => s.name === 'skill-a')).toBeUndefined();

    // Rolling back the delete restores both skill-a directory and its sidecar metadata
    await manager.rollbackTransaction(deleteA.transactionId!);
    await expect(fs.access(aMetaPath)).resolves.toBeUndefined();
    snap = await manager.scan();
    expect(snap.skills.find((s) => s.name === 'skill-a')?.globallyDisabled).toBe(true);

    // Re-enabling B and legacy-skill from vault must both succeed cleanly
    await manager.enableSkillFromVault(stillVaultedB.id.replace(/^vault:/, ''));
    await manager.enableSkillFromVault(legacyVaultId);

    snap = await manager.scan();
    expect(snap.skills.find((s) => s.name === 'skill-b')?.globallyDisabled).toBe(false);
    expect(snap.skills.find((s) => s.name === 'skill-b')?.scopeId).toBe('shared-antigravity');
    expect(snap.skills.find((s) => s.name === 'legacy-skill')?.globallyDisabled).toBe(false);
    expect(snap.skills.find((s) => s.name === 'legacy-skill')?.scopeId).toBe('global-agents');
  });
});
