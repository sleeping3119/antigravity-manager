import path from 'node:path';
import type { EnvironmentContext } from '../env';
import { pathExists } from '../env';
import type { SkillScopeId, ToolStatus } from '../types';
import type { ToolAdapter } from './base';

export class AntigravityAppAdapter implements ToolAdapter {
  readonly id = 'antigravity-app' as const;
  readonly name = 'Google Antigravity';
  readonly shortName = 'Antigravity App';
  readonly vendor = 'Google';

  getSkillScopePrecedence(): SkillScopeId[] {
    return ['shared-antigravity', 'plugin-antigravity', 'global-agents', 'builtin'];
  }

  supportsMcpEcosystem(ecosystem: 'antigravity' | 'gemini' | 'legacy-antigravity-ide'): boolean {
    return ecosystem === 'antigravity';
  }

  getMcpCacheDir(ctx: EnvironmentContext): string {
    return ctx.paths.antigravityAppMcpCacheDir;
  }

  getBuiltinSkillsDir(ctx: EnvironmentContext): string {
    return ctx.paths.antigravityAppBuiltinSkillsDir;
  }

  async detectStatus(ctx: EnvironmentContext): Promise<ToolStatus> {
    const appDataDir = ctx.paths.antigravityAppDataDir;
    const appDataDirExists = await pathExists(appDataDir);

    // Cross-platform detection of native Antigravity desktop binary
    const binaryCandidates: string[] = [];
    if (ctx.platform === 'win32') {
      if (ctx.env.LOCALAPPDATA) {
        binaryCandidates.push(
          path.join(ctx.env.LOCALAPPDATA, 'Programs', 'Antigravity', 'Antigravity.exe'),
          path.join(ctx.env.LOCALAPPDATA, 'Antigravity', 'Antigravity.exe'),
        );
      }
      if (ctx.env.ProgramFiles) {
        binaryCandidates.push(path.join(ctx.env.ProgramFiles, 'Antigravity', 'Antigravity.exe'));
      }
    } else if (ctx.platform === 'darwin') {
      binaryCandidates.push(
        '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
        path.join(ctx.homeDir, 'Applications', 'Antigravity.app', 'Contents', 'MacOS', 'Antigravity'),
      );
    } else {
      binaryCandidates.push(
        '/usr/bin/antigravity',
        '/usr/local/bin/antigravity',
        path.join(ctx.homeDir, '.local', 'bin', 'antigravity'),
      );
    }

    let binaryPath: string | undefined;
    for (const cand of binaryCandidates) {
      if (await pathExists(cand)) {
        binaryPath = cand;
        break;
      }
    }

    const notes: string[] = [
      'Reads shared Antigravity config (~/.gemini/config/) and global ~/.agents/skills/ + ~/.gemini/GEMINI.md.',
      'Does not load ~/.gemini/skills/, ~/.gemini/antigravity-cli/skills/, or Gemini CLI extensions.',
    ];
    if (!binaryPath && appDataDirExists) {
      notes.push(
        'Native desktop binary not found in standard install paths; ~/.gemini/antigravity/ data directory is active (also used by Antigravity IDE v2.9+ via agy --hub).',
      );
    }

    return {
      id: this.id,
      name: this.name,
      shortName: this.shortName,
      vendor: this.vendor,
      installed: Boolean(binaryPath),
      binaryPath,
      appDataDir,
      appDataDirExists,
      notes,
      capabilities: {
        skills: true,
        nativeSkillDisable: false,
        mcp: true,
        mcpSchemaCache: true,
        instructions: true,
        rules: true,
        pluginsOrExtensions: true,
      },
    };
  }
}
