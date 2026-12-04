export interface TxPayload {
  /** Fully qualified Move function, e.g. 0x…::petra::create_dao_static */
  function: string;
  typeArguments: string[];
  /** Arguments WITHOUT the signer (the wallet injects it as sender). */
  functionArguments: unknown[];
  /** Move parameter types, parallel to functionArguments, when registered. */
  argumentTypes?: string[];
}

export type Bytes = string | Uint8Array;

/**
 * `keccak256(vector::empty<u8>())`. Static Type-8 scripts pass `b""` to
 * `seal::resolve`, so the on-chain `args_commitment` must be this value.
 */
export const EMPTY_ARGS_COMMITMENT =
  "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470";

export function emptyArgsCommitment(): string {
  return EMPTY_ARGS_COMMITMENT;
}

/**
 * JS numbers above 2^53 lose precision before they reach the chain. Reject
 * them instead of stringifying a rounded amount.
 */
function safeU64(value: string | number | bigint): string {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(
        `u64 number must be a non-negative safe integer; pass a string or bigint for ${value}`,
      );
    }
    return String(value);
  }
  if (typeof value === "bigint") {
    if (value < 0n) throw new Error(`u64 cannot be negative: ${value}`);
    return value.toString();
  }
  const text = value.trim();
  if (!/^\d+$/.test(text)) {
    throw new Error(`u64 must be a decimal integer string: ${value}`);
  }
  return text;
}

export function u64(value: string | number | bigint): string {
  return safeU64(value);
}

export function u8(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new Error(`Invalid u8: ${value}`);
  }
  return value;
}

export function address(value: string): string {
  if (!/^0x[0-9a-fA-F]{1,64}$/.test(value)) {
    throw new Error(`Invalid address: ${value}`);
  }
  return value;
}

export function addresses(values: string[]): string[] {
  return values.map(address);
}

export function u64Vector(values: Array<string | number | bigint>): string[] {
  return values.map((value) => safeU64(value));
}
