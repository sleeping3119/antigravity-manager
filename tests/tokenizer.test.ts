import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import {
  countTokensExact,
  formatSkillMetadataInjection,
  measurePayload,
} from '../src/core/tokenizer';

describe('Deterministic BPE tokenizer (o200k_base)', () => {
  it('returns 0 tokens for empty string', () => {
    expect(countTokensExact('')).toBe(0);
    const m = measurePayload('', 'always-injected', []);
    expect(m.tokens).toBe(0);
    expect(m.bytes).toBe(0);
    expect(m.lines).toBe(0);
  });

  it('produces exact verifiable SHA-256 and deterministic BPE token counts', () => {
    const text = 'Always use TypeScript strict mode and verify edge cases.\n🚀 Unicode test: مرحبا';
    const m1 = measurePayload(text, 'always-injected', ['/fake/GEMINI.md']);
    const m2 = measurePayload(text, 'always-injected', ['/fake/GEMINI.md']);

    expect(m1.tokens).toBeGreaterThan(0);
    expect(m1.tokens).toBe(m2.tokens);
    expect(m1.bytes).toBe(Buffer.byteLength(text, 'utf8'));
    expect(m1.bytes).toBeGreaterThan(text.length); // UTF-8 multibyte chars
    expect(m1.lines).toBe(2);
    expect(m1.tokenizer).toBe('o200k_base');
    expect(m1.sha256).toBe(crypto.createHash('sha256').update(text, 'utf8').digest('hex'));
    expect(m1.exactPayload).toBe(text);
  });

  it('formats skill metadata injection line cleanly on a single line', () => {
    const line = formatSkillMetadataInjection(
      'boost',
      '/home/u/.gemini/config/skills/boost/SKILL.md',
      'Deep reasoning\n  and verification workflow.',
    );
    expect(line).toBe(
      '- boost (/home/u/.gemini/config/skills/boost/SKILL.md): Deep reasoning and verification workflow.',
    );
  });
});
