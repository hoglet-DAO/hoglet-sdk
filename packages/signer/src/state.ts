import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import type { SignerPolicy } from "./policy.js";

export interface SignerState {
  lastProposalAt?: string;
  lastProposalFunction?: string;
  lastTxHash?: string;
}

export function resolveStateFile(policy: SignerPolicy): string {
  const configured = policy.stateFile ?? join(homedir(), ".hoglet-signer", "state.json");
  return configured.startsWith("~/")
    ? join(homedir(), configured.slice(2))
    : configured;
}

export function readState(file: string): SignerState {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as SignerState)
      : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

export function writeState(file: string, state: SignerState): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
}

/**
 * One send at a time. The lock is a file created with O_EXCL; a crashed run
 * leaves it behind, so a stale lock older than `staleMs` is reclaimed.
 */
export function acquireLock(
  stateFile: string,
  staleMs = 10 * 60_000,
): () => void {
  const lockFile = `${stateFile}.lock`;
  mkdirSync(dirname(lockFile), { recursive: true });

  const create = () => {
    const fd = openSync(lockFile, "wx", 0o600);
    writeSync(fd, `${process.pid}\n`);
    closeSync(fd);
  };

  try {
    create();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const age = Date.now() - statSync(lockFile).mtimeMs;
    if (age < staleMs) {
      throw new Error(
        `another signer run holds ${lockFile} (${Math.round(age / 1000)}s old)`,
      );
    }
    unlinkSync(lockFile);
    create();
  }

  return () => {
    try {
      unlinkSync(lockFile);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  };
}

/** Throws while the last `propose_*` submission is still cooling down. */
export function assertProposalCooldown(
  state: SignerState,
  policy: SignerPolicy,
  nowMs = Date.now(),
): void {
  if (!state.lastProposalAt) return;
  const last = Date.parse(state.lastProposalAt);
  if (!Number.isFinite(last)) return;
  const cooldown = (policy.cooldownSeconds ?? 21_600) * 1000;
  const remaining = cooldown - (nowMs - last);
  if (remaining > 0) {
    throw new Error(
      `proposal cooldown active: ${Math.ceil(remaining / 1000)}s remaining (last ${state.lastProposalFunction ?? "proposal"} at ${state.lastProposalAt})`,
    );
  }
}
