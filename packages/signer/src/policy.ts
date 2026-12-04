import { argTypesFor, type TxPayload } from "@hoglet/sdk";

export type SignerNetwork = "mainnet" | "testnet";

export interface SignerPolicy {
  network: SignerNetwork;
  /** Exact fully-qualified functions this signer may submit. */
  allowedFunctions: string[];
  /** Type arguments allowed. Omit/empty = reject any type argument. */
  allowedTypeArguments?: string[];
  /** Optional recipient allow-list for treasury proposals. */
  allowedRecipients?: string[];
  /** Raw base units; required before a treasury proposal is allowed. */
  maxTreasuryMove?: string;
  /** Minimum seconds between two `propose_*` submissions. Default 6 hours. */
  cooldownSeconds?: number;
  /** State/lock file. Default ~/.hoglet-signer/state.json. */
  stateFile?: string;
  /** Dry-run is the default; require both dryRun:false and --execute to sign. */
  dryRun?: boolean;
  /** Env var that holds the 32-byte private key. */
  privateKeyEnv?: string;
}

export interface PolicyDecision {
  /** Normalized (padded, lower-case address) function id. */
  functionId: string;
  /** Move parameter types from the SDK registry, never from the payload. */
  argumentTypes: string[];
  /** Set for the two treasury-transfer proposal builders. */
  treasury?: { amount: bigint; recipient: string };
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{1,64}$/;
const FUNCTION_RE = /^(0x[0-9a-fA-F]{1,64})::([A-Za-z_]\w*)::([A-Za-z_]\w*)$/;

const TREASURY_LAYOUT: Record<
  string,
  { recipient: number; amount: number }
> = {
  "dao_proposals::propose_treasury_transfer": { recipient: 5, amount: 6 },
  "dao_proposals::propose_treasury_transfer_coin": { recipient: 4, amount: 5 },
};

/** Builders whose payload can execute arbitrary logic, so an amount cap cannot bound them. */
const OPAQUE_PROPOSAL_FUNCTIONS = new Set([
  "herald::propose_script",
  "herald::propose_standard",
  "dao_proposals::propose_script_allow",
]);

function asStringArray(value: unknown, label: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    throw new Error(`${label} must be an array of strings`);
  }
  return value as string[];
}

/** Pads and lower-cases so `0x1` and `0x000…001` compare equal. */
export function normalizeAddress(value: string): string {
  if (!ADDRESS_RE.test(value.trim())) {
    throw new Error(`Invalid address: ${value}`);
  }
  return `0x${value.trim().slice(2).toLowerCase().padStart(64, "0")}`;
}

/** Pads the address part and lower-cases it; module/function stay exact. */
export function normalizeFunctionId(value: string): string {
  const match = FUNCTION_RE.exec(value.trim());
  if (!match) {
    throw new Error(
      `Invalid function id (expected 0xaddr::module::function): ${value}`,
    );
  }
  return `${normalizeAddress(match[1])}::${match[2]}::${match[3]}`;
}

function moduleFunction(functionId: string): string {
  return functionId.slice(functionId.indexOf("::") + 2);
}

export function isProposalFunction(functionId: string): boolean {
  const fn = normalizeFunctionId(functionId);
  return /::propose_/.test(fn);
}

export function parsePolicy(raw: unknown): SignerPolicy {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("policy must be a JSON object");
  }
  const p = raw as Record<string, unknown>;

  // A key must never live next to the policy that the model can read/write.
  for (const key of ["privateKey", "private_key", "mnemonic", "seed", "secretKey"]) {
    if (key in p) {
      throw new Error(`policy must not contain "${key}"; use an environment variable`);
    }
  }

  if (p.network !== "mainnet" && p.network !== "testnet") {
    throw new Error('policy.network must be "mainnet" or "testnet"');
  }

  if (!Array.isArray(p.allowedFunctions) || p.allowedFunctions.length === 0) {
    throw new Error("policy.allowedFunctions must be a non-empty array");
  }
  const allowedFunctions = p.allowedFunctions.map((fn) => {
    if (typeof fn !== "string") {
      throw new Error(`invalid policy.allowedFunctions entry: ${String(fn)}`);
    }
    return normalizeFunctionId(fn);
  });

  const allowedTypeArguments = asStringArray(
    p.allowedTypeArguments,
    "policy.allowedTypeArguments",
  );
  if (allowedTypeArguments?.some((tag) => !tag.includes("::"))) {
    throw new Error("policy.allowedTypeArguments entries must be Move type names");
  }

  const allowedRecipients = asStringArray(
    p.allowedRecipients,
    "policy.allowedRecipients",
  );
  if (allowedRecipients) {
    for (const addr of allowedRecipients) normalizeAddress(addr);
  }

  let maxTreasuryMove: string | undefined;
  if (p.maxTreasuryMove !== undefined) {
    if (
      typeof p.maxTreasuryMove !== "string" ||
      !/^\d+$/.test(p.maxTreasuryMove)
    ) {
      throw new Error("policy.maxTreasuryMove must be a decimal string");
    }
    maxTreasuryMove = p.maxTreasuryMove;
  }

  if (maxTreasuryMove) {
    for (const fn of allowedFunctions) {
      if (OPAQUE_PROPOSAL_FUNCTIONS.has(moduleFunction(fn))) {
        throw new Error(
          `policy.maxTreasuryMove cannot bound ${moduleFunction(fn)}; remove the cap or the opaque builder`,
        );
      }
    }
  }

  if (
    p.cooldownSeconds !== undefined &&
    (typeof p.cooldownSeconds !== "number" ||
      !Number.isSafeInteger(p.cooldownSeconds) ||
      p.cooldownSeconds < 0)
  ) {
    throw new Error("policy.cooldownSeconds must be a non-negative integer");
  }

  if (p.stateFile !== undefined && typeof p.stateFile !== "string") {
    throw new Error("policy.stateFile must be a string");
  }
  if (p.dryRun !== undefined && typeof p.dryRun !== "boolean") {
    throw new Error("policy.dryRun must be a boolean");
  }
  if (p.privateKeyEnv !== undefined && typeof p.privateKeyEnv !== "string") {
    throw new Error("policy.privateKeyEnv must be a string");
  }

  return {
    network: p.network,
    allowedFunctions,
    allowedTypeArguments: allowedTypeArguments ?? [],
    allowedRecipients,
    maxTreasuryMove,
    cooldownSeconds: (p.cooldownSeconds as number | undefined) ?? 21_600,
    stateFile: p.stateFile as string | undefined,
    dryRun: (p.dryRun as boolean | undefined) ?? true,
    privateKeyEnv:
      (p.privateKeyEnv as string | undefined) ?? "HOGLET_SIGNER_PRIVATE_KEY",
  };
}

