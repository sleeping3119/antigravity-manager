import React from 'react';
import { Archive, Box, Globe, Layers, Smartphone } from 'lucide-react';
import type { AppId, ScopeTier } from '../../core/types';

export const APP_SHORT_LABELS: Record<string, string> = {
  'antigravity-app': 'Antigravity App',
  'antigravity-ide': 'Antigravity IDE',
  'antigravity-cli': 'Antigravity CLI',
  gemini: 'Gemini',
};

export function buildToolLabelMap(
  tools: Array<{ id: AppId; shortName: string }>,
): Record<string, string> {
  const map: Record<string, string> = { ...APP_SHORT_LABELS };
  for (const t of tools) {
    map[t.id] = t.shortName;
  }
  return map;
}

export function getAppShortLabel(
  app: AppId,
  toolLabels?: Record<string, string>,
): string {
  return toolLabels?.[app] ?? APP_SHORT_LABELS[app] ?? app;
}

export function ScopeBadge({ tier, label }: { tier: ScopeTier; label?: string }) {
  if (tier === 'global') {
    return (
      <span className="badge badge-global">
        <Globe size={12} aria-hidden="true" />
        <span>{label ?? 'Global'}</span>
      </span>
    );
  }
  if (tier === 'shared') {
    return (
      <span className="badge badge-shared">
        <Layers size={12} aria-hidden="true" />
        <span>{label ?? 'Shared'}</span>
      </span>
    );
  }
  if (tier === 'app-specific') {
    return (
      <span className="badge badge-app">
        <Smartphone size={12} aria-hidden="true" />
        <span>{label ?? 'App-Specific'}</span>
      </span>
    );
  }
  if (tier === 'legacy') {
    return (
      <span className="badge badge-neutral">
        <Archive size={12} aria-hidden="true" />
        <span>{label ?? 'Legacy'}</span>
      </span>
    );
  }
  return (
    <span className="badge badge-neutral">
      <Box size={12} aria-hidden="true" />
      <span>{label ?? 'Built-in'}</span>
    </span>
  );
}

export function AppChips({
  apps,
  muted = false,
  toolLabels,
}: {
  apps: AppId[];
  muted?: boolean;
  toolLabels?: Record<string, string>;
}) {
  if (apps.length === 0) {
    return <span className="badge badge-neutral">None active</span>;
  }
  return (
    <div className="chip-row">
      {apps.map((app) => (
        <span
          key={app}
          className={
            muted
              ? 'badge badge-neutral'
              : app === 'gemini'
                ? 'badge badge-app'
                : 'badge badge-shared'
          }
        >
          {getAppShortLabel(app, toolLabels)}
        </span>
      ))}
    </div>
  );
}
