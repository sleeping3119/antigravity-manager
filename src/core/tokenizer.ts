import crypto from 'node:crypto';
import { encode } from 'gpt-tokenizer';
import type { TokenMeasurement } from './types';

const PREVIEW_MAX_CHARS = 320;

export function countTokensExact(text: string): number {
  if (!text) return 0;
  return encode(text).length;
}

export function measurePayload(
  text: string,
  basis: TokenMeasurement['basis'],
  sourcePaths: string[],
): TokenMeasurement {
  const normalized = text ?? '';
  const bytes = Buffer.byteLength(normalized, 'utf8');
  const chars = normalized.length;
  const lines = normalized.length === 0 ? 0 : normalized.split(/\r?\n/).length;
  const sha256 = crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
  const tokens = countTokensExact(normalized);
  const preview =
    normalized.length > PREVIEW_MAX_CHARS
      ? `${normalized.slice(0, PREVIEW_MAX_CHARS)}…`
      : normalized;

  return {
    tokens,
    bytes,
    chars,
    lines,
    sha256,
    tokenizer: 'o200k_base',
    basis,
    payloadPreview: preview,
    exactPayload: normalized,
    sourcePaths,
  };
}

export function zeroMeasurement(
  basis: TokenMeasurement['basis'],
  sourcePaths: string[] = [],
): TokenMeasurement {
  return measurePayload('', basis, sourcePaths);
}

/**
 * Formats a skill's always-injected system prompt catalog line matching the verified
 * `<skills>` catalog format: `- <name> (<path>): <description>`
 */
export function formatSkillMetadataInjection(
  name: string,
  skillFilePath: string,
  description: string,
): string {
  const singleLineDesc = description.replace(/\s+/g, ' ').trim();
  return `- ${name} (${skillFilePath}): ${singleLineDesc}`;
}

/**
 * Formats a `model_decision` rule's always-injected descriptor line.
 */
export function formatRuleModelDecisionInjection(
  title: string,
  ruleFilePath: string,
  description: string,
): string {
  const singleLineDesc = description.replace(/\s+/g, ' ').trim();
  return `- ${title} (${ruleFilePath}): ${singleLineDesc}`;
}
