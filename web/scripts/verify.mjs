import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME =
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const APP = "http://127.0.0.1:5173";
const PORT = 9333;

const userData = await mkdtemp(join(tmpdir(), "gv-chrome-"));
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userData}`,
    "--window-size=1440,900",
    "about:blank",
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitPort() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await sleep(150);
  }
  throw new Error("chrome debug port did not open");
}

let seq = 0;
function call(ws, method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const onmsg = (event) => {
      const data = JSON.parse(event.data);
      if (data.id !== id) return;
      ws.removeEventListener("message", onmsg);
      if (data.error) reject(new Error(JSON.stringify(data.error)));
      else resolve(data.result);
    };
    ws.addEventListener("message", onmsg);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(ws, expression) {
  const result = await call(ws, "Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? "eval failed");
  }
  return result.result?.value;
}

async function waitTrue(ws, expression, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await evaluate(ws, expression);
    if (value) return value;
    await sleep(200);
  }
  throw new Error(`timeout waiting for ${expression}`);
}

const checks = [];
const record = (name, ok, detail = "") => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

try {
  await waitPort();
  const created = await fetch(`http://127.0.0.1:${PORT}/json/new?${APP}/`, {
    method: "PUT",
  });
  const target = await created.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  await call(ws, "Runtime.enable");
  await call(ws, "Page.enable");

  await waitTrue(
    ws,
    `document.querySelector('canvas') && document.body.innerText.includes('3,550')`,
  );
  record("overview loads canvas and node count", true);

  const searchWorks = await evaluate(
    ws,
    `(async () => {
      const input = document.querySelector('.search input');
      input.focus();
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const native = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
      native.set.call(input, 'AnimState');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 200));
      const buttons = [...document.querySelectorAll('.search-results button')];
      const hit = buttons.find((b) => b.textContent.includes('AnimState'));
      if (!hit) return 'no-hit';
      hit.click();
      await new Promise((r) => setTimeout(r, 400));
      return location.pathname + '|' + document.body.innerText.includes('AnimState') + '|' + document.body.innerText.includes('Fields');
    })()`,
  );
  record(
    "search focuses AnimState on the map",
    typeof searchWorks === "string" &&
      searchWorks.startsWith("/n/AnimState") &&
      searchWorks.includes("true"),
    String(searchWorks),
  );

  const stillCanvas = await evaluate(ws, `!!document.querySelector('canvas')`);
  record("canvas stays mounted on focus", stillCanvas);

  const members = await evaluate(
    ws,
    `JSON.stringify({
      fields: !!document.querySelector('[data-section="fields"]'),
      methods: (document.querySelector('[data-section="methods"]')?.innerText ?? '').includes('AddBranch')
        || (document.querySelector('[data-section="methods"]')?.innerText ?? '').includes('CallTrigger'),
    })`,
  );
  const memberState = JSON.parse(members);
  record("fields and methods sections are visible", memberState.fields && memberState.methods, members);

  await evaluate(ws, `location.assign('${APP}/n/Branch')`);
  await waitTrue(ws, `document.body.innerText.includes('Branch')`);
  await evaluate(ws, `history.back()`);
  await sleep(250);
  const backPath = await evaluate(ws, `location.pathname`);
  record("browser/in-app history returns to AnimState", backPath.includes("AnimState"), backPath);

  const typeLink = await evaluate(
    ws,
    `(async () => {
      const link = [...document.querySelectorAll('.type-link')].find((el) => el.textContent.trim() === 'AnimState');
      if (!link) return 'no-link';
      link.click();
      await new Promise((r) => setTimeout(r, 250));
      return location.pathname;
    })()`,
  );
  record("type link navigates", String(typeLink).includes("AnimState"), String(typeLink));

  await evaluate(ws, `location.assign('${APP}/n/CardModel')`);
  await waitTrue(ws, `document.body.innerText.includes('CardModel')`);
  const cardFocus = await evaluate(
    ws,
    `!!document.querySelector('canvas') && document.querySelector('.detail-head .name')?.textContent.trim() === 'CardModel'`,
  );
  record("CardModel focus keeps canvas and opens the details dock", cardFocus);

  await evaluate(
    ws,
    `[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Overview'))?.click()`,
  );
  await waitTrue(ws, `location.pathname === '/' && !!document.querySelector('canvas')`);
  record("overview control returns to map", true);

  const searchCard = await evaluate(
    ws,
    `(async () => {
      const input = document.querySelector('.search input');
      const native = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
      native.set.call(input, 'CardModel');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 200));
      const buttons = [...document.querySelectorAll('.search-results button')].map((b) => b.textContent);
      return buttons.some((t) => t.includes('CardModel'));
    })()`,
  );
  record("CardModel is searchable without showing hidden types", searchCard);

  const shot = await call(ws, "Page.captureScreenshot", { format: "png" });
  const out = join(tmpdir(), "gv-overview-after.png");
  await writeFile(out, Buffer.from(shot.data, "base64"));
  record("screenshot captured", true, out);

  ws.close();
} catch (err) {
  record("script", false, err instanceof Error ? err.message : String(err));
} finally {
  chrome.kill();
}

const failed = checks.filter((c) => !c.ok);
if (failed.length) {
  console.error(`\n${failed.length} check(s) failed`);
  process.exit(1);
}
console.log(`\n${checks.length} checks passed`);
