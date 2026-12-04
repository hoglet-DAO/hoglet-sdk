import { ReaderContext, asNumber, asString } from "./context.js";
import type { ProposalDetails, VeInfo } from "../types.js";

export interface OnChainProposal {
  proposalId: number;
  proposer: string;
  startTime: string;
  endTime: string;
  eta: string;
  executed: boolean;
  canceled: boolean;
  state: number;
  status: string;
  forVotes: string;
  againstVotes: string;
  abstainVotes: string;
}

const PROPOSAL_STATUS = [
  "Pending",
  "Active",
  "Canceled",
  "Defeated",
  "Succeeded",
  "Queued",
  "Executed",
] as const;

export class GovernanceReader extends ReaderContext {
  /** Number of proposals ever created by this DAO (`charter::get_proposal_count`). */
  async getProposalCount(daoAddress: string): Promise<number> {
    const raw = await this.viewOne<number>(
      this.factory("charter", "get_proposal_count"),
      [daoAddress],
    );
    return asNumber(raw ?? 0);
  }

  /**
   * On-chain proposal history, newest first. IDs are sequential from 1, so
   * the last `limit` proposals are read directly. This is the fallback when
   * the indexer is unavailable; metadata URIs come from the index only.
   */
  async getProposalsOnChain(
    daoAddress: string,
    limit = 50,
  ): Promise<OnChainProposal[]> {
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      throw new Error(`limit must be a positive integer: ${limit}`);
    }
    const count = await this.getProposalCount(daoAddress);
    const first = Math.max(1, count - limit + 1);
    const proposals: OnChainProposal[] = [];
    for (let id = first; id <= count; id += 1) {
      const [details, state] = await Promise.all([
        this.getProposalDetails(daoAddress, id),
        this.getProposalState(daoAddress, id),
      ]);
      proposals.push({
        proposalId: id,
        ...details,
        state,
        status: PROPOSAL_STATUS[state] ?? `Unknown(${state})`,
      });
    }
    return proposals.reverse();
  }

  async getProposalDetails(
    daoAddress: string,
    proposalId: string | number,
  ): Promise<ProposalDetails> {
    const result = await this.rpc.view<unknown>(
      this.factory("ledger", "get_proposal_details"),
      [daoAddress, String(proposalId)],
    );
    return {
      proposer: asString(result[0]),
      startTime: asString(result[1]),
      endTime: asString(result[2]),
      eta: asString(result[3]),
      executed: result[4] === true,
      canceled: result[5] === true,
      forVotes: asString(result[6] ?? "0"),
      againstVotes: asString(result[7] ?? "0"),
      abstainVotes: asString(result[8] ?? "0"),
    };
  }

  async getProposalState(
    daoAddress: string,
    proposalId: string | number,
  ): Promise<number> {
    const raw = await this.viewOne(
      this.factory("ledger", "get_proposal_state"),
      [daoAddress, String(proposalId)],
    );
    return asNumber(raw ?? 0);
  }

  async getTotalLocked(daoAddress: string): Promise<string> {
    const raw = await this.safeViewOne(
      this.factory("legacy", "get_total_locked"),
      [daoAddress],
    );
    return asString(raw ?? "0");
  }

  /** Total active veToken voting power across the DAO at the current epoch. */
  async getTotalVotingPower(daoAddress: string): Promise<string> {
    const raw = await this.safeViewOne(
      this.factory("legacy", "get_total_voting_power"),
      [daoAddress],
    );
    return asString(raw ?? "0");
  }

  /** Total active veToken voting power across the DAO at a given snapshot epoch. */
  async getTotalVotingPowerAt(
    daoAddress: string,
    epoch: string | number,
  ): Promise<string> {
    const raw = await this.safeViewOne(
      this.factory("legacy", "get_total_voting_power_at"),
      [daoAddress, String(epoch)],
    );
    return asString(raw ?? "0");
  }

  async getVotingPowerAt(
    veTokenAddress: string,
    epoch: string | number,
  ): Promise<string> {
    const raw = await this.safeViewOne(
      this.factory("legacy", "get_voting_power_at"),
      [veTokenAddress, String(epoch)],
    );
    return asString(raw ?? "0");
  }

  async getVeInfo(
    veTokenAddress: string,
    daoAddress: string,
  ): Promise<VeInfo> {
    const result = await this.rpc.view<unknown>(
      this.factory("legacy", "ve_info"),
      [veTokenAddress, daoAddress],
    );
    return {
      exists: result[0] === true,
      lockedAmount: asString(result[1] ?? "0"),
      endEpoch: asString(result[2] ?? "0"),
      isDelegated: result[3] === true,
    };
  }

  async getCreationFee(): Promise<string> {
    const raw = await this.viewOne(this.factory("petra", "get_creation_fee"), []);
    return asString(raw ?? "0");
  }
}
