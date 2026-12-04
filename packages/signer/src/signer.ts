import { SupraAccount, SupraClient, TransactionStatus, TxnBuilderTypes } from "supra-l1-sdk";
import type { Ed25519AuthenticatorJSON } from "supra-l1-sdk";
import { NETWORKS } from "@hoglet/core";
import { serializeArgs, type TxPayload } from "@hoglet/sdk";
import {
  assertPayloadAllowed,
  isProposalFunction,
  type PolicyDecision,
  type SignerNetwork,
  type SignerPolicy,
} from "./policy.js";
import {
  acquireLock,
  assertProposalCooldown,
  readState,
  resolveStateFile,
  writeState,
} from "./state.js";

export interface SignerRunOptions {
  /** Only signs when the policy also has `dryRun: false`. */
  execute?: boolean;
  /** Overrides the network RPC; accepts base URL or `.../rpc/v3`. */
  rpcUrl?: string;
}

export interface SignerResult {
  mode: "dry-run" | "execute";
  sender: string;
  functionId: string;
  simulated: boolean;
  txHash?: string;
  status?: string;
  simulation?: unknown;
}

function defaultRpc(network: SignerNetwork): string {
  return NETWORKS[network].rpcV3.replace(/\/rpc\/v3\/?$/, "");
}

function rpcBase(url: string): string {
  return url.trim().replace(/\/+$/, "").replace(/\/rpc\/v[13]$/, "");
}

function loadAccount(policy: SignerPolicy): SupraAccount {
  const envName = policy.privateKeyEnv ?? "HOGLET_SIGNER_PRIVATE_KEY";
  const raw = process.env[envName];
  if (!raw) throw new Error(`missing private key: set ${envName}`);

  const hex = raw.trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(`${envName} must be a 32-byte hex private key (64 hex chars)`);
  }
  return new SupraAccount(Uint8Array.from(Buffer.from(hex, "hex")));
}

/**
 * BCS-serializes the payload and wraps it in a Supra raw transaction. The SDK
 * refuses unregistered functions, so an unknown signature never reaches here.
 */
export async function buildSerialized(
  client: SupraClient,
  account: SupraAccount,
  payload: TxPayload,
  decision: PolicyDecision,
): Promise<Uint8Array> {
  const parts =
    /^(0x[0-9a-f]{64})::([A-Za-z_]\w*)::([A-Za-z_]\w*)$/.exec(
      decision.functionId,
    );
  if (!parts) throw new Error(`invalid normalized function: ${decision.functionId}`);

  const typeArguments = payload.typeArguments.map((tag) =>
    new TxnBuilderTypes.TypeTagParser(tag).parseTypeTag(),
  );
  const args = serializeArgs({
    ...payload,
    argumentTypes: decision.argumentTypes,
  });

  const info = await client.getAccountInfo(account.address());
  return client.createSerializedRawTxObject(
    account.address(),
    info.sequence_number,
    parts[1],
    parts[2],
    parts[3],
    typeArguments,
    args,
  );
}

/**
 * Simulates a signed-shape transaction without sending it. The signature is
 * zeroed: the VM checks the call, not the fee-payer's key.
 */
async function simulate(
  client: SupraClient,
  account: SupraAccount,
  serialized: Uint8Array,
): Promise<unknown> {
  const authenticator: Ed25519AuthenticatorJSON = {
    Ed25519: {
      public_key: account.pubKey().toString(),
      signature: `0x${"0".repeat(128)}`,
    },
  };
  return client.simulateTxUsingSerializedRawTransaction(
    authenticator,
    serialized,
  );
}

export async function signAndSubmit(
  payload: TxPayload,
  policy: SignerPolicy,
  options: SignerRunOptions = {},
): Promise<SignerResult> {
  const decision = assertPayloadAllowed(payload, policy);
  const execute = options.execute === true;

  if (execute && policy.dryRun !== false) {
    throw new Error(
      "policy.dryRun is true; set it to false before using --execute",
    );
  }

  const stateFile = resolveStateFile(policy);
  const proposal = isProposalFunction(decision.functionId);
  if (execute && proposal) {
    assertProposalCooldown(readState(stateFile), policy);
  }

  const account = loadAccount(policy);
  const sender = account.address().toString();
  const client = await SupraClient.init(rpcBase(options.rpcUrl ?? defaultRpc(policy.network)));

  const serialized = await buildSerialized(client, account, payload, decision);

  if (!execute) {
    let simulation: unknown;
    try {
      simulation = await simulate(client, account, serialized);
    } catch (error) {
      throw new Error(
        `simulation failed for ${decision.functionId}: ${(error as Error).message}`,
      );
    }
    return {
      mode: "dry-run",
      sender,
      functionId: decision.functionId,
      simulated: true,
      simulation,
    };
  }

  const release = acquireLock(stateFile);
  try {
    // Re-read under the lock: another run may have proposed while we built.
    if (proposal) {
      assertProposalCooldown(readState(stateFile), policy);
    }

    const response = await client.sendTxUsingSerializedRawTransaction(
      account,
      serialized,
      { enableTransactionSimulation: true, enableWaitForTransaction: true },
    );

    if (response.result === TransactionStatus.Failed) {
      throw new Error(`transaction failed: ${response.txHash}`);
    }

    const next = { ...readState(stateFile), lastTxHash: response.txHash };
    if (proposal) {
      next.lastProposalAt = new Date().toISOString();
      next.lastProposalFunction = decision.functionId;
    }
    writeState(stateFile, next);

    return {
      mode: "execute",
      sender,
      functionId: decision.functionId,
      simulated: true,
      txHash: response.txHash,
      status: String(response.result),
    };
  } finally {
    release();
  }
}
