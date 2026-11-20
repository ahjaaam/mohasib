export type Decimal = string | number;

export function toCentimes(value: Decimal): bigint {
  return toMinorUnits(value, 2);
}

export function toMinorUnits(value: Decimal, digits: number): bigint {
  if (!Number.isInteger(digits) || digits < 0 || digits > 6) throw new RangeError("Précision monétaire invalide.");
  const text = String(value).trim();
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) throw new RangeError("Montant décimal invalide.");
  const [, sign, whole, fraction = "", exponent = "0"] = match;
  const shift = digits + Number(exponent) - fraction.length;
  if (Math.abs(shift) > 100) throw new RangeError("Montant décimal hors limites.");
  const magnitude = BigInt(whole + fraction);
  if (shift >= 0) return (sign === "-" ? -BigInt(1) : BigInt(1)) * magnitude * BigInt(10) ** BigInt(shift);
  return divideRounded((sign === "-" ? -BigInt(1) : BigInt(1)) * magnitude, BigInt(10) ** BigInt(-shift));
}

export function divideRounded(value: bigint, divisor: bigint): bigint {
  if (divisor <= BigInt(0)) throw new RangeError("Diviseur invalide.");
  const magnitude = value < BigInt(0) ? -value : value;
  const rounded = (magnitude * BigInt(2) + divisor) / (divisor * BigInt(2));
  return value < BigInt(0) ? -rounded : rounded;
}

export function formatCentimes(value: bigint) {
  const magnitude = value < BigInt(0) ? -value : value;
  return `${value < BigInt(0) ? "-" : ""}${magnitude / BigInt(100)}.${String(magnitude % BigInt(100)).padStart(2, "0")}`;
}

export function centimesNumber(value: bigint) {
  return minorUnitsNumber(value, 2);
}

export function minorUnitsNumber(value: bigint, digits: number) {
  const amount = Number(value) / 10 ** digits;
  if (!Number.isSafeInteger(Number(value)) || !Number.isFinite(amount) || toMinorUnits(amount, digits) !== value) {
    throw new RangeError("Total hors limites de l’interface.");
  }
  return amount;
}

export function nonNegative(value: bigint) {
  return value > BigInt(0) ? value : BigInt(0);
}

export function outstandingCentimes(total: bigint, payments: bigint, credits = BigInt(0)) {
  return nonNegative(total - payments - credits);
}

export function sumCentimes<T>(rows: readonly T[], amount: (row: T) => Decimal) {
  return rows.reduce((sum, row) => sum + toCentimes(amount(row)), BigInt(0));
}

export function allocateCentimes(available: bigint, caps: readonly bigint[]) {
  if (available < BigInt(0) || caps.some(cap => cap < BigInt(0))) throw new RangeError("Affectation invalide.");
  let unallocated = available;
  const allocations = caps.map(cap => {
    const amount = cap < unallocated ? cap : unallocated;
    unallocated -= amount;
    return amount;
  });
  return { allocations, unallocated };
}

export function vatByRateBucket(
  lines: readonly { base: bigint; rateBasisPoints: bigint }[],
  policy: "line" | "rate_bucket" = "rate_bucket",
  portion = { numerator: BigInt(1), denominator: BigInt(1) },
) {
  const buckets = new Map<bigint, bigint>();
  const groups: { base: bigint; rateBasisPoints: bigint }[] = [];
  for (const { base, rateBasisPoints } of lines) {
    if (rateBasisPoints < BigInt(0) || rateBasisPoints > BigInt(10_000)) throw new RangeError("Taux de TVA invalide.");
    if (policy === "line") groups.push({ rateBasisPoints, base });
    else buckets.set(rateBasisPoints, (buckets.get(rateBasisPoints) ?? BigInt(0)) + base);
  }
  for (const [rateBasisPoints, base] of buckets) groups.push({ rateBasisPoints, base });
  return groups.map(({ rateBasisPoints, base }) => ({
    rateBasisPoints, base,
    vat: divideRounded(base * rateBasisPoints * portion.numerator, BigInt(10_000) * portion.denominator),
  }));
}

export function currencyMinorDigits(currency: string) {
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  return digits ?? 2;
}
