import { resolveConfig, type HogletConfig } from "@hoglet/core";
import type { TxPayload } from "../payload.js";
import { argTypesFor } from "../signatures.js";

/**
 * Shared transaction-building state. The SDK never signs and never holds
 * keys: builders return an unsigned payload for a wallet or bot signer.
 */
export class TxBuilderBase {
  readonly config: HogletConfig;

  constructor(config: HogletConfig = resolveConfig()) {
    this.config = config;
  }

  private build(
    functionId: string,
    args: unknown[],
    typeArguments: string[],
  ): TxPayload {
    return {
      function: functionId,
      typeArguments,
      functionArguments: args,
      argumentTypes: argTypesFor(functionId),
    };
  }

  protected factory(
    module: string,
    fn: string,
    args: unknown[],
    typeArguments: string[] = [],
  ): TxPayload {
    return this.build(
      `${this.config.contracts.daoFactory}::${module}::${fn}`,
      args,
      typeArguments,
    );
  }

  protected router(
    module: string,
    fn: string,
    args: unknown[],
    typeArguments: string[] = [],
  ): TxPayload {
    return this.build(
      `${this.config.contracts.daoRouter}::${module}::${fn}`,
      args,
      typeArguments,
    );
  }

  protected launcherFn(
    module: string,
    fn: string,
    args: unknown[],
  ): TxPayload {
    return this.build(
      `${this.config.contracts.launcher}::${module}::${fn}`,
      args,
      [],
    );
  }

  protected vaultFn(module: string, fn: string, args: unknown[]): TxPayload {
    return this.build(
      `${this.config.contracts.vault}::${module}::${fn}`,
      args,
      [],
    );
  }

  protected ammFn(module: string, fn: string, args: unknown[]): TxPayload {
    return this.build(
      `${this.config.contracts.ammRouter}::${module}::${fn}`,
      args,
      [],
    );
  }

  /** Framework calls (e.g. `0x1::multisig_account`). */
  protected frameworkFn(
    module: string,
    fn: string,
    args: unknown[],
    typeArguments: string[] = [],
  ): TxPayload {
    return this.build(`0x1::${module}::${fn}`, args, typeArguments);
  }
}
