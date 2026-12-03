import type { TextSize } from "@/lib/types";

/** Text size choices offered in Réglages, with the zoom factor each one applies. */
export const TEXT_SIZES: { id: TextSize; label: string; factor: number }[] = [
  { id: "normal", label: "Normal", factor: 1 },
  { id: "grand", label: "Grand", factor: 1.15 },
  { id: "tres-grand", label: "Très grand", factor: 1.3 },
];

export function zoomFactor(size: TextSize | undefined): number {
  return TEXT_SIZES.find((item) => item.id === size)?.factor ?? 1;
}
