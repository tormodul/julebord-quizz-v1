#!/usr/bin/env node
// Dev tool: screenshot a page in headless Chrome at phone (or any) size, optionally with
// localStorage pre-set (e.g. a player identity). No dependencies: talks CDP over WebSocket (Node 22).
//   node scripts/shot.mjs --url "http://localhost:5173/julebord-quizz-v1/#/play" --out /tmp/play.png \
//        --ls '{"jq.local.player":"{...}"}' --wait 2500 [--width 390 --height 844] [--full] [--click "Musikk"]
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? true : all[i + 1]]] : acc), []),
);
const url = args.url;
const out = args.out ?? "shot.png";
const width = Number(args.width ?? 390);
const height = Number(args.height ?? 844);
const wait = Number(args.wait ?? 2500);
const ls = args.ls ? JSON.parse(args.ls) : {};
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "shot-"));

const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let wsUrl;
  for (let i = 0; i < 50 && !wsUrl; i++) {
    await sleep(150);
    wsUrl = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page")?.webSocketDebuggerUrl).catch(() => undefined);
  }
  if (!wsUrl) throw new Error("Chrome did not start");
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) pending.get(m.id)(m), pending.delete(m.id);
  });
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });

  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 700 });
  const origin = new URL(url).origin;
  if (Object.keys(ls).length) {
    await send("Page.navigate", { url: origin + "/" });
    await sleep(600);
    const code = Object.entries(ls).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(typeof v === "string" ? v : JSON.stringify(v))});`).join("");
    await send("Runtime.evaluate", { expression: code });
  }
  await send("Page.navigate", { url });
  await sleep(wait);
  if (args.click) {
    // --click "text": click the first button containing that text, then wait again
    await send("Runtime.evaluate", { expression: `[...document.querySelectorAll("button")].find((b) => b.textContent.includes(${JSON.stringify(args.click)}))?.click()` });
    await sleep(wait);
  }
  let clip;
  if (args.full) {
    const m = await send("Page.getLayoutMetrics");
    const h = Math.ceil(m.result.cssContentSize.height);
    await send("Emulation.setDeviceMetricsOverride", { width, height: h, deviceScaleFactor: 2, mobile: width < 700 });
    await sleep(300);
  }
  const shot = await send("Page.captureScreenshot", { format: "png", clip });
  writeFileSync(out, Buffer.from(shot.result.data, "base64"));
  console.log(`saved ${out}`);
  ws.close();
} finally {
  chrome.kill();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
}
