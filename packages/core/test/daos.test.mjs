import test from "node:test";
import assert from "node:assert/strict";
import { DaosReader, resolveConfig } from "../dist/index.js";

const DAO = "0xe1ea5cbe483b28a88b28d5d2cb1cdf48062e6bc5a77ba21d7b4330e756e0820b";
const TOKEN = "0xf199782bff16646c43de02fe1ca4244def5ea7abe0796a4f45002795e6f6ca35";

test("getDao searches the index by DAO address instead of the first page", async () => {
  const reader = new DaosReader(resolveConfig({ network: "mainnet" }));
  let captured;

  reader.getTokenMetadata = async () => ({
    address: TOKEN,
    queriedAddress: TOKEN,
    name: "Supra Spike",
    symbol: "SPIKE",
    decimals: 3,
    iconUri: null,
  });
  reader.getDaoStatus = async () => ({
    daoAddress: DAO,
    isActive: true,
    isBlessed: true,
    isInflationary: false,
    status: "static_blessed",
    guardian: null,
    curator: null,
    note: "",
  });
  reader.api.daos.getDaos = async (params) => {
    captured = params;
    return [
      {
        daoAddress: DAO,
        creatorAddress: "0x2ff2ca7683cde2e2d4acb53c3e1c52114b4f8a80a86bac2a065a6d487436ac1d",
        totalValueLocked: "56229.11",
        isPaused: false,
      },
    ];
  };

  const dao = await reader.getDao(TOKEN);
  assert.deepEqual(captured, { search: DAO, limit: 5 });
  assert.equal(dao.daoAddress, DAO);
  assert.equal(dao.symbol, "SPIKE");
  assert.equal(dao.creatorAddress, "0x2ff2ca7683cde2e2d4acb53c3e1c52114b4f8a80a86bac2a065a6d487436ac1d");
});
