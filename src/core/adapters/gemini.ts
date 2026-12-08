import type { EnvironmentContext } from '../env';
import { pathExists } from '../env';
import type { SkillScopeId, ToolStatus } from '../types';
import type { ToolAdapter } from './base';

export class GeminiAdapter implements ToolAdapter {
  readonly id = 'gemini' as const;
  readonly name = 'Gemini (CLI & Code Assist)';
  readonly shortName = 'Gemini';
  readonly vendor = 'Google';

  getSkillScopePrecedence(): SkillScopeId[] {
    // Verified in Gemini CLI bundle: ~/.agents/skills/ wins over ~/.gemini/skills/
    return ['global-agents', 'shared-gemini-cli', 'extension-gemini', 'builtin'];
  }

  supportsMcpEcosystem(ecosystem: 'antigravity' | 'gemini' | 'legacy-antigravity-ide'): boolean {
    return ecosystem === 'gemini';
  }

  getMcpCacheDir(_ctx: EnvironmentContext): string | undefined {
    // Gemini CLI discovers MCP tools at runtime without a persistent schema cache directory
    return undefined;
  }

  getBuiltinSkillsDir(_ctx: EnvironmentContext): string | undefined {
    return undefined;
  }

  async detectStatus(ctx: EnvironmentContext): Promise<ToolStatus> {
    const appDataDir = ctx.paths.geminiDir;
    const appDataDirExists = await pathExists(appDataDir);
    const settingsExists = await pathExists(ctx.paths.geminiSettingsPath);
    const probed = await ctx.probeBinary(['gemini']);

    const notes: string[] = [
      'Loads ~/.agents/skills/, ~/.gemini/skills/, ~/.gemini/extensions/, ~/.gemini/settings.json, and ~/.gemini/GEMINI.md.',
      'Does NOT read ~/.gemini/config/ (Antigravity-only) or ~/.gemini/AGENTS.md unless configured via settings.json context.fileName.',
    ];

    return {
      id: this.id,
      name: this.name,
      shortName: this.shortName,
      vendor: this.vendor,
      installed: Boolean(probed.path) || settingsExists,
      version: probed.version,
      binaryPath: probed.path,
      appDataDir,
      appDataDirExists,
      notes,
      capabilities: {
        skills: true,
        nativeSkillDisable: true,
        mcp: true,
        mcpSchemaCache: false,
        instructions: true,
        rules: false,
        pluginsOrExtensions: true,
      },
    };
  }
}
