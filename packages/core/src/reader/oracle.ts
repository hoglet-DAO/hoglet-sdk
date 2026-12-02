import { ReaderContext, asNumber, asString, isZeroAddress, poolObject } from "./context.js";
import { fromQ64, fromRaw } from "../format.js";
import type {
  OracleStatus,
  OracleTwapPrice,
  OracleUsdPrice,
} from "../types.js";

function extractObjectAddress(value: unknown): string {
  if (value && typeof value === "object" && "inner" in value) {
    return asString((value as { inner: unknown }).inner);
  }
  return asString(value);
}

/**
 * Read-only views for the AMM on-chain TWAP oracle (`amm_oracle_v2`) and
 * USD price aggregator (`price_aggregator`).
 */
export class OracleReader extends ReaderContext {
  /**
   * Returns the USD price of a Fungible Asset via `price_aggregator::get_token_price_in_usd`.
   * Combines the AMM TWAP (vs anchor WSUP) with the Supra Oracle SUPRA/USD feed.
   */
  async getTokenPriceUsd(tokenAddress: string): Promise<OracleUsdPrice> {
    const result = await this.rpc.view<unknown>(
      this.ammFn("price_aggregator", "get_token_price_in_usd"),
      [tokenAddress],
    );
    const priceRaw = asString(result[0] ?? "0");
    const decimals = asNumber(result[1] ?? 0);
    return {
      token: tokenAddress,
      priceRaw,
      decimals,
      priceUsd: priceRaw === "0" ? "0" : fromRaw(priceRaw, decimals),
    };
  }

  /**
   * Returns the USD price of a legacy `Coin<CoinType>` via
   * `price_aggregator::get_coin_price_in_usd`.
   */
  async getCoinPriceUsd(coinType: string): Promise<OracleUsdPrice> {
    const result = await this.rpc.view<unknown>(
      this.ammFn("price_aggregator", "get_coin_price_in_usd"),
      [],
      [coinType],
    );
    const priceRaw = asString(result[0] ?? "0");
    const decimals = asNumber(result[1] ?? 0);
    return {
      token: coinType,
      priceRaw,
      decimals,
      priceUsd: priceRaw === "0" ? "0" : fromRaw(priceRaw, decimals),
    };
  }

  /**
   * Queries the TWAP price between `tokenIn` and `tokenOut` from `amm_oracle_v2`.
   * Uses `consult_router_fallback` by default to support multi-hop routes through
   * registered oracle router tokens.
   */
  async consultTwap(
    tokenIn: string,
    tokenOut: string,
    useRouterFallback = true,
  ): Promise<OracleTwapPrice> {
    const fn = useRouterFallback ? "consult_router_fallback" : "consult_v2";
    const raw = await this.viewOne(this.ammFn("amm_oracle_v2", fn), [
      poolObject(tokenIn),
      poolObject(tokenOut),
    ]);
    const priceQ64Raw = asString(raw ?? "0");
    return {
      tokenIn,
      tokenOut,
      priceQ64Raw,
      price: fromQ64(priceQ64Raw),
      usedFallback: useRouterFallback,
    };
  }

  /**
   * Returns the TWAP price of `token` in terms of the oracle anchor token
   * (`amm_oracle_v2::get_average_price_v2`).
   */
  async getAveragePriceV2(
    token: string,
  ): Promise<{ token: string; priceQ64Raw: string; price: string }> {
    const raw = await this.viewOne(
      this.ammFn("amm_oracle_v2", "get_average_price_v2"),
      [poolObject(token)],
    );
    const priceQ64Raw = asString(raw ?? "0");
    return {
      token,
      priceQ64Raw,
      price: fromQ64(priceQ64Raw),
    };
  }

  /**
   * Returns whether `amm_oracle_v2` is initialized, its anchor token, and the
   * list of intermediate router tokens used by `consult_router_fallback`.
   */
  async getOracleStatus(): Promise<OracleStatus> {
    const initialized = Boolean(
      await this.safeViewOne<boolean>(
        this.ammFn("amm_oracle_v2", "is_initialized"),
      ),
    );
    if (!initialized) {
      return { initialized: false, anchorToken: null, routerTokens: [] };
    }

    const [anchorRaw, lenRaw] = await Promise.all([
      this.safeViewOne(this.ammFn("amm_oracle_v2", "get_anchor_token")),
      this.safeViewOne(this.ammFn("amm_oracle_v2", "get_router_token_length")),
    ]);

    const anchorAddr = extractObjectAddress(anchorRaw);
    const length = asNumber(lenRaw ?? 0);
    const routerTokens = await Promise.all(
      Array.from({ length }, (_, idx) =>
        this.safeViewOne(this.ammFn("amm_oracle_v2", "get_router_token"), [
          String(idx),
        ]).then(extractObjectAddress),
      ),
    );

    return {
      initialized: true,
      anchorToken: isZeroAddress(anchorAddr) ? null : anchorAddr,
      routerTokens: routerTokens.filter((addr) => !isZeroAddress(addr)),
    };
  }
}
