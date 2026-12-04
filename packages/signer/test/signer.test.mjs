import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  acquireLock,
  assertPayloadAllowed,
  assertProposalCooldown,
  isProposalFunction,
  normalizeFunctionId,
  parsePolicy,
  readState,
  writeState,
} from "../dist/index.js";

const ROUTER = "0x81d6612bb40d99e79fa99114a82953a3a19971b37b147ea269ce4a535288fbb8";
const DAO = "0x1111111111111111111111111111111111111111111111111111111111111111";
const VETOKEN = "0x2222222222222222222222222222222222222222222222222222222222222222";
const ASSET = "0x3333333333333333333333333333333333333333333333333333333333333333";
const RECIPIENT = "0x4444444444444444444444444444444444444444444444444444444444444444";
const OTHER = "0x5555555555555555555555555555555555555555555555555555555555555555";

const TREASURY_FN = `${ROUTER}::dao_proposals::propose_treasury_transfer`;
const TREASURY_COIN_FN = `${ROUTER}::dao_proposals::propose_treasury_transfer_coin`;
const VOTE_FN = `${ROUTER}::witness::cast_vote`;

function treasuryPayload(amount, recipient = RECIPIENT) {
  return {
    function: TREASURY_FN,
    typeArguments: [],
    functionArguments: [VETOKEN, DAO, "title", "0xdeadbeef", ASSET, recipient, amount],
    argumentTypes: [
      "address",
      "address",
      "0x1::string::String",
      "vector<u8>",
      "address",
      "address",
      "u64",
    ],
  };
}

function basePolicy(overrides = {}) {
  return parsePolicy({
    network: "testnet",
    allowedFunctions: [TREASURY_FN, TREASURY_COIN_FN, VOTE_FN],
    maxTreasuryMove: "100",
    allowedRecipients: [RECIPIENT],
    cooldownSeconds: 60,
    ...overrides,
  });
}

test("policy rejects an embedded key", () => {
  assert.throws(
    () => parsePolicy({ network: "testnet", allowedFunctions: [VOTE_FN], privateKey: "0x00" }),
    /must not contain "privateKey"/,
  );
});

test("policy rejects a treasury cap next to an opaque proposal builder", () => {
  assert.throws(
    () =>
      parsePolicy({
        network: "testnet",
        allowedFunctions: [`${ROUTER}::herald::propose_script`],
        maxTreasuryMove: "100",
      }),
    /cannot bound herald::propose_script/,
  );
});

test("policy rejects an unknown function", () => {
  const policy = basePolicy();
  const payload = {
    function: `${ROUTER}::dao_proposals::propose_nft_transfer`,
    typeArguments: [],
    functionArguments: [VETOKEN, DAO, "title", "0xdeadbeef", ASSET, RECIPIENT],
  };
  assert.throws(() => assertPayloadAllowed(payload, policy), /not allowed by policy/);
});

test("forged argumentTypes are rejected against the SDK registry", () => {
  const policy = basePolicy();
  const forged = {
    ...treasuryPayload("10"),
    argumentTypes: ["u64", "u64", "u64", "u64", "u64", "u64", "u64"],
  };
  assert.throws(
    () => assertPayloadAllowed(forged, policy),
    /do not match the registered signature/,
  );
});

test("policy rejects a type argument that is not allowlisted", () => {
  const policy = basePolicy({ allowedTypeArguments: ["0x1::supra_coin::SupraCoin"] });
  const call = {
    function: `${ROUTER}::dao_proposals::propose_treasury_transfer_coin`,
    typeArguments: ["0x1::supra_coin::SupraCoin"],
    functionArguments: [VETOKEN, DAO, "title", "0xdeadbeef", RECIPIENT, "10"],
    argumentTypes: ["address", "address", "0x1::string::String", "vector<u8>", "address", "u64"],
  };
  assert.ok(assertPayloadAllowed(call, policy).treasury);
  assert.throws(
    () => assertPayloadAllowed({ ...call, typeArguments: ["0x9::fake::Fake"] }, policy),
    /type argument not allowed/,
  );
});

test("treasury proposals require maxTreasuryMove", () => {
  const policy = basePolicy({ maxTreasuryMove: undefined });
  assert.throws(
    () => assertPayloadAllowed(treasuryPayload("1"), policy),
    /maxTreasuryMove is required/,
  );
});

test("treasury amount above the cap is rejected", () => {
  const policy = basePolicy();
  assert.throws(
    () => assertPayloadAllowed(treasuryPayload("101"), policy),
    /exceeds maxTreasuryMove/,
  );
  assert.equal(
    assertPayloadAllowed(treasuryPayload("100"), policy).treasury.amount,
    100n,
  );
});

test("treasury recipient outside the allow-list is rejected", () => {
  const policy = basePolicy();
  assert.throws(
    () => assertPayloadAllowed(treasuryPayload("10", OTHER), policy),
    /recipient not allowed/,
  );
  assert.throws(
    () => assertPayloadAllowed(treasuryPayload("10"), basePolicy({ allowedRecipients: [] })),
    /recipient not allowed/,
  );
});

test("function ids are compared with a padded address", () => {
  assert.equal(
    normalizeFunctionId("0x81d6::dao_proposals::propose_treasury_transfer"),
    `0x${"0".repeat(60)}81d6::dao_proposals::propose_treasury_transfer`,
  );
  assert.equal(normalizeFunctionId(TREASURY_FN), TREASURY_FN);
  assert.equal(isProposalFunction(TREASURY_FN), true);
  assert.equal(isProposalFunction(VOTE_FN), false);
});

test("cooldown blocks a second proposal until it expires", () => {
  const policy = basePolicy();
  const now = Date.now();
  assert.throws(
    () =>
      assertProposalCooldown(
        { lastProposalAt: new Date(now - 1_000).toISOString() },
        policy,
        now,
      ),
    /cooldown active/,
  );
  assert.doesNotThrow(() =>
    assertProposalCooldown(
      { lastProposalAt: new Date(now - 120_000).toISOString() },
      policy,
      now,
    ),
  );
});

test("state round-trips and the lock is exclusive", () => {
  const dir = mkdtempSync(join(tmpdir(), "hoglet-signer-"));
  const stateFile = join(dir, "state.json");
  try {
    assert.deepEqual(readState(stateFile), {});
    writeState(stateFile, { lastTxHash: "0xabc" });
    assert.equal(readState(stateFile).lastTxHash, "0xabc");

    const release = acquireLock(stateFile);
    assert.throws(() => acquireLock(stateFile), /another signer run/);
    release();
    assert.doesNotThrow(() => acquireLock(stateFile)());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
