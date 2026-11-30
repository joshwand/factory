import type { ProjectInfo } from "./types.js";

export type AlertSeverity = "error" | "warning" | "info";

export interface Alert {
  key: string;
  severity: AlertSeverity;
  text: string;
}

/** Warning kinds the daemon reports in `warnings`; each shows the server's message, which names the branch. */
export const WARNING_KIND_AUTO_COMMIT = "auto-commit";
export const WARNING_KIND_MAIN_OFF_BASE = "main-off-base";
const ERROR_KINDS: readonly string[] = [WARNING_KIND_MAIN_OFF_BASE];

/** Everything about a project that the board must show prominently. */
export function projectAlerts(project: ProjectInfo): Alert[] {
  const alerts: Alert[] = [];
  if (!project.enabled) {
    alerts.push({
      key: "disabled",
      severity: "error",
      text: `Project disabled: ${project.lastError ?? "configuration is invalid (no error recorded)"}`,
    });
  }
  switch (project.watcher) {
    case "down":
      alerts.push({
        key: "watcher",
        severity: "error",
        text: `Watcher is down: factory is not picking up tasks${project.lastError ? ` (${project.lastError})` : ""}`,
      });
      break;
    case "not-watched":
      alerts.push({ key: "watcher", severity: "warning", text: "Project is not being watched" });
      break;
    case undefined:
      alerts.push({ key: "watcher", severity: "info", text: "Watcher status unknown" });
      break;
    case "running":
      break;
  }
  for (const warning of project.warnings) {
    alerts.push({
      key: `warning:${warning.kind}`,
      severity: ERROR_KINDS.includes(warning.kind) ? "error" : "warning",
      text: warning.message,
    });
  }
  return alerts;
}
