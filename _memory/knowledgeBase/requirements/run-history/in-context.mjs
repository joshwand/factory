// Opens real task pages on the user's factoryd (read-only), swaps in the widget mockup, and saves static copies and screenshots.
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
const OUT = process.argv[2];
const info = JSON.parse(readFileSync(`${process.env.HOME}/.factory/factoryd.json`, "utf8"));
const BASE = `http://127.0.0.1:${info.port}`;
const PAGES = [
  { task: "TASK-115", run: 72 },
  { task: "TASK-114", run: 73 },
];
const SECTIONS_COVERED = ["Steps", "Questions", "Decisions"];
const b = await chromium.launch();
const src = await b.newPage();
await src.goto(`file://${OUT}/context-src.html`) // context-src.html: node build-mockup.mjs <run ids> > context-src.html;
const widgetCss = (await src.locator("style").first().textContent()).replace(/\n\s*main \{[^}]*\}/, "").replace(/\n\s*\.mock-[a-z]+ \{[^}]*\}/g, "");
const fragments = {};
for (const { run } of PAGES) {
  fragments[run] = await src.locator(`section.runview:has(#run${run}-r1)`).evaluate((el) => {
    el.querySelector(".mock-caption")?.remove();
    el.querySelector(".run-head h2")?.remove();
    return el.outerHTML;
  });
}
const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
const p = await ctx.newPage();
await p.goto(`${BASE}/?token=${info.token}`);
await p.getByRole("heading", { level: 1, name: "factory" }).waitFor();
for (const { task, run } of PAGES) {
  for (const variant of ["under-run"]) {
    await p.goto(`${BASE}/p/factory/t/${task}`);
    await p.getByRole("heading", { level: 3, name: "Steps" }).waitFor();
    await p.waitForTimeout(800);
    await p.evaluate(({ css, html, variant, covered }) => {
      const style = document.createElement("style");
      style.textContent = css + "\n.runview .run-head { margin-bottom: 0.4rem; } .runview { margin-bottom: 0; }";
      document.head.appendChild(style);
      const sections = [...document.querySelectorAll("section.task-section")];
      const byHeading = (name) => sections.find((s) => s.querySelector(":scope > h3")?.textContent.trim() === name);
      const widget = document.createElement("section");
      widget.className = "task-section";
      widget.innerHTML = `<h3>Run history</h3>${html}`;
      const steps = byHeading("Steps");
      if (variant === "in-place") steps.after(widget);
      else byHeading("Run").after(widget);
      for (const name of variant === "in-place" ? ["Steps"] : covered) { const s = byHeading(name); if (s) s.style.display = "none"; }
    }, { css: widgetCss, html: fragments[run], variant, covered: SECTIONS_COVERED });
    await p.waitForTimeout(600);
    const name = `in-context-${task}-${variant}`;
    const widget = p.locator("section.task-section", { has: p.getByRole("heading", { level: 3, name: "Run history" }) });
    if (variant === "under-run") {
      const r = await widget.evaluate((el) => {
        const sec = [...document.querySelectorAll("section.task-section")].find((x) => x.querySelector(":scope > h3")?.textContent.trim() === "Evidence");
        const bottom = (sec ?? el).getBoundingClientRect().top + window.scrollY + (sec ? 420 : el.getBoundingClientRect().height);
        return { bottom };
      });
      await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true, clip: { x: 0, y: 0, width: 1440, height: r.bottom } });
    } else {
      const r = await widget.evaluate((el) => {
        const prev = el.previousElementSibling?.previousElementSibling ?? el.previousElementSibling ?? el;
        const top = prev.getBoundingClientRect().top + window.scrollY;
        const bottom = el.getBoundingClientRect().bottom + window.scrollY;
        return { top, bottom };
      });
      await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true, clip: { x: 0, y: Math.max(0, r.top - 20), width: 1440, height: r.bottom - r.top + 40 } });
    }
    const html = await p.evaluate(async () => {
      let css = "";
      for (const sheet of document.styleSheets) { try { css += [...sheet.cssRules].map((r) => r.cssText).join("\n") + "\n"; } catch {} }
      const doc = document.documentElement.cloneNode(true);
      doc.querySelectorAll("script, link[rel=stylesheet], link[rel=modulepreload], style").forEach((n) => n.remove());
      const style = document.createElement("style");
      style.textContent = css;
      doc.querySelector("head").appendChild(style);
      doc.querySelectorAll("details.round").forEach((d) => d.setAttribute("onclick", ""));
      return "<!doctype html>\n" + doc.outerHTML;
    });
    writeFileSync(`${OUT}/${name}.html`, html);
    console.log("saved", name);
  }
}
await b.close();
