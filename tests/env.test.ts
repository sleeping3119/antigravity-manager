import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildEnvironmentPaths,
  createEnvironmentContext,
  findBinaryInPath,
  inspectPathLink,
  isPathInside,
  resolveGeminiSystemConfigDir,
} from '../src/core/env';
import { createDefaultRegistry, EnvironmentManager } from '../src/core';

describe('Cross-platform environment path resolution', () => {
  it('resolves Gemini system config directory per OS', () => {
    expect(resolveGeminiSystemConfigDir('win32', { ProgramData: 'C:\\ProgramData' })).toBe(
      path.join('C:\\ProgramData', 'gemini-cli'),
    );
    expect(resolveGeminiSystemConfigDir('darwin', {})).toBe('/Library/Application Support/GeminiCli');
    expect(resolveGeminiSystemConfigDir('linux', {})).toBe('/etc/gemini-cli');
  });

  it('honors GEMINI_CLI_SYSTEM_SETTINGS_PATH and AI_ENV_MANAGER_DATA_DIR overrides', () => {
    const paths = buildEnvironmentPaths('/home/alice', 'linux', {
      GEMINI_CLI_SYSTEM_SETTINGS_PATH: '/custom/sys/settings.json',
      AI_ENV_MANAGER_DATA_DIR: '/var/tmp/mgr-data',
    });
    expect(paths.geminiSystemSettingsPath).toBe('/custom/sys/settings.json');
    expect(paths.managerDataDir).toBe('/var/tmp/mgr-data');
    expect(paths.agentsSkillsDir).toBe(path.join('/home/alice', '.agents', 'skills'));
    expect(paths.antigravityMcpConfigPath).toBe(
      path.join('/home/alice', '.gemini', 'config', 'mcp_config.json'),
    );
  });

  it('guards against path traversal with isPathInside', () => {
    const root = path.resolve('/tmp/managed-root');
    expect(isPathInside(root, path.join(root, 'skill-a', 'SKILL.md'), 'linux')).toBe(true);
    expect(isPathInside(root, root, 'linux')).toBe(false);
    expect(isPathInside(root, path.join(root, '..', 'outside', 'SKILL.md'), 'linux')).toBe(false);
  });

  it('detects symlinks / junctions safely via inspectPathLink', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-env-link-'));
    try {
      const targetDir = path.join(tmp, 'real-skills');
      const linkDir = path.join(tmp, 'linked-skills');
      await fs.mkdir(targetDir, { recursive: true });
      await fs.symlink(targetDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir');

      const realInfo = await inspectPathLink(targetDir);
      expect(realInfo.exists).toBe(true);
      expect(realInfo.isSymlinkOrJunction).toBe(false);

      const linkInfo = await inspectPathLink(linkDir);
      expect(linkInfo.exists).toBe(true);
      expect(linkInfo.isSymlinkOrJunction).toBe(true);
      expect(linkInfo.resolvedTarget?.toLowerCase()).toBe(
        (await fs.realpath(targetDir)).toLowerCase(),
      );

      const missingInfo = await inspectPathLink(path.join(tmp, 'does-not-exist'));
      expect(missingInfo.exists).toBe(false);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('does not falsely flag normal leaf directories inside a symlinked ancestor directory (macOS/Linux)', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-env-ancestor-link-'));
    try {
      const realAncestor = path.join(tmp, 'private-var');
      const linkedAncestor = path.join(tmp, 'var');
      const leafDir = path.join(realAncestor, 'home', '.agents', 'skills', 'demo-skill');
      const leafSymlinkTarget = path.join(tmp, 'external-skill');
      const leafSymlink = path.join(realAncestor, 'home', '.agents', 'skills', 'linked-skill');

      await fs.mkdir(leafDir, { recursive: true });
      await fs.mkdir(leafSymlinkTarget, { recursive: true });
      const linkType = process.platform === 'win32' ? 'junction' : 'dir';
      await fs.symlink(realAncestor, linkedAncestor, linkType);
      await fs.symlink(leafSymlinkTarget, leafSymlink, linkType);

      const leafViaLinkedAncestor = path.join(
        linkedAncestor,
        'home',
        '.agents',
        'skills',
        'demo-skill',
      );
      const leafLinkViaLinkedAncestor = path.join(
        linkedAncestor,
        'home',
        '.agents',
        'skills',
        'linked-skill',
      );

      for (const plat of ['win32', 'darwin', 'linux'] as const) {
        const normalInfo = await inspectPathLink(leafViaLinkedAncestor, plat);
        expect(normalInfo.exists).toBe(true);
        expect(normalInfo.isSymlinkOrJunction).toBe(false);

        const symInfo = await inspectPathLink(leafLinkViaLinkedAncestor, plat);
        expect(symInfo.exists).toBe(true);
        expect(symInfo.isSymlinkOrJunction).toBe(true);
      }

      // On case-insensitive filesystems (macOS APFS / Windows), passing a non-canonical case path
      // with platform='darwin' must NOT falsely report isSymlinkOrJunction=true.
      if (process.platform === 'win32' || process.platform === 'darwin') {
        const mixedCaseDir = path.join(realAncestor, 'home', '.agents', 'skills', 'MixedCaseSkill');
        await fs.mkdir(mixedCaseDir, { recursive: true });
        const lowerCaseQuery = path.join(
          linkedAncestor,
          'home',
          '.agents',
          'skills',
          'mixedcaseskill',
        );
        const apfsInfo = await inspectPathLink(lowerCaseQuery, 'darwin');
        expect(apfsInfo.exists).toBe(true);
        expect(apfsInfo.isSymlinkOrJunction).toBe(false);
      }

      // End-to-end discovery & move under a symlinked ancestor homeDir (like macOS /var -> /private/var)
      await fs.writeFile(
        path.join(leafDir, 'SKILL.md'),
        '---\nname: demo-skill\ndescription: Normal skill under symlinked ancestor\n---\nBody\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(leafSymlinkTarget, 'SKILL.md'),
        '---\nname: linked-skill\ndescription: Direct symlink skill\n---\nBody\n',
        'utf8',
      );
      const linkedHome = path.join(linkedAncestor, 'home');
      const mgr = new EnvironmentManager({
        ctx: createEnvironmentContext({
          homeDir: linkedHome,
          platform: 'darwin',
          env: {},
          skipBinaryProbe: true,
        }),
        registry: createDefaultRegistry(),
      });
      const snap = await mgr.scan();
      const normalSkill = snap.skills.find((s) => s.name === 'demo-skill')!;
      const symSkill = snap.skills.find((s) => s.name === 'linked-skill')!;
      expect(normalSkill.writable).toBe(true);
      expect(normalSkill.movable).toBe(true);
      expect(symSkill.writable).toBe(false);
      expect(symSkill.movable).toBe(false);

      const moveRes = await mgr.moveSkill(normalSkill.dirPath, 'shared-antigravity');
      expect(moveRes.ok).toBe(true);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('resolves binaries from quoted PATH entries and falls back to .PS1 on Windows', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-env-path-'));
    try {
      const binDir = path.join(tmp, 'dir with spaces');
      await fs.mkdir(binDir, { recursive: true });
      const ps1 = path.join(binDir, 'demo-tool.ps1');
      await fs.writeFile(ps1, 'echo ok', 'utf8');

      const found = await findBinaryInPath(['demo-tool'], 'win32', {
        PATH: `"${binDir}"`,
        PATHEXT: '.EXE;.CMD',
      });
      expect(found?.toLowerCase()).toBe(ps1.toLowerCase());
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
