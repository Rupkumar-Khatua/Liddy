/**
 * Curated 12-color categorical palette engineered for high contrast and
 * unmistakable visual separation across both daylight (#F6F6F4 / #FFFFFF)
 * and obsidian (#09090B / #141418) surfaces.
 */
export const CATEGORICAL_CHART_PALETTE = [
  '#2563EB', // 0: Cobalt Blue
  '#0D9488', // 1: Emerald Teal
  '#7C3AED', // 2: Royal Violet
  '#D97706', // 3: Warm Amber
  '#E11D48', // 4: Coral Rose
  '#0284C7', // 5: Sky Cyan
  '#4F46E5', // 6: Indigo Slate
  '#16A34A', // 7: Sage Green
  '#EA580C', // 8: Burnt Orange
  '#C026D3', // 9: Fuchsia Plum
  '#0891B2', // 10: Deep Turquoise
  '#65A30D', // 11: Crisp Lime
] as const;

export const WEEKDAY_BAR_COLORS: Record<string, string> = {
  Mon: '#2563EB', // Cobalt
  Tue: '#0D9488', // Teal
  Wed: '#7C3AED', // Violet
  Thu: '#D97706', // Amber
  Fri: '#E11D48', // Rose
  Sat: '#0284C7', // Cyan
  Sun: '#16A34A', // Emerald
};

export function getCategoricalColor(index: number): string {
  const safeIdx = Math.abs(Math.floor(index)) % CATEGORICAL_CHART_PALETTE.length;
  return CATEGORICAL_CHART_PALETTE[safeIdx];
}
