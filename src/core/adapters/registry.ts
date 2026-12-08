import type { AppId } from '../types';
import type { ToolAdapter } from './base';
import { AntigravityAppAdapter } from './antigravity-app';
import { AntigravityIdeAdapter } from './antigravity-ide';
import { AntigravityCliAdapter } from './antigravity-cli';
import { GeminiAdapter } from './gemini';

export class AdapterRegistry {
  private readonly adapters = new Map<AppId, ToolAdapter>();

  constructor(initial: ToolAdapter[] = []) {
    for (const adapter of initial) {
      this.register(adapter);
    }
  }

  register(adapter: ToolAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  get(id: AppId): ToolAdapter | undefined {
    return this.adapters.get(id);
  }

  all(): ToolAdapter[] {
    return Array.from(this.adapters.values());
  }
}

export function createDefaultRegistry(): AdapterRegistry {
  return new AdapterRegistry([
    new AntigravityAppAdapter(),
    new AntigravityIdeAdapter(),
    new AntigravityCliAdapter(),
    new GeminiAdapter(),
  ]);
}
