import { createDefaultRegistry, type AdapterRegistry } from './adapters/registry';
import { discoverEnvironment } from './discovery';
import { createEnvironmentContext, type EnvironmentContext } from './env';
import { EnvironmentOperations, type McpServerUpsertInput } from './operations';
import { TransactionManager } from './transactions';
import type {
  EnvironmentSnapshot,
  MutationResult,
  RuleTrigger,
  SkillScopeId,
  TransactionRecord,
} from './types';

export * from './types';
export * from './env';
export * from './tokenizer';
export * from './frontmatter';
export * from './transactions';
export * from './vault';
export * from './gemini-enablement';
export * from './adapters/base';
export * from './adapters/registry';
export * from './discovery';
export * from './operations';

export class EnvironmentManager {
  readonly ctx: EnvironmentContext;
  readonly registry: AdapterRegistry;
  readonly transactions: TransactionManager;
  readonly ops: EnvironmentOperations;

  constructor(options?: {
    ctx?: EnvironmentContext;
    registry?: AdapterRegistry;
  }) {
    this.ctx = options?.ctx ?? createEnvironmentContext();
    this.registry = options?.registry ?? createDefaultRegistry();
    this.transactions = new TransactionManager(this.ctx);
    this.ops = new EnvironmentOperations(this.ctx, this.transactions);
  }

  async scan(): Promise<EnvironmentSnapshot> {
    return discoverEnvironment(this.ctx, this.registry);
  }

  async listTransactions(): Promise<TransactionRecord[]> {
    return this.transactions.listTransactions();
  }

  async rollbackTransaction(txId: string): Promise<MutationResult> {
    const rollbackTx = await this.transactions.rollback(txId);
    return {
      ok: true,
      transactionId: rollbackTx.id,
      message: `Rolled back transaction ${txId}.`,
    };
  }

  async moveSkill(
    skillDirPath: string,
    targetScopeId: SkillScopeId,
    overwrite?: boolean,
  ): Promise<MutationResult> {
    return this.ops.moveSkill(skillDirPath, targetScopeId, { overwrite });
  }

  async disableSkillGlobally(
    skillDirPath: string,
    originalScopeId: SkillScopeId,
  ): Promise<MutationResult> {
    return this.ops.disableSkillGlobally(skillDirPath, originalScopeId);
  }

  async enableSkillFromVault(vaultId: string): Promise<MutationResult> {
    return this.ops.enableSkillFromVault(vaultId);
  }

  async setGeminiSkillDisabled(skillName: string, disabled: boolean): Promise<MutationResult> {
    return this.ops.setGeminiSkillDisabled(skillName, disabled);
  }

  async saveSkillContent(skillFilePath: string, rawMarkdown: string): Promise<MutationResult> {
    return this.ops.saveSkillContent(skillFilePath, rawMarkdown);
  }

  async createSkill(input: {
    targetScopeId: SkillScopeId;
    folderName: string;
    name: string;
    description: string;
    body: string;
  }): Promise<MutationResult> {
    return this.ops.createSkill(input);
  }

  async deleteSkill(skillDirPath: string, vaultId?: string): Promise<MutationResult> {
    return this.ops.deleteSkill(skillDirPath, vaultId);
  }

  async saveInstructionFile(filePath: string, content: string): Promise<MutationResult> {
    return this.ops.saveInstructionFile(filePath, content);
  }

  async createAntigravityRule(input: {
    fileName: string;
    trigger: RuleTrigger;
    description?: string;
    globPattern?: string;
    body: string;
  }): Promise<MutationResult> {
    return this.ops.createAntigravityRule(input);
  }

  async deleteAntigravityRule(filePath: string): Promise<MutationResult> {
    return this.ops.deleteAntigravityRule(filePath);
  }

  async setGeminiLoadAgentsMd(enabled: boolean): Promise<MutationResult> {
    return this.ops.setGeminiLoadAgentsMd(enabled);
  }

  async setMcpServerEnabled(
    ecosystem: 'antigravity' | 'gemini',
    serverName: string,
    enabled: boolean,
  ): Promise<MutationResult> {
    return this.ops.setMcpServerEnabled(ecosystem, serverName, enabled);
  }

  async upsertMcpServer(
    ecosystem: 'antigravity' | 'gemini',
    input: McpServerUpsertInput,
  ): Promise<MutationResult> {
    return this.ops.upsertMcpServer(ecosystem, input);
  }

  async removeMcpServer(
    ecosystem: 'antigravity' | 'gemini',
    serverName: string,
  ): Promise<MutationResult> {
    return this.ops.removeMcpServer(ecosystem, serverName);
  }

  async copyMcpServerAcrossEcosystems(
    fromEcosystem: 'antigravity' | 'gemini',
    serverName: string,
    targetName?: string,
  ): Promise<MutationResult> {
    return this.ops.copyMcpServerAcrossEcosystems(fromEcosystem, serverName, targetName);
  }

  async setPluginOrExtensionEnabled(
    ecosystem: 'antigravity-plugin' | 'gemini-extension',
    name: string,
    enabled: boolean,
  ): Promise<MutationResult> {
    return this.ops.setPluginOrExtensionEnabled(ecosystem, name, enabled);
  }
}
