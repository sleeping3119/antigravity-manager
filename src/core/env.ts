import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { PathLinkInfo, PlatformId } from './types';

const execFileAsync = promisify(execFile);

export interface CommandResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  code: number;
}

export type CommandRunner = (
  cmd: string,
  args: string[],
  timeoutMs?: number,
) => Promise<CommandResult>;

export interface EnvironmentPaths {
  homeDir: string;
  geminiDir: string;
  agentsSkillsDir: string;
  geminiSkillsDir: string;
  geminiSettingsPath: string;
  geminiGlobalMdPath: string;
  geminiAgentsMdPath: string;
  geminiExtensionsDir: string;
  geminiExtensionEnablementPath: string;
  geminiSystemConfigDir: string;
  geminiSystemSettingsPath: string;
  geminiSystemDefaultsPath: string;
  antigravityConfigDir: string;
  antigravityConfigJsonPath: string;
  antigravityMcpConfigPath: string;
  antigravitySkillsDir: string;
  antigravityPluginsDir: string;
  antigravityRulesDir: string;
  antigravityConfigAgentsMdPath: string;
  antigravityConfigGeminiMdPath: string;
  antigravityAppDataDir: string;
  antigravityAppMcpCacheDir: string;
  antigravityAppLegacySkillsDir: string;
  antigravityAppBuiltinSkillsDir: string;
  antigravityCliDataDir: string;
  antigravityCliSkillsDir: string;
  antigravityCliMcpCacheDir: string;
  antigravityCliBuiltinSkillsDir: string;
  antigravityIdeLegacyDir: string;
  antigravityIdeLegacyMcpPath: string;
  antigravityIdeLegacyPluginsDir: string;
  antigravityIdeLegacySkillsDir: string;
  managerDataDir: string;
  managerBackupsDir: string;
  managerDisabledSkillsDir: string;
  managerVaultManifestPath: string;
}

export interface EnvironmentContext {
  platform: PlatformId;
  homeDir: string;
  env: Record<string, string | undefined>;
  paths: EnvironmentPaths;
  runCommand: CommandRunner;
  probeBinary: (names: string[]) => Promise<{ path?: string; version?: string }>;
}

export function normalizePlatform(raw: NodeJS.Platform): PlatformId {
  if (raw === 'win32') return 'win32';
  if (raw === 'darwin') return 'darwin';
  return 'linux';
}

export function resolveGeminiSystemConfigDir(
  platform: PlatformId,
  env: Record<string, string | undefined>,
): string {
  if (platform === 'win32') {
    const programData = env.ProgramData || env.PROGRAMDATA || 'C:\\ProgramData';
    return path.join(programData, 'gemini-cli');
  }
  if (platform === 'darwin') {
    return '/Library/Application Support/GeminiCli';
  }
  return '/etc/gemini-cli';
}

