import { chromium, devices } from "playwright";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = path.join(rootDir, "output", "playwright");
const args = parseArgs(process.argv.slice(2));
const base = String(args.base || process.env.MOBILE_TEST_BASE || "http://127.0.0.1:4173");
const noServer = Boolean(args["no-server"]);
const headed = Boolean(args.headed);

let server;

try {
  await mkdir(outputDir, { recursive: true });

  if (!noServer) {
    server = spawn(`"${localBin("vite")}" preview --host 127.0.0.1 --port 4173 --strictPort`, {
      cwd: rootDir,
      stdio: "pipe",
      shell: true
    });
    await waitForServer(base);
  }

  const result = await runMobileSmoke();
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error?.stack || error?.message || String(error));
  process.exitCode = 1;
} finally {
  if (server) {
    server.kill();
  }
}

async function runMobileSmoke() {
  const browser = await chromium.launch({ headless: !headed });
  const context = await browser.newContext({
    ...devices["iPhone 13"],
    viewport: { width: 390, height: 844 },
    locale: "zh-CN",
    colorScheme: "light"
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];

  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));

  try {
    await page.goto(base, { waitUntil: "networkidle" });
    await page.evaluate(() => {
      localStorage.removeItem("stomach-pwa-records-v1");
      localStorage.removeItem("stomach-pwa-chat-v15");
      localStorage.removeItem("stomach-pwa-ai-care-session-v1");
    });
    await page.reload({ waitUntil: "networkidle" });

    const checkpoints = [];
    checkpoints.push(await assertHealthyPage(page, "首页"));

    await page.locator('[data-action="new-meal"]').click();
    await page.locator('input[name="food"]').fill("小米粥 鸡蛋");
    await page.locator('[data-chip-group="tags"] [data-chip="清淡"]').click();
    await page.locator('[data-chip-group="tags"] [data-chip="辛辣"]').click();
    await page.locator('textarea[name="note"]').fill("自动测试记录");
    await page.locator('form[data-form="meal"] button[type="submit"]').click();
    await page.waitForURL(`${base}/`);
    await expectText(page, "1 次饮食");
    checkpoints.push(await assertHealthyPage(page, "保存饮食后首页"));

    await page.locator('[data-action="new-symptom"]').click();
    await page.locator('input[name="pain"]').fill("5");
    await page.locator('[data-chip-group="symptoms"] [data-chip="胀气"]').click();
    await page.locator('textarea[name="cause"]').fill("喝冰饮后有点胀");
    await page.locator('form[data-form="symptom"] button[type="submit"]').click();
    await page.waitForURL(`${base}/`);
    await expectText(page, "1 次不舒服");
    checkpoints.push(await assertHealthyPage(page, "保存不舒服后首页"));

    await page.locator('[data-action="new-good"]').click();
    await page.locator('input[name="foods"]').fill("热汤");
    await page.locator('form[data-form="good"] textarea[name="note"]').fill("今天整体还可以");
    await page.locator('form[data-form="good"] button[type="submit"]').click();
    await page.waitForURL(`${base}/`);
    checkpoints.push(await assertHealthyPage(page, "保存安心日后首页"));

    await page.locator('a[href="/history"]').click();
    await page.waitForURL(`${base}/history`);
    await expectText(page, "回顾");
    checkpoints.push(await assertHealthyPage(page, "回顾页"));

    await page.locator(".day-summary").first().click();
    await page.waitForURL(/\/day\//);
    await expectText(page, "记录时间线");
    await expectText(page, "小米粥 鸡蛋");
    await expectText(page, "胀气");
    checkpoints.push(await assertHealthyPage(page, "日期详情页"));

    await page.goto(`${base}/records`, { waitUntil: "networkidle" });
    await expectText(page, "全部记录");
    checkpoints.push(await assertHealthyPage(page, "全部记录页"));

    await page.goto(`${base}/settings`, { waitUntil: "networkidle" });
    await page.locator('[data-action="show-export-modal"]').click();
    await expectText(page, "导出我的记录");
    await page.locator('[data-action="close-modal"]').click();
    checkpoints.push(await assertHealthyPage(page, "设置页"));

    await page.goto(`${base}/assistant`, { waitUntil: "networkidle" });
    await expectText(page, "小胃");
    await expectText(page, "草稿：不舒服记录");
    await page.locator('[data-action="save-demo-draft"]').click();
    await page.waitForURL(`${base}/history`);
    await expectText(page, "回顾");
    const demoDraftSaved = await page.evaluate(() => {
      const records = JSON.parse(localStorage.getItem("stomach-pwa-records-v1") || "[]");
      return records.some((record) => record.type === "symptom" && String(record.cause || record.note || "").includes("麻辣烫"));
    });
    if (!demoDraftSaved) throw new Error("小胃示例草稿没有写入本地记录");
    checkpoints.push(await assertHealthyPage(page, "小胃示例草稿保存"));

    const storedRecords = await page.evaluate(() => JSON.parse(localStorage.getItem("stomach-pwa-records-v1") || "[]"));
    const screenshotPath = path.join(outputDir, "mobile-smoke.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });

    if (consoleErrors.length || pageErrors.length) {
      throw new Error(`浏览器报错：${[...consoleErrors, ...pageErrors].join(" | ")}`);
    }

    return {
      ok: true,
      base,
      viewport: "390x844 iPhone 13",
      records: storedRecords.length,
      checkpoints,
      screenshot: screenshotPath
    };
  } catch (error) {
    const screenshotPath = path.join(outputDir, "mobile-smoke-failure.png");
    await page.screenshot({ path: screenshotPath, fullPage: true }).catch(() => {});
    throw new Error(`${error.message}\n失败截图：${screenshotPath}`);
  } finally {
    await browser.close();
  }
}

async function assertHealthyPage(page, name) {
  await page.locator("#app").waitFor({ state: "visible" });
  const metrics = await page.evaluate(() => {
    const app = document.querySelector("#app");
    const body = document.body;
    const rootText = app?.innerText?.trim() || "";
    return {
      path: location.pathname,
      textLength: rootText.length,
      appHeight: Math.round(app?.getBoundingClientRect().height || 0),
      viewportWidth: window.innerWidth,
      scrollWidth: Math.max(document.documentElement.scrollWidth, body.scrollWidth),
      activeButtons: [...document.querySelectorAll("button, a, input, textarea")].filter((item) => !item.disabled).length
    };
  });

  if (metrics.textLength < 8 || metrics.appHeight < 200) {
    throw new Error(`${name} 像是白屏：${JSON.stringify(metrics)}`);
  }

  if (metrics.scrollWidth > metrics.viewportWidth + 2) {
    throw new Error(`${name} 出现横向溢出：${JSON.stringify(metrics)}`);
  }

  return { name, ...metrics };
}

async function expectText(page, text) {
  await page.getByText(text, { exact: false }).first().waitFor({ state: "visible", timeout: 5000 });
}

async function waitForServer(url) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 20000) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  throw new Error(`本地预览服务没有按时启动：${url}`);
}

function parseArgs(values) {
  return values.reduce((acc, value) => {
    if (!value.startsWith("--")) return acc;
    const [key, raw] = value.slice(2).split("=");
    acc[key] = raw ?? true;
    return acc;
  }, {});
}

function commandName(name) {
  return process.platform === "win32" ? `${name}.cmd` : name;
}

function localBin(name) {
  return path.join(rootDir, "node_modules", ".bin", commandName(name));
}
