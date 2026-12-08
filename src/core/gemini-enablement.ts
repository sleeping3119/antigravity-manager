/**
 * Exact implementation of Gemini CLI's `extension-enablement.json` Override rule
 * matching & mutation semantics (verified directly against `@google/gemini-cli` v0.47.0
 * `ExtensionEnablementManager` / `Override`).
 */

export interface GeminiExtensionEnablementEntry {
  overrides: string[];
}

export type GeminiExtensionEnablementMap = Record<string, GeminiExtensionEnablementEntry>;

export function ensureLeadingAndTrailingSlash(dirPath: string): string {
  let result = dirPath.replace(/\\/g, '/');
  if (!result.startsWith('/')) {
    result = `/${result}`;
  }
  if (!result.endsWith('/')) {
    result = `${result}/`;
  }
  return result;
}

function globToRegex(glob: string): RegExp {
  const regexString = glob
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/(\/?)\*/g, '($1.*)?');
  return new RegExp(`^${regexString}$`);
}

export interface ParsedExtensionOverride {
  baseRule: string;
  isDisable: boolean;
  includeSubdirs: boolean;
}

export function parseExtensionFileRule(fileRule: string): ParsedExtensionOverride {
  const isDisable = fileRule.startsWith('!');
  let baseRule = isDisable ? fileRule.slice(1) : fileRule;
  const includeSubdirs = baseRule.endsWith('*');
  baseRule = includeSubdirs ? baseRule.slice(0, -1) : baseRule;
  return { baseRule, isDisable, includeSubdirs };
}

export function formatExtensionOverride(rule: ParsedExtensionOverride): string {
  return `${rule.isDisable ? '!' : ''}${rule.baseRule}${rule.includeSubdirs ? '*' : ''}`;
}

export function extensionOverrideMatchesPath(
  rule: ParsedExtensionOverride,
  targetDirPath: string,
): boolean {
  const normalizedTarget = ensureLeadingAndTrailingSlash(targetDirPath);
  const regex = globToRegex(`${rule.baseRule}${rule.includeSubdirs ? '*' : ''}`);
  return regex.test(normalizedTarget);
}

/**
 * Evaluates whether a Gemini CLI extension is enabled for `scopePath` (typically `homeDir`).
 * Mirrors Gemini CLI `ExtensionEnablementManager.isEnabled()`: default is `true`, and
 * the LAST matching rule in `overrides` wins.
 */
export function evaluateGeminiExtensionEnabled(
  extName: string,
  enablement: Record<string, { overrides?: unknown }> | null,
  scopePath: string,
): boolean {
  if (!enablement) return true;
  const entry = enablement[extName];
  if (!entry || !Array.isArray(entry.overrides)) return true;

  let enabled = true;
  for (const rawRule of entry.overrides) {
    if (typeof rawRule !== 'string' || !rawRule) continue;
    const parsed = parseExtensionFileRule(rawRule);
    if (extensionOverrideMatchesPath(parsed, scopePath)) {
      enabled = !parsed.isDisable;
    }
  }
  return enabled;
}

/**
 * Computes the updated `overrides` array for enabling or disabling a Gemini extension at user scope,
 * matching `gemini extensions disable/enable` (`!<normalizedHomeDir>*` / `<normalizedHomeDir>*`)
 * while also cleaning up legacy/global `!*` or `*` rules so CLI `enable`/`disable` stays consistent.
 */
export function computeUpdatedExtensionOverrides(
  existingOverrides: unknown,
  homeDir: string,
  enabled: boolean,
): string[] {
  const prev = Array.isArray(existingOverrides)
    ? existingOverrides.filter((r): r is string => typeof r === 'string' && r.length > 0)
    : [];

  const targetRule: ParsedExtensionOverride = {
    baseRule: ensureLeadingAndTrailingSlash(homeDir),
    isDisable: !enabled,
    includeSubdirs: true,
  };
  const targetRegex = globToRegex(`${targetRule.baseRule}*`);

  const filtered = prev.filter((rawRule) => {
    const parsed = parseExtensionFileRule(rawRule);
    // Drop conflicting/equal homeDir rules or child rules under homeDir (mirrors Gemini CLI)
    if (parsed.baseRule === targetRule.baseRule) return false;
    if (targetRegex.test(parsed.baseRule)) return false;
    // Also drop bare global wildcards (!* / *) so re-enabling doesn't leave stale !* blocking workspaces
    if (parsed.baseRule === '' && parsed.includeSubdirs) return false;
    return true;
  });

  filtered.push(formatExtensionOverride(targetRule));
  return filtered;
}
