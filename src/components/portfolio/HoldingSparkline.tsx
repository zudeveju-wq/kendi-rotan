"use client";

import React from "react";
import { usePrivacy } from "@/components/privacy/PrivacyProvider";

export interface HoldingSparklineProps {
  points?: ReadonlyArray<number>;
  forcePrivate?: boolean;
  symbol?: string;
}

const WIDTH = 72;
const HEIGHT = 24;
const PAD_X = 2;
const PAD_Y = 3;

/**
 * Satir ici sifir-canvas SVG mini sparkline (72x24).
 * Gizlilik Modu (****) aktifken gercek egriyi gizleyip notr duz cizgi cizer.
 */
export function HoldingSparkline({
  points = [],
  forcePrivate,
  symbol,
}: HoldingSparklineProps) {
  const { isPrivacyMode } = usePrivacy();
  const masked = forcePrivate ?? isPrivacyMode;

  if (masked) {
    return (
      <svg
        width={WIDTH}
        height={HEIGHT}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        aria-hidden="true"
        data-testid={symbol ? `sparkline-${symbol}` : "holding-sparkline"}
        data-sparkline-state="masked"
        className="shrink-0"
      >
        <line
          x1={PAD_X}
          y1={HEIGHT / 2}
          x2={WIDTH - PAD_X}
          y2={HEIGHT / 2}
          stroke="var(--text-secondary)"
          strokeWidth="1.5"
          strokeDasharray="3 3"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  const valid = points.filter((n) => typeof n === "number" && Number.isFinite(n) && n > 0);
  if (valid.length < 2) {
    return (
      <svg
        width={WIDTH}
        height={HEIGHT}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        aria-hidden="true"
        data-testid={symbol ? `sparkline-${symbol}` : "holding-sparkline"}
        data-sparkline-state="empty"
        className="shrink-0"
      >
        <line
          x1={PAD_X}
          y1={HEIGHT / 2}
          x2={WIDTH - PAD_X}
          y2={HEIGHT / 2}
          stroke="var(--border-subtle)"
          strokeWidth="1.25"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const range = max - min;
  const innerW = WIDTH - PAD_X * 2;
  const innerH = HEIGHT - PAD_Y * 2;

  const coords = valid
    .map((val, idx) => {
      const x = PAD_X + (idx / (valid.length - 1)) * innerW;
      const y =
        range === 0
          ? HEIGHT / 2
          : PAD_Y + innerH - ((val - min) / range) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const first = valid[0]!;
  const last = valid[valid.length - 1]!;
  const isPositive = last >= first;
  const strokeColor = isPositive ? "var(--positive)" : "var(--negative)";

  return (
    <svg
      width={WIDTH}
      height={HEIGHT}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-hidden="true"
      data-testid={symbol ? `sparkline-${symbol}` : "holding-sparkline"}
      data-sparkline-state="active"
      data-trend={isPositive ? "positive" : "negative"}
      className="shrink-0"
    >
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
}
