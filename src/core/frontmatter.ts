import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import type { RuleTrigger } from './types';

export interface ParsedMarkdownDocument {
  hasFrontmatter: boolean;
  frontmatter: Record<string, unknown>;
  body: string;
  parseError?: string;
}

const FRONTMATTER_RE = /^(?:\uFEFF)?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

export function parseFrontmatterDocument(raw: string): ParsedMarkdownDocument {
  const match = raw.match(FRONTMATTER_RE);
  if (!match) {
    return {
      hasFrontmatter: false,
      frontmatter: {},
      body: raw,
    };
  }
  const yamlBlock = match[1] ?? '';
  const body = raw.slice(match[0].length);
  try {
    const parsed = parseYaml(yamlBlock);
    if (parsed === null || parsed === undefined) {
      return { hasFrontmatter: true, frontmatter: {}, body };
    }
    if (typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        hasFrontmatter: true,
        frontmatter: {},
        body,
        parseError: 'YAML frontmatter must be a mapping/object.',
      };
    }
    return {
      hasFrontmatter: true,
      frontmatter: parsed as Record<string, unknown>,
      body,
    };
  } catch (err: unknown) {
    return {
      hasFrontmatter: true,
      frontmatter: {},
      body,
      parseError: `Frontmatter YAML error: ${(err as Error).message}`,
    };
  }
}

export function serializeFrontmatterDocument(
  frontmatter: Record<string, unknown>,
  body: string,
): string {
  const keys = Object.keys(frontmatter).filter((k) => frontmatter[k] !== undefined);
  if (keys.length === 0) {
    return body;
  }
  const clean: Record<string, unknown> = {};
  for (const k of keys) {
    clean[k] = frontmatter[k];
  }
  const yamlStr = stringifyYaml(clean, { lineWidth: 100 }).trimEnd();
  const cleanBody = body.replace(/^\r?\n/, '');
  return `---\n${yamlStr}\n---\n\n${cleanBody}`;
}

export function validateSkillMarkdown(raw: string): {
  valid: boolean;
  errors: string[];
  warnings: string[];
  parsed: ParsedMarkdownDocument;
} {
  const parsed = parseFrontmatterDocument(raw);
  const errors: string[] = [];
  const warnings: string[] = [];

  if (parsed.parseError) {
    errors.push(parsed.parseError);
  }
  if (!parsed.hasFrontmatter) {
    warnings.push('Missing YAML frontmatter (name and description recommended for Agent Skills discovery).');
  } else {
    const name = parsed.frontmatter.name;
    const desc = parsed.frontmatter.description;
    if (typeof name !== 'string' || !name.trim()) {
      errors.push('Frontmatter "name" must be a non-empty string.');
    } else if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(name.trim())) {
      warnings.push('Skill name should use lowercase letters, numbers, hyphens, dots, or underscores (max 64 chars).');
    }
    if (typeof desc !== 'string' || !desc.trim()) {
      errors.push('Frontmatter "description" must be a non-empty string.');
    }
  }
  if (!parsed.body.trim()) {
    warnings.push('Skill markdown body is empty.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    parsed,
  };
}

export function parseRuleTrigger(frontmatter: Record<string, unknown>): {
  trigger: RuleTrigger;
  globPattern?: string;
  description?: string;
} {
  const rawTrigger = typeof frontmatter.trigger === 'string' ? frontmatter.trigger.trim() : '';
  const description =
    typeof frontmatter.description === 'string' ? frontmatter.description.trim() : undefined;
  const globPattern =
    typeof frontmatter.globs === 'string'
      ? frontmatter.globs.trim()
      : typeof frontmatter.glob === 'string'
        ? frontmatter.glob.trim()
        : undefined;

  if (rawTrigger === 'always_on') return { trigger: 'always_on', description };
  if (rawTrigger === 'model_decision') return { trigger: 'model_decision', description };
  if (rawTrigger === 'glob') return { trigger: 'glob', globPattern, description };
  if (rawTrigger === 'manual') return { trigger: 'manual', description };
  if (globPattern) return { trigger: 'glob', globPattern, description };
  if (description && !rawTrigger) return { trigger: 'model_decision', description };
  return { trigger: rawTrigger ? 'unknown' : 'always_on', description, globPattern };
}
