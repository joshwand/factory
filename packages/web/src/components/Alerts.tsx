import type { Alert } from "../lib/warnings.js";

/** A list of project alerts, styled by severity. */
export function Alerts(props: { alerts: Alert[] }) {
  if (props.alerts.length === 0) return null;
  return (
    <ul className="alerts">
      {props.alerts.map((alert) => (
        <li key={alert.key} className={`alert alert-${alert.severity}`}>
          {alert.text}
        </li>
      ))}
    </ul>
  );
}