export function buildEnvironmentPaths(
  homeDir: string,
  platform: PlatformId,
  env: Record<string, string | undefined>,
  managerDataDirOverride?: string,
): EnvironmentPaths {
  const geminiDir = path.join(homeDir, '.gemini');
  const antigravityConfigDir = path.join(geminiDir, 'config');
  const antigravityAppDataDir = path.join(geminiDir, 'antigravity');
  const antigravityCliDataDir = path.join(geminiDir, 'antigravity-cli');
  const antigravityIdeLegacyDir = path.join(geminiDir, 'antigravity-ide');
  const geminiSystemConfigDir = resolveGeminiSystemConfigDir(platform, env);

  const geminiSystemSettingsPath =
    env.GEMINI_CLI_SYSTEM_SETTINGS_PATH ||
    path.join(geminiSystemConfigDir, 'settings.json');
  const geminiSystemDefaultsPath =
    env.GEMINI_CLI_SYSTEM_DEFAULTS_PATH ||
    path.join(geminiSystemConfigDir, 'system-defaults.json');

  const managerDataDir =
    managerDataDirOverride ||
    env.AI_ENV_MANAGER_DATA_DIR ||
    path.join(homeDir, '.ai-env-manager');

  return {
    homeDir,
    geminiDir,
    agentsSkillsDir: path.join(homeDir, '.agents', 'skills'),
    geminiSkillsDir: path.join(geminiDir, 'skills'),
    geminiSettingsPath: path.join(geminiDir, 'settings.json'),
    geminiGlobalMdPath: path.join(geminiDir, 'GEMINI.md'),
    geminiAgentsMdPath: path.join(geminiDir, 'AGENTS.md'),
    geminiExtensionsDir: path.join(geminiDir, 'extensions'),
    geminiExtensionEnablementPath: path.join(
      geminiDir,
      'extensions',
      'extension-enablement.json',
    ),
    geminiSystemConfigDir,
    geminiSystemSettingsPath,
    geminiSystemDefaultsPath,
    antigravityConfigDir,
    antigravityConfigJsonPath: path.join(antigravityConfigDir, 'config.json'),
    antigravityMcpConfigPath: path.join(antigravityConfigDir, 'mcp_config.json'),
    antigravitySkillsDir: path.join(antigravityConfigDir, 'skills'),
    antigravityPluginsDir: path.join(antigravityConfigDir, 'plugins'),
    antigravityRulesDir: path.join(antigravityConfigDir, 'rules'),
    antigravityConfigAgentsMdPath: path.join(antigravityConfigDir, 'AGENTS.md'),
    antigravityConfigGeminiMdPath: path.join(antigravityConfigDir, 'GEMINI.md'),
    antigravityAppDataDir,
    antigravityAppMcpCacheDir: path.join(antigravityAppDataDir, 'mcp'),
    antigravityAppLegacySkillsDir: path.join(antigravityAppDataDir, 'skills'),
    antigravityAppBuiltinSkillsDir: path.join(antigravityAppDataDir, 'builtin', 'skills'),
    antigravityCliDataDir,
    antigravityCliSkillsDir: path.join(antigravityCliDataDir, 'skills'),
    antigravityCliMcpCacheDir: path.join(antigravityCliDataDir, 'mcp'),
    antigravityCliBuiltinSkillsDir: path.join(antigravityCliDataDir, 'builtin', 'skills'),
    antigravityIdeLegacyDir,
    antigravityIdeLegacyMcpPath: path.join(antigravityIdeLegacyDir, 'mcp_config.json'),
    antigravityIdeLegacyPluginsDir: path.join(antigravityIdeLegacyDir, 'plugins'),
    antigravityIdeLegacySkillsDir: path.join(antigravityIdeLegacyDir, 'skills'),
    managerDataDir,
    managerBackupsDir: path.join(managerDataDir, 'backups'),
    managerDisabledSkillsDir: path.join(managerDataDir, 'disabled', 'skills'),
    managerVaultManifestPath: path.join(managerDataDir, 'disabled', 'vault-manifest.json'),
  };
}

export async function defaultCommandRunner(
  cmd: string,
  args: string[],
  timeoutMs = 5000,
): Promise<CommandResult> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024,
    });
    return { ok: true, stdout: stdout ?? '', stderr: stderr ?? '', code: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; code?: number; message?: string };
    return {
      ok: false,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? e.message ?? 'Command failed',
      code: typeof e.code === 'number' ? e.code : 1,
    };
  }
}

export async function findBinaryInPath(
  names: string[],
  platform: PlatformId,
  env: Record<string, string | undefined>,
  extraDirs: string[] = [],
): Promise<string | undefined> {
  const pathVar = env.PATH || env.Path || '';
  const sep = platform === 'win32' ? ';' : ':';
  const dirs = [
    ...pathVar
      .split(sep)
      .map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
      .filter(Boolean),
    ...extraDirs,
  ];
  const rawExts =
    platform === 'win32'
      ? (env.PATHEXT || '.EXE;.CMD;.BAT;.PS1').split(';').filter(Boolean)
      : [''];
  const exts =
    platform === 'win32' && !rawExts.some((e) => e.toUpperCase() === '.PS1')
      ? [...rawExts, '.PS1']
      : rawExts;

  for (const dir of dirs) {
    for (const name of names) {
      const candidates =
        platform === 'win32' && !path.extname(name)
          ? exts.map((ext) => path.join(dir, `${name}${ext.toLowerCase()}`))
          : [path.join(dir, name)];
      for (const candidate of candidates) {
        try {
          const st = await fs.stat(candidate);
          if (st.isFile()) return candidate;
        } catch {
          // ignore
        }
      }
    }
  }
  return undefined;
}

