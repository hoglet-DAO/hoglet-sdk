import { TxBuilderBase } from "./base.js";
import { address, type TxPayload } from "../payload.js";

/**
 * Transaction builders for the AMM TWAP oracle keeper (`oracle_keepers`).
 */
export class OracleTx extends TxBuilderBase {
  /**
   * Permissionless keeper: updates the TWAP cumulative observation for a token
   * pair in `amm_oracle_v2` via `oracle_keepers::call_update_by_address`.
   */
  updateOraclePair(tokenA: string, tokenB: string): TxPayload {
    return this.ammFn("oracle_keepers", "call_update_by_address", [
      address(tokenA),
      address(tokenB),
    ]);
  }
}
