import type { BacklogAdapter } from "@factory/core";
import type { Logger } from "./logger.js";

/** Replays the Backlog writes held while main was off its base branch and logs what happened, including a failed replay. */
export async function replayHeldWrites(adapter: BacklogAdapter, mainPath: string, log: Logger): Promise<void> {
  const flush = await adapter.flushHeld();
  if (flush.error !== undefined) {
    log.error("could not apply Backlog writes held while main was off its base branch; they stay queued until the next write", {
      path: mainPath,
      flushed: flush.flushed,
      remaining: flush.remaining,
      error: flush.error instanceof Error ? flush.error.message : String(flush.error),
    });
  } else if (flush.flushed > 0) {
    log.info("applied Backlog writes held while main was off its base branch", { path: mainPath, flushed: flush.flushed });
  }
}
