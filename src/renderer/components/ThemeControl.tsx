import React, { useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';

type ThemePref = 'system' | 'light' | 'dark';

function readStoredPref(): ThemePref {
  try {
    const v = localStorage.getItem('color-scheme');
    if (v === 'light' || v === 'dark') return v;
  } catch {
    // ignore storage errors
  }
  return 'system';
}

function applySchemeMeta(pref: ThemePref): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = pref === 'system' ? 'light dark' : pref;
  }
}

export function ThemeControl() {
  const [pref, setPref] = useState<ThemePref>(() => readStoredPref());

  useEffect(() => {
    applySchemeMeta(pref);
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'color-scheme') {
        const next = readStoredPref();
        setPref(next);
        applySchemeMeta(next);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [pref]);

  const choose = (next: ThemePref) => {
    setPref(next);
    applySchemeMeta(next);
    try {
      if (next === 'system') localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', next);
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div className="segmented" role="group" aria-label="Color theme">
      <button
        type="button"
        aria-pressed={pref === 'system'}
        onClick={() => choose('system')}
        title="Follow system theme"
      >
        <Monitor size={13} aria-hidden="true" />
        <span>Auto</span>
      </button>
      <button
        type="button"
        aria-pressed={pref === 'light'}
        onClick={() => choose('light')}
        title="Light theme"
      >
        <Sun size={13} aria-hidden="true" />
        <span>Light</span>
      </button>
      <button
        type="button"
        aria-pressed={pref === 'dark'}
        onClick={() => choose('dark')}
        title="Dark theme"
      >
        <Moon size={13} aria-hidden="true" />
        <span>Dark</span>
      </button>
    </div>
  );
}
