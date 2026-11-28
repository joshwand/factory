import { createServer } from "node:net";

export const DEV_SERVER_HOST = "127.0.0.1";

/** Asks the OS for a free TCP port on the loopback interface, then releases it. */
export function allocateFreePort(host: string = DEV_SERVER_HOST): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, host, () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        server.close(() => reject(new Error("could not read allocated port")));
        return;
      }
      server.close((err) => (err ? reject(err) : resolve(address.port)));
    });
  });
}
