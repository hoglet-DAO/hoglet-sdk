import type { HogletConfig } from "@hoglet/core";
import type { TxPayload } from "./payload.js";
import { serializeArgsHex } from "./serialize.js";

export interface SimulationResult {
  success: boolean;
  raw: unknown;
}

/**
 * A VM abort can arrive with HTTP 200, so `response.ok` alone is not enough.
 * Treat an explicit failure or an abort/error vm_status as a failed simulation.
 */
export function simulationSucceeded(raw: unknown, httpOk: boolean): boolean {
  if (!httpOk || !raw || typeof raw !== "object") return false;
  const text = JSON.stringify(raw);
  if (/"success"\s*:\s*false/i.test(text)) return false;
  if (/"vm_status"\s*:\s*"[^"]*(abort|error|failed)/i.test(text)) return false;
  if (
    !/"success"\s*:\s*true/i.test(text) &&
    /"message"\s*:\s*"[^"]*(abort|error|failed)/i.test(text)
  ) {
    return false;
  }
  return true;
}

/**
 * Experimental dry-run helper. The exact simulate route can differ between
 * Supra RPC versions; callers should treat failures as non-fatal and fall
 * back to read-only validation.
 */
export async function simulateEntryFunction(
  config: HogletConfig,
  sender: string,
  payload: TxPayload,
  timeoutMs = 12_000,
): Promise<SimulationResult> {
  if (!payload.argumentTypes) {
    throw new Error(
      `Cannot simulate ${payload.function}: no argument types registered. Add it to signatures.ts; do not send raw arguments.`,
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${config.rpcV1}/transactions/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sender,
        sequence_number: "0",
        max_gas_amount: "2000000",
        gas_unit_price: "100",
        expiration_timestamp_secs: String(Math.floor(Date.now() / 1000) + 600),
        payload: {
          type: "entry_function_payload",
          function: payload.function,
          type_arguments: payload.typeArguments,
          arguments: serializeArgsHex(payload),
        },
      }),
      signal: controller.signal,
    });
    const text = await response.text();
    const raw = text ? JSON.parse(text) : {};
    return { success: simulationSucceeded(raw, response.ok), raw };
  } finally {
    clearTimeout(timer);
  }
}
