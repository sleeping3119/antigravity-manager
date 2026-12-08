import { contextBridge, ipcRenderer } from 'electron';
import type {
  EnvironmentSnapshot,
  McpServerUpsertInput,
  MutationResult,
  RuleTrigger,
  SkillScopeId,
  TransactionRecord,
} from '../core';

export interface EnvManagerBridge {
  scan(): Promise<EnvironmentSnapshot>;
  listTransactions(): Promise<TransactionRecord[]>;
  rollbackTransaction(txId: string): Promise<MutationResult>;
  moveSkill(
    skillDirPath: string,
    targetScopeId: SkillScopeId,
    overwrite?: boolean,
  ): Promise<MutationResult>;
  disableSkillGlobally(
    skillDirPath: string,
    originalScopeId: SkillScopeId,
  ): Promise<MutationResult>;
  enableSkillFromVault(vaultId: string): Promise<MutationResult>;
  setGeminiSkillDisabled(skillName: string, disabled: boolean): Promise<MutationResult>;
  saveSkillContent(skillFilePath: string, rawMarkdown: string): Promise<MutationResult>;
  createSkill(input: {
    targetScopeId: SkillScopeId;
    folderName: string;
    name: string;
    description: string;
    body: string;
  }): Promise<MutationResult>;
  deleteSkill(skillDirPath: string, vaultId?: string): Promise<MutationResult>;
  saveInstructionFile(filePath: string, content: string): Promise<MutationResult>;
  createAntigravityRule(input: {
    fileName: string;
    trigger: RuleTrigger;
    description?: string;
    globPattern?: string;
    body: string;
  }): Promise<MutationResult>;
  deleteAntigravityRule(filePath: string): Promise<MutationResult>;
  setGeminiLoadAgentsMd(enabled: boolean): Promise<MutationResult>;
  setMcpServerEnabled(
    ecosystem: 'antigravity' | 'gemini',
    serverName: string,
    enabled: boolean,
  ): Promise<MutationResult>;
  upsertMcpServer(
    ecosystem: 'antigravity' | 'gemini',
    input: McpServerUpsertInput,
  ): Promise<MutationResult>;
  removeMcpServer(
    ecosystem: 'antigravity' | 'gemini',
    serverName: string,
  ): Promise<MutationResult>;
  copyMcpServerAcrossEcosystems(
    fromEcosystem: 'antigravity' | 'gemini',
    serverName: string,
    targetName?: string,
  ): Promise<MutationResult>;
  setPluginOrExtensionEnabled(
    ecosystem: 'antigravity-plugin' | 'gemini-extension',
    name: string,
    enabled: boolean,
  ): Promise<MutationResult>;
  revealInFolder(targetPath: string): Promise<void>;
}

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const res = (await ipcRenderer.invoke(channel, ...args)) as
    | { ok: true; data: T }
    | { ok: false; error: string };
  if (!res.ok) {
    throw new Error(res.error || 'Operation failed');
  }
  return res.data;
}

const bridge: EnvManagerBridge = {
  scan: () => invoke('env:scan'),
  listTransactions: () => invoke('env:listTransactions'),
  rollbackTransaction: (txId) => invoke('env:rollbackTransaction', txId),
  moveSkill: (skillDirPath, targetScopeId, overwrite) =>
    invoke('env:moveSkill', skillDirPath, targetScopeId, overwrite),
  disableSkillGlobally: (skillDirPath, originalScopeId) =>
    invoke('env:disableSkillGlobally', skillDirPath, originalScopeId),
  enableSkillFromVault: (vaultId) => invoke('env:enableSkillFromVault', vaultId),
  setGeminiSkillDisabled: (skillName, disabled) =>
    invoke('env:setGeminiSkillDisabled', skillName, disabled),
  saveSkillContent: (skillFilePath, rawMarkdown) =>
    invoke('env:saveSkillContent', skillFilePath, rawMarkdown),
  createSkill: (input) => invoke('env:createSkill', input),
  deleteSkill: (skillDirPath, vaultId) => invoke('env:deleteSkill', skillDirPath, vaultId),
  saveInstructionFile: (filePath, content) =>
    invoke('env:saveInstructionFile', filePath, content),
  createAntigravityRule: (input) => invoke('env:createAntigravityRule', input),
  deleteAntigravityRule: (filePath) => invoke('env:deleteAntigravityRule', filePath),
  setGeminiLoadAgentsMd: (enabled) => invoke('env:setGeminiLoadAgentsMd', enabled),
  setMcpServerEnabled: (ecosystem, serverName, enabled) =>
    invoke('env:setMcpServerEnabled', ecosystem, serverName, enabled),
  upsertMcpServer: (ecosystem, input) => invoke('env:upsertMcpServer', ecosystem, input),
  removeMcpServer: (ecosystem, serverName) => invoke('env:removeMcpServer', ecosystem, serverName),
  copyMcpServerAcrossEcosystems: (fromEcosystem, serverName, targetName) =>
    invoke('env:copyMcpServerAcrossEcosystems', fromEcosystem, serverName, targetName),
  setPluginOrExtensionEnabled: (ecosystem, name, enabled) =>
    invoke('env:setPluginOrExtensionEnabled', ecosystem, name, enabled),
  revealInFolder: (targetPath) => invoke('env:revealInFolder', targetPath),
};

contextBridge.exposeInMainWorld('envManager', bridge);
