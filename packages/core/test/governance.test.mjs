import test from "node:test";
import assert from "node:assert/strict";
import { GovernanceReader, resolveConfig } from "../dist/index.js";

const DAO = "0xe1ea5cbe483b28a88b28d5d2cb1cdf48062e6bc5a77ba21d7b4330e756e0820b";

test("getProposalsOnChain reads the newest sequential proposal IDs", async () => {
  const reader = new GovernanceReader(resolveConfig({ network: "mainnet" }));
  const detailIds = [];

  reader.rpc.view = async (functionId, args) => {
    if (functionId.endsWith("::charter::get_proposal_count")) return [3];
    if (functionId.endsWith("::ledger::get_proposal_details")) {
      detailIds.push(Number(args[1]));
      return ["0xabc", "100", "200", "0", false, false, "10", "2", "1"];
    }
    if (functionId.endsWith("::ledger::get_proposal_state")) return [1];
    throw new Error(`unexpected view: ${functionId}`);
  };

  const proposals = await reader.getProposalsOnChain(DAO, 2);

  assert.deepEqual(detailIds.sort(), [2, 3]);
  assert.deepEqual(proposals.map((p) => p.proposalId), [3, 2]);
  assert.equal(proposals[0].status, "Active");
  assert.equal(proposals[0].proposer, "0xabc");
  assert.equal(proposals[0].forVotes, "10");
  assert.equal(proposals[0].abstainVotes, "1");
});

test("getProposalsOnChain rejects a non-positive limit", async () => {
  const reader = new GovernanceReader(resolveConfig({ network: "mainnet" }));
  await assert.rejects(() => reader.getProposalsOnChain(DAO, 0), /positive integer/);
});
