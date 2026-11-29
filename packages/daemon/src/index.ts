import { CORE_NAME } from "@factory/core";

export const DAEMON_NAME = "@factory/daemon";

export function describeDaemon(): string {
  return `${DAEMON_NAME} using ${CORE_NAME}`;
}

export * from "./config-watcher.js";
export * from "./factoryd.js";
export * from "./http/index.js";
export * from "./instance.js";
export * from "./logger.js";
export * from "./open.js";
export * from "./orphans.js";
export * from "./process-info.js";
export * from "./projects-config.js";
export * from "./projects-sync.js";
export * from "./prune.js";
export * from "./shutdown.js";
export * from "./version.js";
