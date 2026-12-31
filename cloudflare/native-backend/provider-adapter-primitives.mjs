// Shared strict parsing primitives for read-only MPOFAE provider adapters.
const DECIMAL = /^(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$/;
const SIGNED_DECIMAL = /^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$/;
const UINT = /^(0|[1-9][0-9]*)$/;
const MAX_UINT64 = 18_446_744_073_709_551_615n;

export function decodeProviderFrame(input, label = "provider") {
  if (typeof input === "string") {
    if (new TextEncoder().encode(input).byteLength > 262_144) throw new TypeError(label + " frame exceeds byte limit");
    input = JSON.parse(input);
  } else if (input instanceof Uint8Array) {
    if (input.byteLength > 262_144) throw new TypeError(label + " frame exceeds byte limit");
    input = JSON.parse(new TextDecoder().decode(input));
  }
  return requireRecord(input, label + " frame");
}

export function requireRecord(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Invalid " + label);
  return value;
}

export function providerDecimal(value, label, { positive = false, signed = false } = {}) {
  const pattern = signed ? SIGNED_DECIMAL : DECIMAL;
  if (typeof value !== "string" || value.length > 80 || !pattern.test(value) ||
      (positive && /^-?0(?:\\.0+)?$/.test(value))) throw new TypeError("Invalid " + label);
  return value;
}

export function providerUint(value, label) {
  const text = typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? String(value) : value;
  if (typeof text !== "string" || !UINT.test(text) || BigInt(text) > MAX_UINT64) {
    throw new TypeError("Invalid " + label);
  }
  return BigInt(text).toString();
}

export function providerTimestampMs(value, label) {
  const result = providerUint(value, label);
  const timestamp = BigInt(result);
  if (timestamp < 1_000_000_000_000n || timestamp > 9_999_999_999_999n) {
    throw new TypeError("Invalid " + label);
  }
  return result;
}

export function providerSymbol(value, label = "symbol") {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9./:_-]{0,63}$/.test(value)) {
    throw new TypeError("Invalid " + label);
  }
  return value;
}

export function freezeProviderEvent(value) {
  for (const [key, item] of Object.entries(value)) {
    if (Array.isArray(item)) value[key] = Object.freeze(item.map(entry =>
      entry && typeof entry === "object" ? Object.freeze({ ...entry }) : entry
    ));
  }
  return Object.freeze(value);
}

export function assertExpectedSymbol(actual, expected, provider) {
  if (typeof expected !== "string" || !expected || actual !== expected) {
    throw new TypeError(provider + " symbol does not match the requested instrument");
  }
}

export function compareProviderSequence(previous, next) {
  const a = BigInt(providerUint(previous, "previous sequence"));
  const b = BigInt(providerUint(next, "next sequence"));
  return b === a + 1n ? "next" : b <= a ? "duplicate_or_old" : "gap";
}