function toAmount(value: unknown, index: number): bigint {
  if (typeof value === "bigint") {
    if (value < 0n) throw new Error(`treasury amount at argument ${index} is negative`);
    return value;
  }
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return BigInt(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return BigInt(value.trim());
  }
  throw new Error(`treasury amount at argument ${index} is not a u64`);
}

/**
 * Rejects a payload the policy does not cover. Runs for dry-run too: a
 * simulation of a forbidden call trains the agent to ask for it again.
 */
export function assertPayloadAllowed(
  payload: TxPayload,
  policy: SignerPolicy,
): PolicyDecision {
  if (!payload || typeof payload.function !== "string") {
    throw new Error("payload.function is required");
  }
  if (!Array.isArray(payload.typeArguments)) {
    throw new Error("payload.typeArguments must be an array");
  }
  if (!Array.isArray(payload.functionArguments)) {
    throw new Error("payload.functionArguments must be an array");
  }

  const functionId = normalizeFunctionId(payload.function);
  const argumentTypes = argTypesFor(functionId);
  if (!argumentTypes) {
    throw new Error(`no trusted Move signature registered for ${functionId}`);
  }
  if (payload.argumentTypes) {
    const matches =
      Array.isArray(payload.argumentTypes) &&
      payload.argumentTypes.length === argumentTypes.length &&
      payload.argumentTypes.every((type, index) => type === argumentTypes[index]);
    if (!matches) {
      throw new Error(
        `payload.argumentTypes do not match the registered signature for ${functionId}`,
      );
    }
  }
  if (argumentTypes.length !== payload.functionArguments.length) {
    throw new Error(
      `signature mismatch for ${functionId}: ${argumentTypes.length} types, ${payload.functionArguments.length} arguments`,
    );
  }

  const allowed = new Set(policy.allowedFunctions.map(normalizeFunctionId));
  if (!allowed.has(functionId)) {
    throw new Error(`function not allowed by policy: ${functionId}`);
  }

  const allowedTypes = new Set(
    (policy.allowedTypeArguments ?? []).map((tag) => tag.trim().toLowerCase()),
  );
  for (const tag of payload.typeArguments) {
    if (!allowedTypes.has(tag.trim().toLowerCase())) {
      throw new Error(`type argument not allowed by policy: ${tag}`);
    }
  }

  const layout = TREASURY_LAYOUT[moduleFunction(functionId)];
  if (!layout) return { functionId, argumentTypes };

  if (!policy.maxTreasuryMove) {
    throw new Error(
      "policy.maxTreasuryMove is required before the signer may create a treasury proposal",
    );
  }
  const amount = toAmount(payload.functionArguments[layout.amount], layout.amount);
  const max = BigInt(policy.maxTreasuryMove);
  if (amount > max) {
    throw new Error(`treasury amount ${amount} exceeds maxTreasuryMove ${max}`);
  }

  const rawRecipient = payload.functionArguments[layout.recipient];
  if (typeof rawRecipient !== "string") {
    throw new Error(`treasury recipient at argument ${layout.recipient} is not an address`);
  }
  const recipient = normalizeAddress(rawRecipient);
  if (policy.allowedRecipients !== undefined) {
    const recipients = new Set(policy.allowedRecipients.map(normalizeAddress));
    if (!recipients.has(recipient)) {
      throw new Error(`treasury recipient not allowed by policy: ${recipient}`);
    }
  }

  return { functionId, argumentTypes, treasury: { amount, recipient } };
}
