# @hoglet/signer

Policy-enforcing CLI for agents. It takes an **unsigned** `@hoglet/sdk` payload,
checks it against a local policy, simulates it, and only then signs and submits.

This package exists because the prompt (`/ai-dao`) tells a model what to do.
The model must not hold a key or decide its own limits.

## Quick start

```bash
export HOGLET_SIGNER_PRIVATE_KEY=0x...   # 32-byte hex, never in a file
hoglet-signer --policy hoglet-signer.policy.json --payload payload.json
```

Default mode is **dry-run**: checks + simulation, no signature. To send:

1. Set `"dryRun": false` in the policy.
2. Pass `--execute`.

Both are required; neither flag alone can send.

## Policy

```json
{
  "network": "testnet",
  "allowedFunctions": [
    "0x81d6...fbb8::dao_proposals::propose_treasury_transfer",
    "0x81d6...fbb8::witness::cast_vote"
  ],
  "allowedTypeArguments": ["0x1::supra_coin::SupraCoin"],
  "allowedRecipients": ["0xabc..."],
  "maxTreasuryMove": "100000000",
  "cooldownSeconds": 21600,
  "stateFile": "~/.hoglet-signer/state.json",
  "dryRun": true,
  "privateKeyEnv": "HOGLET_SIGNER_PRIVATE_KEY"
}
```

Checks, in order:

1. The function id is in `allowedFunctions` (addresses are padded/lower-cased).
2. Every type argument is in `allowedTypeArguments`. Empty list = reject any.
3. Treasury proposals (`dao_proposals::propose_treasury_transfer[_coin]`)
   require `maxTreasuryMove`, reject a larger amount, and enforce
   `allowedRecipients`. An **empty** `allowedRecipients` blocks every treasury
   proposal; omit the field to allow any recipient (not recommended).
4. A policy with `maxTreasuryMove` cannot also allow generic builders
   (`herald::propose_script`, `herald::propose_standard`,
   `dao_proposals::propose_script_allow`): an amount cap cannot bound
   arbitrary execution. Remove the cap to opt into opaque proposals.
5. `payload.argumentTypes`, when present, must match the SDK's trusted
   registry; serialization always uses the registry, never the payload.
6. Only `propose_*` calls are rate-limited: `cooldownSeconds` (default 6 h)
   counts from the last successful proposal sent by this signer. This is the
   "one active proposal" guard. Votes and other allowed calls are not delayed.

The state file also acts as a lock (`state.json.lock`): two signer processes
cannot send at the same time. A lock older than 10 minutes is considered stale.

## What it does not do

- No HTTP port. A local process reads JSON from a file or stdin.
- No KMS/HSM. The key comes from the environment; for production, move the
  same interface behind KMS.
- No on-chain policy. A compromised host with the env key is out of scope.

The policy file and the state file must live outside the agent's writable
workspace (for example, `/etc/hoglet/signer.policy.json`, owned by the service
user and read-only to the agent). If the agent can rewrite its own policy, none
of the checks above mean anything.

## Development

```bash
pnpm --filter @hoglet/signer build
pnpm --filter @hoglet/signer test
```
