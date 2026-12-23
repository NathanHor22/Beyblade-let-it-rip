import { PLAYER_COLORS } from "@ripcore/game";
import type { CSSProperties } from "react";

/** A player's colours for the page: lit, painted, and the lettering that reads on that paint. */
export const ink = (seat: number) => {
  const c = PLAYER_COLORS[seat];
  return { "--seat": c?.ui ?? "#ebe3d3", "--paint": c?.plate, "--mark": c?.mark } as CSSProperties;
};
