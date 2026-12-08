import type { EnvManagerBridge } from '../electron/preload';

declare global {
  interface Window {
    envManager?: EnvManagerBridge;
  }
}

export interface ActionOutcome {
  ok: boolean;
  error?: string;
}

export function getApi(): EnvManagerBridge {
  if (!window.envManager) {
    throw new Error(
      'Desktop bridge unavailable. Launch the application via Electron (`npm start`).',
    );
  }
  return window.envManager;
}
