import test from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_ARGS_COMMITMENT,
  HogletTx,
  serializeArgsHex,
  simulateEntryFunction,
} from "../dist/index.js";
import { resolveConfig } from "@hoglet/core";

const config = resolveConfig({ network: "mainnet" });
const tx = new HogletTx(config);
const A = "0x808ac527a8af1d0234acb5be7f97703aa6b739b1ff2c6ce11a03e14267945b5e";
const B = "0x3db05342523bd72817b09f264761a7621eeb21d0960d9676ba5ce14651b17c43";

test("castVote serializes address, address, u64, u8", () => {
  const payload = tx.castVote(A, B, 5, 1);
  assert.deepEqual(payload.argumentTypes, ["address", "address", "u64", "u8"]);
  const args = serializeArgsHex(payload);
  assert.equal(args.length, 4);
  assert.equal(args[0], `0x${A.slice(2).padStart(64, "0")}`);
  assert.equal(args[2], "0x0500000000000000");
  assert.equal(args[3], "0x01");
});

test("proposeScript serializes the description and the 32-byte commitment", () => {
  const payload = tx.proposeScript(A, B, "Title", "0xbeef", 7, EMPTY_ARGS_COMMITMENT);
  assert.deepEqual(payload.argumentTypes, [
    "address",
    "address",
    "0x1::string::String",
    "vector<u8>",
    "u64",
    "vector<u8>",
  ]);
  const args = serializeArgsHex(payload);
  assert.equal(args[2], "0x055469746c65"); // "Title"
  assert.equal(args[3], "0x02beef");
  assert.equal(args[4], "0x0700000000000000");
  assert.equal(args[5], `0x20${EMPTY_ARGS_COMMITMENT.slice(2)}`);
});

test("proposeStaticScript uses the empty commitment", () => {
  const payload = tx.proposeStaticScript(A, B, "Static", "0xbeef", 7);
  const args = serializeArgsHex(payload);
  assert.equal(args[5], `0x20${EMPTY_ARGS_COMMITMENT.slice(2)}`);
});

test("vault deploy serializes nested byte vectors", () => {
  const payload = tx.vault.deployAutonomousContract({
    label: "pkg",
    metadata: "0x00",
    modules: [new Uint8Array([1, 2])],
    owner: "0x0",
  });
  assert.deepEqual(payload.argumentTypes, [
    "vector<u8>",
    "vector<u8>",
    "vector<vector<u8>>",
    "address",
  ]);
  const args = serializeArgsHex(payload);
  assert.equal(args[0], "0x03706b67"); // length 3 + "pkg"
  assert.equal(args[2], "0x01020102"); // 1 vector, length 2, 01 02
});

test("lock builders use the Move signatures", () => {
  const create = tx.createLock(A, 1000, 4);
  assert.deepEqual(create.argumentTypes, ["address", "u64", "u64"]);
  const fromCoins = tx.createLockFromCoins(1000, 4, "0x1::supra_coin::SupraCoin");
  assert.deepEqual(fromCoins.argumentTypes, ["u64", "u64"]);
  assert.deepEqual(serializeArgsHex(fromCoins), [
    "0xe803000000000000",
    "0x0400000000000000",
  ]);
});

test("amm, farm, gauges, launcher, boost and oracle signatures are registered", () => {
  assert.deepEqual(
    tx.amm.swapExactTokensForTokens({
      amountIn: 10,
      minAmountOut: 9,
      path: [B, A],
      to: A,
      deadline: 1000,
    }).argumentTypes,
    ["u64", "u64", "vector<address>", "address", "u64"],
  );
  assert.deepEqual(tx.farm.stakeFarm({ creator: A, stakeToken: A, rewardToken: B, amount: 1 }).argumentTypes, [
    "address",
    "address",
    "address",
    "u64",
  ]);
  assert.deepEqual(tx.gauges.voteGauges(A, B, [1], [1]).argumentTypes, [
    "address",
    "address",
    "vector<u64>",
    "vector<u64>",
  ]);
  assert.equal(tx.launcher.deployToken({
    raising: 1,
    name: "N",
    symbol: "S",
    uri: "u",
    quoteAddress: B,
  }).argumentTypes.length, 9);
  assert.deepEqual(tx.boost.setCollectionBoost(A, 100).argumentTypes, [
    "address",
    "u64",
  ]);
  assert.deepEqual(tx.updateOraclePair(A, B).argumentTypes, [
    "address",
    "address",
  ]);
  assert.equal(tx.zap.buyAndLockFas({
    govToken: A,
    amount: 1,
    minAmountOut: 1,
    path: [B, A],
    lockEpochs: 4,
  }).argumentTypes.length, 6);
});

test("unregistered signatures fail instead of guessing", async () => {
  const payload = {
    function: "0x1::unknown::fn",
    typeArguments: [],
    functionArguments: [1],
  };
  assert.throws(
    () => serializeArgsHex(payload),
    /No argument types registered/,
  );
  await assert.rejects(
    () => simulateEntryFunction(config, A, payload),
    /no argument types registered/i,
  );
});
