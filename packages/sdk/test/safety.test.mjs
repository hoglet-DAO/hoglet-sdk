import test from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_ARGS_COMMITMENT,
  HogletTx,
  simulationSucceeded,
  u64,
} from "../dist/index.js";
import { resolveConfig } from "@hoglet/core";

const config = resolveConfig({ network: "mainnet" });
const tx = new HogletTx(config);

test("u64 rejects unsafe JS numbers instead of silently rounding", () => {
  assert.throws(
    () => u64(31547081117835000),
    /safe integer|string or bigint/,
  );
  assert.equal(u64("31547081117835000"), "31547081117835000");
  assert.equal(u64(31547081117835000n), "31547081117835000");
});

test("static script proposals use keccak256(empty), not an empty string", () => {
  assert.equal(
    EMPTY_ARGS_COMMITMENT,
    "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470",
  );
  const payload = tx.proposeStaticScript("0x1", "0x2", "Static", "0xbeef", 7);
  assert.deepEqual(payload.functionArguments, [
    "0x1",
    "0x2",
    "Static",
    "0xbeef",
    "7",
    EMPTY_ARGS_COMMITMENT,
  ]);
});

test("simulation treats VM aborts and success:false as failures", () => {
  assert.equal(simulationSucceeded({ success: true }, true), true);
  assert.equal(simulationSucceeded({ success: false }, true), false);
  assert.equal(
    simulationSucceeded({ vm_status: "Move abort: 0x10005" }, true),
    false,
  );
  assert.equal(
    simulationSucceeded({ message: "Move VM error: abort" }, true),
    false,
  );
  assert.equal(simulationSucceeded({}, false), false);
});