export function createEnvironmentContext(options?: {
  homeDir?: string;
  platform?: PlatformId;
  env?: Record<string, string | undefined>;
  managerDataDir?: string;
  runCommand?: CommandRunner;
  skipBinaryProbe?: boolean;
}): EnvironmentContext {
  const platform = options?.platform ?? normalizePlatform(process.platform);
  const homeDir = path.resolve(options?.homeDir ?? os.homedir());
  const env = options?.env ?? { ...process.env };
  const paths = buildEnvironmentPaths(homeDir, platform, env, options?.managerDataDir);
  const runCommand = options?.runCommand ?? defaultCommandRunner;

  const extraBinaryDirs = [
    path.join(homeDir, '.gemini', 'bin'),
    ...(platform === 'win32' && env.LOCALAPPDATA
      ? [path.join(env.LOCALAPPDATA, 'agy', 'bin')]
      : []),
    ...(platform !== 'win32'
      ? [path.join(homeDir, '.local', 'bin'), '/usr/local/bin', '/opt/homebrew/bin']
      : []),
  ];

  const probeBinary = async (
    names: string[],
  ): Promise<{ path?: string; version?: string }> => {
    if (options?.skipBinaryProbe) return {};
    const found = await findBinaryInPath(names, platform, env, extraBinaryDirs);
    if (!found) return {};
    let version: string | undefined;
    try {
      const isPs1 = found.toLowerCase().endsWith('.ps1');
      const isCmd = found.toLowerCase().endsWith('.cmd') || found.toLowerCase().endsWith('.bat');
      const res = isPs1
        ? await runCommand('powershell', ['-NoProfile', '-File', found, '--version'], 4000)
        : isCmd
          ? await runCommand('cmd.exe', ['/c', found, '--version'], 4000)
          : await runCommand(found, ['--version'], 4000);
      if (res.ok) {
        const line = (res.stdout || res.stderr).trim().split(/\r?\n/)[0]?.trim();
        if (line) version = line;
      }
    } catch {
      // version optional
    }
    return { path: found, version };
  };

  return {
    platform,
    homeDir,
    env,
    paths,
    runCommand,
    probeBinary,
  };
}

export async function inspectPathLink(
  targetPath: string,
  platform?: PlatformId,
): Promise<PathLinkInfo> {
  const effectivePlatform = platform ?? normalizePlatform(process.platform);
  const resolved = path.resolve(targetPath);
  try {
    const lst = await fs.lstat(resolved);
    if (lst.isSymbolicLink()) {
      let resolvedTarget: string | undefined;
      try {
        resolvedTarget = await fs.realpath(resolved);
      } catch {
        try {
          resolvedTarget = await fs.readlink(resolved);
        } catch {
          // broken symlink
        }
      }
      return { exists: true, isSymlinkOrJunction: true, resolvedTarget };
    }
    // On Windows only, run a secondary reparse-point / NTFS junction check by comparing
    // realpath(target) against path.join(realpath(dirname(target)), basename(target)) so
    // symlinked ancestor directories do not falsely flag normal leaf directories.
    // On POSIX (macOS/Linux), lstat().isSymbolicLink() is already authoritative and skipping
    // the realpath string comparison avoids false positives on case-insensitive APFS volumes.
    if (effectivePlatform === 'win32') {
      const parentDir = path.dirname(resolved);
      if (parentDir !== resolved) {
        try {
          const [realParent, realTarget] = await Promise.all([
            fs.realpath(parentDir),
            fs.realpath(resolved),
          ]);
          const expectedReal = path.join(realParent, path.basename(resolved));
          if (
            normalizeComparePath(expectedReal, effectivePlatform) !==
            normalizeComparePath(realTarget, effectivePlatform)
          ) {
            return { exists: true, isSymlinkOrJunction: true, resolvedTarget: realTarget };
          }
        } catch {
          // ignore
        }
      }
    }
    return { exists: true, isSymlinkOrJunction: false };
  } catch {
    return { exists: false, isSymlinkOrJunction: false };
  }
}

export async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function safeReadText(targetPath: string): Promise<string | null> {
  try {
    return await fs.readFile(targetPath, 'utf8');
  } catch {
    return null;
  }
}

export async function safeReadJson<T = Record<string, unknown>>(
  targetPath: string,
): Promise<{ ok: true; data: T; raw: string } | { ok: false; missing: boolean; error: string }> {
  let raw: string;
  try {
    raw = await fs.readFile(targetPath, 'utf8');
  } catch (err: unknown) {
    const code = (err as { code?: string }).code;
    return { ok: false, missing: code === 'ENOENT', error: String(err) };
  }
  try {
    const clean = raw.replace(/^\uFEFF/, '');
    const data = JSON.parse(clean) as T;
    return { ok: true, data, raw };
  } catch (err: unknown) {
    return {
      ok: false,
      missing: false,
      error: `Invalid JSON in ${targetPath}: ${(err as Error).message}`,
    };
  }
}

export function normalizeComparePath(p: string, platform: PlatformId): string {
  const resolved = path.resolve(p);
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isPathInside(parentDir: string, candidatePath: string, platform: PlatformId): boolean {
  const parent = normalizeComparePath(parentDir, platform);
  const child = normalizeComparePath(candidatePath, platform);
  if (parent === child) return false;
  const rel = path.relative(parent, child);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}
