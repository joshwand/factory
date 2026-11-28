import { CORE_NAME } from "@factory/core";

export const DAEMON_NAME = "@factory/daemon";

export function describeDaemon(): string {
  return `${DAEMON_NAME} using ${CORE_NAME}`;
}
