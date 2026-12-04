import { baseUrl } from "./http/auth.js";
import { type InstanceInfo, isLiveInstance, readInstance } from "./instance.js";

/** Raised when the running factoryd cannot be found or reached; the message is for the user. */
export class FactorydConnectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FactorydConnectError";
  }
}

/** Where and how to call the running factoryd's API. */
export interface FactorydEndpoint {
  origin: string;
  port: number;
  token: string;
}

/** Reads factoryd.json and checks the named process is a live factoryd that has published its port and token. */
export async function findFactorydEndpoint(
  home: string,
  isLive: (info: InstanceInfo) => Promise<boolean> = isLiveInstance,
): Promise<FactorydEndpoint> {
  const info = await readInstance(home);
  if (!info) throw new FactorydConnectError("factoryd is not running (no factoryd.json); start it with `factory start`");
  if (!(await isLive(info))) {
    throw new FactorydConnectError(`factoryd.json names pid ${info.pid}, which is not a running factoryd`);
  }
  if (info.port === undefined || info.token === undefined) {
    throw new FactorydConnectError("factoryd.json has no port or token; factoryd is still starting (retry shortly)");
  }
  return { origin: baseUrl(info.port), port: info.port, token: info.token };
}

/** Calls the factoryd API with the bearer token and a matching Origin; network failures become FactorydConnectError. */
export async function callFactoryd(
  endpoint: FactorydEndpoint,
  method: "GET" | "POST",
  apiPath: string,
  options: { body?: unknown; fetchFn?: typeof fetch } = {},
): Promise<Response> {
  try {
    return await (options.fetchFn ?? fetch)(`${endpoint.origin}${apiPath}`, {
      method,
      headers: {
        Authorization: `Bearer ${endpoint.token}`,
        Origin: endpoint.origin,
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
  } catch (err) {
    throw new FactorydConnectError(`could not reach factoryd on port ${endpoint.port}: ${(err as Error).message}`);
  }
}

/** The server's error message from a failed response, or a status line when the body has none. */
export async function responseErrorMessage(response: Response): Promise<string> {
  const body = (await response.json().catch(() => undefined)) as { error?: { message?: string } } | undefined;
  return body?.error?.message ?? `factoryd answered ${response.status}`;
}
