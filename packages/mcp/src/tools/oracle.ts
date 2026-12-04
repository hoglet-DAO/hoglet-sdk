import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { zAddress, err, ok, reader } from "../context.js";

export function registerOracleTools(server: McpServer): void {
  server.tool(
    "get_token_price_usd",
    "On-chain USD price for an FA token via price_aggregator::get_token_price_in_usd (AMM TWAP + Supra Oracle SUPRA/USD).",
    {
      token: z.string().describe("FA metadata address (or 0xa / WSUP for SUPRA)"),
    },
    async ({ token }) => {
      try {
        return ok({ price: await reader.getTokenPriceUsd(token) });
      } catch (error) {
        return err(error);
      }
    },
  );

  server.tool(
    "get_coin_price_usd",
    "On-chain USD price for a legacy Coin<CoinType> via price_aggregator::get_coin_price_in_usd.",
    {
      coinType: z.string().describe("Move CoinType struct tag, e.g. 0x1::supra_coin::SupraCoin"),
    },
    async ({ coinType }) => {
      try {
        return ok({ price: await reader.getCoinPriceUsd(coinType) });
      } catch (error) {
        return err(error);
      }
    },
  );

  server.tool(
    "consult_oracle_twap",
    "Query on-chain TWAP price from amm_oracle_v2 (Q64.64 raw and decoded decimal).",
    {
      tokenIn: zAddress.describe("Input FA metadata address"),
      tokenOut: zAddress.describe("Output FA metadata address"),
      useRouterFallback: z
        .boolean()
        .optional()
        .describe("If true (default), falls back to routing via registered oracle router tokens"),
    },
    async ({ tokenIn, tokenOut, useRouterFallback }) => {
      try {
        const twap = await reader.consultTwap(
          tokenIn,
          tokenOut,
          useRouterFallback ?? true,
        );
        return ok({ twap });
      } catch (error) {
        return err(error);
      }
    },
  );

  server.tool(
    "get_oracle_status",
    "Inspect amm_oracle_v2 initialization state, anchor token, and registered router tokens.",
    {},
    async () => {
      try {
        return ok({ oracle: await reader.getOracleStatus() });
      } catch (error) {
        return err(error);
      }
    },
  );
}
