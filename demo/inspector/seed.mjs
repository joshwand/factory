// A synthetic, reproducible inspector example for a fresh verify-factory home.
import { Store } from "../../packages/core/dist/index.js";
import { realpathSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const home = realpathSync(process.argv[2]);
if (!/^\/private\/tmp\/verify-factory\/runs\/[0-9-]+\/home$/.test(home)) throw Error("Use a scratch verify-factory home");
const store = Store.open(join(home, "state.db"));
const p = store.db.prepare("SELECT id FROM projects WHERE slug = 'vf-demo'").get();
if (!p || store.db.prepare("SELECT 1 FROM runs").get()) throw Error("Use a new scratch project");
const create = () => store.createRun({projectId:p.id, taskId:"TASK-5", state:"done", factoryVersion:"inspector-example"});
const run = create();
function add(round,role,rows) {
  store.updateRun(run.id,{round});
  const step = store.createStep({runId:run.id,role,state:"done",startedAt:Date.now()});
  store.updateStep(step.id,{endedAt:Date.now()});
  store.addStatements(run.id,step.id,round,rows);
}
add(1,"review",[{kind:"problem",title:"Bulk archive asks for confirmation",body:"The approved change covered only the row button.",author:"review:example",severity:"red",next:"fix"}]);
add(2,"review",[{kind:"verdict",title:"Bulk selection archives immediately",status:"confirmed",replyTo:["s1"],author:"review:example"}]);
add(3,"review",[{kind:"verdict",title:"The dialog returned after a shared handler changed",status:"not addressed",replyTo:["s1"],author:"review:example"}]);
const dir=join(home,"runs",String(run.id),"evidence");
mkdirSync(dir,{recursive:true});
writeFileSync(join(dir,"evidence.md"),"# Inspector example\n\n## Problems\n\n**Bulk archive asks for confirmation** `s1`\n\nReopened in round 3. This is a synthetic example.\n");
create();
store.close();
