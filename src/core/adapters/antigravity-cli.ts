import type { EnvironmentContext } from '../env';
import { pathExists } from '../env';
import type { SkillScopeId, ToolStatus } from '../types';
import type { ToolAdapter } from './base';

export class AntigravityCliAdapter implements ToolAdapter {
  readonly id = 'antigravity-cli' as const;
  readonly name = 'Antigravity CLI';
  readonly shortName = 'Antigravity CLI';
  readonly vendor = 'Google';

  getSkillScopePrecedence(): SkillScopeId[] {
    return [
      'app-antigravity-cli',
      'shared-gemini-cli',
      'shared-antigravity',
      'plugin-antigravity',
      'global-agents',
      'builtin',
    ];
  }

  supportsMcpEcosystem(ecosystem: 'antigravity' | 'gemini' | 'legacy-antigravity-ide'): boolean {
    return ecosystem === 'antigravity';
  }

  getMcpCacheDir(ctx: EnvironmentContext): string {
    return ctx.paths.antigravityCliMcpCacheDir;
  }

  getBuiltinSkillsDir(ctx: EnvironmentContext): string {
    return ctx.paths.antigravityCliBuiltinSkillsDir;
  }

  async detectStatus(ctx: EnvironmentContext): Promise<ToolStatus> {
    const appDataDir = ctx.paths.antigravityCliDataDir;
    const appDataDirExists = await pathExists(appDataDir);
    const probed = await ctx.probeBinary(['agy']);

    const notes: string[] = [
      'Interactive TUI loads ~/.gemini/antigravity-cli/skills/ and ~/.gemini/skills/ above ~/.gemini/config/skills/.',
      'Caveat: under `agy remote-control serve`, ~/.gemini/antigravity-cli/skills/ is not loaded.',
    ];

    return {
      id: this.id,
      name: this.name,
      shortName: this.shortName,
      vendor: this.vendor,
      installed: Boolean(probed.path) || appDataDirExists,
      version: probed.version,
      binaryPath: probed.path,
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
