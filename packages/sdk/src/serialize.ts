import type { TxPayload } from "./payload.js";

const textEncoder = new TextEncoder();

function concat(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function uleb(value: number): Uint8Array {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Invalid ULEB128 value: ${value}`);
  }
  const bytes: number[] = [];
  let n = value;
  do {
    let byte = n & 0x7f;
    n = Math.floor(n / 128);
    if (n > 0) byte |= 0x80;
    bytes.push(byte);
  } while (n > 0);
  return new Uint8Array(bytes);
}

function toBigInt(value: unknown, label: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`${label} must be a safe non-negative integer or string/bigint`);
    }
    return BigInt(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return BigInt(value.trim());
  }
  throw new Error(`${label} must be a non-negative integer: ${String(value)}`);
}

function littleEndian(value: bigint, bytes: number): Uint8Array {
  if (value < 0n) throw new Error(`Unsigned integer cannot be negative: ${value}`);
  const max = 1n << BigInt(bytes * 8);
  if (value >= max) throw new Error(`Integer does not fit in u${bytes * 8}: ${value}`);
  const out = new Uint8Array(bytes);
  let n = value;
  for (let i = 0; i < bytes; i += 1) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  if (n !== 0n) throw new Error(`Integer does not fit in u${bytes * 8}: ${value}`);
  return out;
}

function addressBytes(value: unknown): Uint8Array {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{1,64}$/.test(value)) {
    throw new Error(`Invalid address: ${String(value)}`);
  }
  const hex = value.slice(2).padStart(64, "0").toLowerCase();
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesValue(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) {
    return new Uint8Array(value.map((b) => Number(b)));
  }
  if (typeof value !== "string") {
    throw new Error(`Expected bytes (hex, Uint8Array or number[]), got ${typeof value}`);
  }
  const raw = value.trim();
  if (/^0x[0-9a-fA-F]*$/.test(raw)) {
    const hex = raw.slice(2);
    if (hex.length % 2 !== 0) throw new Error(`Hex bytes must have an even length: ${value}`);
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i += 1) {
      out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }
  return textEncoder.encode(value);
}

function vectorInner(type: string): string | null {
  const t = type.trim();
  if (!t.startsWith("vector<") || !t.endsWith(">")) return null;
  return t.slice(7, -1).trim();
}

function optionInner(type: string): string | null {
  const t = type.trim();
  const prefix = "0x1::option::Option<";
  if (!t.startsWith(prefix) || !t.endsWith(">")) return null;
  return t.slice(prefix.length, -1).trim();
}

function serializeValue(type: string, value: unknown): Uint8Array {
  const t = type.trim();

  if (t === "vector<u8>") {
    const bytes = bytesValue(value);
    return concat([uleb(bytes.length), bytes]);
  }

  const vector = vectorInner(t);
  if (vector) {
    if (!Array.isArray(value)) {
      throw new Error(`Expected an array for ${type}, got ${typeof value}`);
    }
    return concat([
      uleb(value.length),
      ...value.map((item) => serializeValue(vector, item)),
    ]);
  }

  const option = optionInner(t);
  if (option) {
    if (value === null || value === undefined) return new Uint8Array([0]);
    return concat([new Uint8Array([1]), serializeValue(option, value)]);
  }

  if (
    t === "0x1::fungible_asset::Metadata" ||
    t === "0x1::object::Object" ||
    t.startsWith("0x1::object::Object<")
  ) {
    return addressBytes(value);
  }

  switch (t) {
    case "address":
      return addressBytes(value);
    case "bool": {
      if (value === true || value === "true" || value === "1") return new Uint8Array([1]);
      if (value === false || value === "false" || value === "0") return new Uint8Array([0]);
      throw new Error(`Invalid bool: ${String(value)}`);
    }
    case "u8":
      return littleEndian(toBigInt(value, "u8"), 1);
    case "u16":
      return littleEndian(toBigInt(value, "u16"), 2);
    case "u32":
      return littleEndian(toBigInt(value, "u32"), 4);
    case "u64":
      return littleEndian(toBigInt(value, "u64"), 8);
    case "u128":
      return littleEndian(toBigInt(value, "u128"), 16);
    case "u256":
      return littleEndian(toBigInt(value, "u256"), 32);
    case "String":
    case "std::string::String":
    case "0x1::string::String": {
      // Move `String` wraps `vector<u8>`, so BCS includes the length prefix.
      const bytes = textEncoder.encode(String(value));
      return concat([uleb(bytes.length), bytes]);
    }
    default:
      throw new Error(
        `Unsupported Move argument type: ${type}. Add it to serialize.ts or register the signature.`,
      );
  }
}

/**
 * BCS-serializes every argument using `payload.argumentTypes`.
 * Throws if the function has no registered signature; it never guesses.
 */
export function serializeArgs(payload: TxPayload): Uint8Array[] {
  const types = payload.argumentTypes;
  if (!types) {
    throw new Error(
      `No argument types registered for ${payload.function}. Add it to signatures.ts before signing.`,
    );
  }
  if (types.length !== payload.functionArguments.length) {
    throw new Error(
      `Signature mismatch for ${payload.function}: ${types.length} types, ${payload.functionArguments.length} arguments`,
    );
  }
  return payload.functionArguments.map((value, index) =>
    serializeValue(types[index], value),
  );
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** BCS args as `0x...` hex strings, the shape the Supra JSON payloads use. */
export function serializeArgsHex(payload: TxPayload): string[] {
  return serializeArgs(payload).map((bytes) => `0x${bytesToHex(bytes)}`);
}
