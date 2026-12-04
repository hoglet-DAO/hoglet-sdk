import { toBytesHex } from "@hoglet/core";
import { TxBuilderBase } from "./base.js";
import { argTypesFor } from "../signatures.js";
import { u64, u8, type Bytes, type TxPayload } from "../payload.js";

export interface SubmitScriptParams {
  /** 32-byte execution hash (raw hex or bytes). */
  executionHash: Bytes;
  /** IPFS CID of the source. */
  sourceCid: string;
  category: number;
  hasArgs: boolean;
}

function bytesArg(value: Bytes): string {
  if (value instanceof Uint8Array) return toBytesHex(value);
  const text = value.trim();
  if (/^0x[0-9a-fA-F]*$/.test(text)) return text.toLowerCase();
  return toBytesHex(text);
}

/** `dao_scripts::library` and per-DAO allow-list (`vault`). */
export class ScriptsTx extends TxBuilderBase {
  private library(fn: string, args: unknown[]): TxPayload {
    const functionId = `${this.config.contracts.daoScripts}::library::${fn}`;
    return {
      function: functionId,
      typeArguments: [],
      functionArguments: args,
      argumentTypes: argTypesFor(functionId),
    };
  }

  private scriptVault(fn: string, args: unknown[]): TxPayload {
    const functionId = `${this.config.contracts.daoScripts}::vault::${fn}`;
    return {
      function: functionId,
      typeArguments: [],
      functionArguments: args,
      argumentTypes: argTypesFor(functionId),
    };
  }

  /** Permissionless; pays the anti-spam fee configured on-chain. */
  submitScript(params: SubmitScriptParams): TxPayload {
    const hash = bytesArg(params.executionHash);
    if (hash.length !== 66) {
      throw new Error("executionHash must be 32 bytes (0x + 64 hex chars)");
    }
    return this.library("submit_script", [
      hash,
      params.sourceCid,
      u8(params.category),
      params.hasArgs,
    ]);
  }

  /**
   * DAO-vault primitive. `vault::add` requires the DAO's own signer, so a
   * normal wallet cannot submit this directly. For governance, use
   * `proposeScriptAllow(...)` and let the DAO execute it.
   */
  approveScript(scriptId: string | number | bigint): TxPayload {
    return this.scriptVault("add", [u64(scriptId)]);
  }

  /** DAO-vault primitive; same constraint as `approveScript`. */
  removeScriptApproval(scriptId: string | number | bigint): TxPayload {
    return this.scriptVault("remove", [u64(scriptId)]);
  }
}
