#!/usr/bin/env node
import { parseArgs } from "node:util";
import { FixtureError, exportFixture, loadFixture } from "./fixture.js";

const USAGE = `usage:
  fixture-cli.js export --home DIR --project DIR --out DIR [--run ID ...]   copy a scratch home's runs into a fixture folder
  fixture-cli.js load   --home DIR --project DIR --fixture DIR              insert a fixture into a scratch home (daemon stopped)
The home must not be ~/.factory.`;

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  if (command !== "export" && command !== "load") {
    console.error(USAGE);
    return command === "-h" || command === "--help" ? 0 : 2;
  }
  const { values } = parseArgs({
    args: rest,
    options: {
      home: { type: "string" },
      project: { type: "string" },
      out: { type: "string" },
      fixture: { type: "string" },
      run: { type: "string", multiple: true },
    },
  });
  try {
    if (!values.home || !values.project) throw new FixtureError("--home and --project are required");
    if (command === "export") {
      if (!values.out) throw new FixtureError("--out is required");
      const runIds = values.run?.map(Number);
      const summary = exportFixture({ home: values.home, projectPath: values.project, outDir: values.out, ...(runIds ? { runIds } : {}) });
      console.log(JSON.stringify(summary, null, 2));
    } else {
      if (!values.fixture) throw new FixtureError("--fixture is required");
      const summary = loadFixture({ home: values.home, projectPath: values.project, fixtureDir: values.fixture });
      console.log(JSON.stringify(summary));
    }
    return 0;
  } catch (err) {
    console.error(`fixture: ${(err as Error).message}`);
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
