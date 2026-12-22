# Inspect a reopened problem

Use a fresh isolated Factory with the built candidate. From the checkout root run the following once.

```sh
bash .claude/skills/verify-factory/scripts/launch.sh --no-build
. "$(bash .claude/skills/verify-factory/scripts/state-path.sh)"
node demo/inspector/seed.mjs "$FACTORY_HOME"
FACTORY_HOME="$FACTORY_HOME" node packages/daemon/dist/cli.js open
```

In vf-demo, open TASK-5. The latest run is deliberately empty. Select run 1 and open Statements. Its direct route is `/p/vf-demo/t/TASK-5?run=1&statement=s1`.

The example is synthetic. The problem s1 was closed by s2 and reopened by s3. Check that the current state links to s3, follow either verdict back to s1, expand Stored JSON and use Locate in Evidence. No historical prompt capture is implied. The scratch example has no code diff.
