/**
 * Splitting one price between the objects of a lot (bought or sold together
 * for a single price), so that each article still has its own cost or sale
 * price and a correct margin.
 */

/**
 * Splits `totalCents` in proportion to `weights` (equal parts when no weight is
 * positive). Largest-remainder method: every part is rounded down, then the
 * cents left over go to the parts that lost the most, so the parts always add
 * up to the total exactly.
 */
export function splitTotal(totalCents: number, weights: number[]): number[] {
  if (!(totalCents >= 0)) throw new Error("Le prix total doit être positif ou nul.");
  const total = Math.round(totalCents);
  const positive = weights.map((weight) => (weight > 0 ? weight : 0));
  const sum = positive.reduce((a, b) => a + b, 0);
  const used = sum > 0 ? positive : weights.map(() => 1);
  const usedSum = sum > 0 ? sum : weights.length;
  const exact = used.map((weight) => (total * weight) / usedSum);
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((a, b) => a + b, 0);
  // Ties keep the line order, so the first lines get the extra cents.
  const order = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    parts[index] += 1;
    left -= 1;
  }
  return parts;
}

/**
 * Unit prices for lines that may hold several identical objects. A unit price
 * must be a whole number of cents, so a line of 3 cannot always take its exact
 * share: the difference goes onto the first line of quantity 1, which can take
 * any amount. Without such a line, `gapCents` tells the form what is left to
 * adjust by hand.
 *
 * `minUnitCents` reserves a floor for every object before splitting (a sale
 * refuses a 0 € price, so an article without catalogue price still gets a
 * cent). It applies only when the total can cover it.
 */
export function splitUnitPrices(
  totalCents: number,
  lines: { weightCents: number; quantity: number }[],
  minUnitCents = 0,
): { unitCents: number[]; gapCents: number } {
  const units = lines.reduce((sum, line) => sum + line.quantity, 0);
  const floor = minUnitCents > 0 && Math.round(totalCents) >= minUnitCents * units ? minUnitCents : 0;
  const parts = splitTotal(
    Math.round(totalCents) - floor * units,
    lines.map((line) => line.weightCents * line.quantity),
  );
  const unitCents = parts.map((part, index) => floor + Math.round(part / lines[index].quantity));
  const placed = () => unitCents.reduce((sum, unit, index) => sum + unit * lines[index].quantity, 0);
  const single = lines.findIndex((line) => line.quantity === 1);
  if (single >= 0) {
    const adjusted = unitCents[single] + Math.round(totalCents) - placed();
    // Never drop below the minimum unit price (floor): leave any remaining gap for the user.
    if (adjusted >= floor) unitCents[single] = adjusted;
  }
  return { unitCents, gapCents: Math.round(totalCents) - placed() };
}
