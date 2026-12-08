import type { EnvironmentContext } from '../env';
import type { AppId, SkillScopeId, ToolStatus } from '../types';

export interface ToolAdapter {
  readonly id: AppId;
  readonly name: string;
  readonly shortName: string;
  readonly vendor: string;

  /**
   * Ordered skill scopes discovered by this tool, from HIGHEST precedence to LOWEST precedence.
   */
  getSkillScopePrecedence(): SkillScopeId[];

  /**
   * Returns true if this tool loads MCP configs from the given ecosystem.
   */
  supportsMcpEcosystem(ecosystem: 'antigravity' | 'gemini' | 'legacy-antigravity-ide'): boolean;

  /**
   * Directory holding cached MCP tool schemas for this tool, if applicable.
   */
  getMcpCacheDir(ctx: EnvironmentContext): string | undefined;

  /**
   * Built-in skill directory for this tool, if present on disk.
   */
  getBuiltinSkillsDir(ctx: EnvironmentContext): string | undefined;

  /**
   * Detects installation, binary version, and runtime notes on the current machine.
   */
  detectStatus(ctx: EnvironmentContext): Promise<ToolStatus>;
}
