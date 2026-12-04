#!/usr/bin/env node
import { readFileSync } from "node:fs";
import type { TxPayload } from "@hoglet/sdk";
import { parsePolicy, type SignerPolicy } from "./policy.js";
import { signAndSubmit } from "./signer.js";

const HELP = `hoglet-signer — policy-enforcing CLI for unsigned Hoglet payloads

Usage:
  hoglet-signer --policy <file> [--payload <file|->] [--execute] [--rpc <url>]

  --policy   JSON policy file (required; or set $HOGLET_SIGNER_POLICY)
  --payload  Unsigned payload JSON (default: stdin; "-" also reads stdin)
  --execute  Actually sign and send. Requires "dryRun": false in the policy.
  --rpc      Override RPC base URL (accepts .../rpc/v3)
  --help     Show this help

Policy checks run in both modes. Dry-run only simulates; it never signs.
The private key is read from $HOGLET_SIGNER_PRIVATE_KEY (or policy.privateKeyEnv)
and is never accepted inside the policy file.
`;

function option(name: string): string | undefined {
  const argv = process.argv.slice(2);
  const inline = argv.find((arg) => arg.startsWith(`--${name}=`));
  if (inline) return inline.slice(name.length + 3);
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
}

function readPayload(path: string | undefined): TxPayload {
  const text =
    !path || path === "-"
      ? readFileSync(0, "utf8")
      : readFileSync(path, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`payload is not valid JSON: ${(error as Error).message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("payload must be a JSON object");
  }
  return parsed as TxPayload;
}

function loadPolicy(path: string): SignerPolicy {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`cannot read policy ${path}: ${(error as Error).message}`);
  }
  return parsePolicy(parsed);
}

async function main(): Promise<void> {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    process.stdout.write(HELP);
    return;
  }

  const policyPath = option("policy") ?? process.env.HOGLET_SIGNER_POLICY;
  if (!policyPath) {
    throw new Error("missing --policy <file> (or set HOGLET_SIGNER_POLICY)");
  }
  const policy = loadPolicy(policyPath);
  const payload = readPayload(option("payload"));

  const result = await signAndSubmit(payload, policy, {
    execute: process.argv.includes("--execute"),
    rpcUrl: option("rpc"),
  });

  process.stdout.write(
    `${JSON.stringify({ ok: true, network: policy.network, ...result }, null, 2)}\n`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${JSON.stringify({ ok: false, error: message })}\n`);
  if (process.env.HOGLET_SIGNER_DEBUG === "1" && error instanceof Error) {
    process.stderr.write(`${error.stack ?? ""}\n`);
  }
  process.exitCode = 1;
});
