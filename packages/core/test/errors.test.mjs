import test from "node:test";
import assert from "node:assert/strict";
import { RpcClient, isMoveAbort, resolveConfig } from "../dist/index.js";

test("isMoveAbort distinguishes VM aborts from transport failures", () => {
  assert.equal(isMoveAbort(new Error("HTTP 500: Move VM error: abort 5")), true);
  assert.equal(isMoveAbort(new Error("HTTP 500: upstream timeout")), false);
  assert.equal(isMoveAbort(new Error("HTTP 404: not found")), false);
});

test("getResource returns null on 404 but rethrows 500", async () => {
  const config = resolveConfig({ network: "mainnet" });
  const rpc = new RpcClient(config);
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("missing", { status: 404 });
    assert.equal(await rpc.getResource("0x1", "0x1::x::Y"), null);

    globalThis.fetch = async () => new Response("rpc down", { status: 500 });
    await assert.rejects(() => rpc.getResource("0x1", "0x1::x::Y"), /HTTP 500/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
