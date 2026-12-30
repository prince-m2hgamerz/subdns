"use client";

import type React from "react";

export interface LiquidChromeProps {
  baseColor?: [number, number, number];
  speed?: number;
  amplitude?: number;
  interactive?: boolean;
  distortionStrength?: number;
  className?: string;
}

/**
 * Legacy decorative shader component retired in favor of calm surface tokens.
 * Kept as a no-op export until remaining shells are migrated in Phases 4 and 5.
 */
export const LiquidChrome: React.FC<LiquidChromeProps> = () => null;
