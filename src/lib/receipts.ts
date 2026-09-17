const CURRENT_PREFIX = "INV";
const LEGACY_PREFIXES = ["LC"] as const;

function prefixesFor(year: number) {
  return [CURRENT_PREFIX, ...LEGACY_PREFIXES].map((code) => `${code}-${year}-`);
}

export function formatReceiptNumber(year: number, sequence: number) {
  return `${CURRENT_PREFIX}-${year}-${String(sequence).padStart(6, "0")}`;
}

export function nextReceiptNumber(
  movements: Array<{ receiptNumber?: string }>,
  date: string,
) {
  const year = new Date(date).getFullYear();
  const prefixes = prefixesFor(year);
  const sequence = movements.reduce((max, movement) => {
    const number = movement.receiptNumber;
    if (!number) return max;
    const prefix = prefixes.find((item) => number.startsWith(item));
    if (!prefix) return max;
    const value = Number.parseInt(number.slice(prefix.length), 10);
    return Number.isFinite(value) ? Math.max(max, value) : max;
  }, 0);
  return formatReceiptNumber(year, sequence + 1);
}
