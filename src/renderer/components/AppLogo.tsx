import React, { useId } from 'react';

interface AppLogoProps {
  size?: number;
}

export function AppLogo({ size = 38 }: AppLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `agm-bg-${uid}`;
  const glowId = `agm-glow-${uid}`;
  const tealId = `agm-teal-${uid}`;
  const blueId = `agm-blue-${uid}`;
  const baseId = `agm-base-${uid}`;
  const sparkId = `agm-spark-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="120" y1="80" x2="904" y2="944" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#111827" />
          <stop offset="55%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#172554" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="35%" r="48%">
          <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.30" />
          <stop offset="60%" stopColor="#14b8a6" stopOpacity="0.10" />
          <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={tealId} x1="256" y1="490" x2="768" y2="640" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5eead4" />
          <stop offset="100%" stopColor="#14b8a6" />
        </linearGradient>
        <linearGradient id={blueId} x1="230" y1="620" x2="794" y2="770" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#93c5fd" />
          <stop offset="100%" stopColor="#3b82f6" />
        </linearGradient>
        <linearGradient id={baseId} x1="256" y1="740" x2="768" y2="880" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.58" />
          <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.76" />
        </linearGradient>
        <linearGradient id={sparkId} x1="512" y1="142" x2="512" y2="404" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#cfe4ff" />
        </linearGradient>
      </defs>

      <rect x="32" y="32" width="960" height="960" rx="224" fill={`url(#${bgId})`} />
      <rect x="32" y="32" width="960" height="960" rx="224" fill={`url(#${glowId})`} />
      <rect
        x="44"
        y="44"
        width="936"
        height="936"
        rx="212"
        stroke="#9bc0ff"
        strokeOpacity="0.22"
        strokeWidth="10"
      />
      <path
        d="M512 686 L772 780 C792 787 792 809 772 816 L532 902 C519 907 505 907 492 902 L252 816 C232 809 232 787 252 780 Z"
        fill={`url(#${baseId})`}
      />
      <path
        d="M512 560 L772 654 C792 661 792 683 772 690 L532 776 C519 781 505 781 492 776 L252 690 C232 683 232 661 252 654 Z"
        fill={`url(#${blueId})`}
      />
      <path
        d="M512 434 L772 528 C792 535 792 557 772 564 L532 650 C519 655 505 655 492 650 L252 564 C232 557 232 535 252 528 Z"
        fill={`url(#${tealId})`}
      />
      <path
        d="M512 138 C525 230 555 260 648 273 C555 286 525 316 512 408 C499 316 469 286 376 273 C469 260 499 230 512 138 Z"
        fill={`url(#${sparkId})`}
      />
    </svg>
  );
}
