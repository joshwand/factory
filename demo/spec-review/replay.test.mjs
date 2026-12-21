import { readFileSync, existsSync } from "node:fs";
import { strict as assert } from "node:assert";
import { runInNewContext } from "node:vm";
const html = readFileSync(new URL("replay.html", import.meta.url), "utf8");
for (const [,file] of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(existsSync(new URL(file, import.meta.url)), file);
const pages = Array.from(html.matchAll(/<section[ >]/g), () => ({classList:{toggle(_,v){this.active=v;}}}));
const controls = {};
const context = { document: { querySelectorAll:()=>pages, querySelector: key=> controls[key] ??= {click(){this.onclick();}} }, scrollTo(){} };
runInNewContext(html.split("<script>")[1].split("</script>")[0],context);
for (const i of [0,1,2,3,0]) {
  assert.equal(pages.findIndex(p=>p.classList.active),i);
  context.onkeydown({key:"ArrowRight"});
}
context.onkeydown({key:"Home"});
assert.ok(pages[0].classList.active);
