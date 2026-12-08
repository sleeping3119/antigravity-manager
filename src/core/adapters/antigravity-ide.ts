import path from 'node:path';
import type { EnvironmentContext } from '../env';
import { pathExists } from '../env';
import type { SkillScopeId, ToolStatus } from '../types';
import type { ToolAdapter } from './base';

export class AntigravityIdeAdapter implements ToolAdapter {
  readonly id = 'antigravity-ide' as const;
  readonly name = 'Antigravity IDE';
  readonly shortName = 'Antigravity IDE';
  readonly vendor = 'Google';

  getSkillScopePrecedence(): SkillScopeId[] {
    return [
      'shared-antigravity',
      'plugin-antigravity',
      'legacy-antigravity',
      'global-agents',
      'builtin',
    ];
  }

  supportsMcpEcosystem(ecosystem: 'antigravity' | 'gemini' | 'legacy-antigravity-ide'): boolean {
    return ecosystem === 'antigravity';
  }

  getMcpCacheDir(ctx: EnvironmentContext): string {
    // Verified: Antigravity IDE v2.9+ spawns `agy --hub --app_data_dir=antigravity`
    return ctx.paths.antigravityAppMcpCacheDir;
  }

  getBuiltinSkillsDir(ctx: EnvironmentContext): string {
    return ctx.paths.antigravityAppBuiltinSkillsDir;
  }

  async detectStatus(ctx: EnvironmentContext): Promise<ToolStatus> {
    const appDataDir = ctx.paths.antigravityAppDataDir;
    const appDataDirExists = await pathExists(appDataDir);
    const legacyDirExists = await pathExists(ctx.paths.antigravityIdeLegacyDir);

    const binaryCandidates: string[] = [];
    if (ctx.platform === 'win32') {
      if (ctx.env.LOCALAPPDATA) {
        binaryCandidates.push(
          path.join(ctx.env.LOCALAPPDATA, 'Programs', 'Antigravity IDE', 'Antigravity IDE.exe'),
        );
      }
      if (ctx.env.ProgramFiles) {
        binaryCandidates.push(
          path.join(ctx.env.ProgramFiles, 'Antigravity IDE', 'Antigravity IDE.exe'),
        );
      }
    } else if (ctx.platform === 'darwin') {
      binaryCandidates.push(
        '/Applications/Antigravity IDE.app/Contents/MacOS/Antigravity IDE',
        path.join(
          ctx.homeDir,
          'Applications',
          'Antigravity IDE.app',
          'Contents',
          'MacOS',
          'Antigravity IDE',
        ),
      );
    } else {
      binaryCandidates.push(
        '/usr/bin/antigravity-ide',
        '/usr/local/bin/antigravity-ide',
        path.join(ctx.homeDir, '.local', 'bin', 'antigravity-ide'),
      );
    }

    let binaryPath: string | undefined;
    for (const cand of binaryCandidates) {
      if (await pathExists(cand)) {
        binaryPath = cand;
        break;
      }
    }
    if (!binaryPath) {
      const probed = await ctx.probeBinary(['antigravity-ide', 'Antigravity IDE']);
      binaryPath = probed.path;
    }

    const notes: string[] = [
      'IDE v2.9+ spawns agy --hub --app_data_dir=antigravity and reads ~/.gemini/config/mcp_config.json.',
    ];
    if (legacyDirExists) {
      notes.push(
        'Legacy ~/.gemini/antigravity-ide/ directory exists on disk; modern IDE v2.9+ ignores its mcp_config.json and plugins/.',
      );
    }

    return {
      id: this.id,
      name: this.name,
      shortName: this.shortName,
      vendor: this.vendor,
      installed: Boolean(binaryPath) || legacyDirExists,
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
