import { chromium } from "playwright";

const args = new Map(process.argv.slice(2).map((arg) => {
  if (!arg.startsWith("--")) return [arg, true];
  const [key, value] = arg.slice(2).split("=");
  return [key, value ?? true];
}));
const base = String(args.get("base") || process.env.PWA_URL || "https://stomach-log-pwa.pages.dev");
const routes = ["/", "/meal", "/symptom", "/history", "/stats", "/settings", "/assistant", "/record/direct-test"];
const skipAi = args.has("skip-ai") || process.env.PWA_SKIP_AI === "1";
const skipBrowser = args.has("skip-browser") || process.env.PWA_SKIP_BROWSER === "1";

async function assertRoute(route) {
  const response = await fetch(`${base}${route}`, {
    headers: { accept: "text/html" },
    redirect: "manual"
  });
  const text = await response.text();
  return {
    route,
    status: response.status,
    redirected: response.status >= 300 && response.status < 400,
    hasApp: text.includes('<div id="app"></div>'),
    hasModule: /\/assets\/index-.*\.js/.test(text)
  };
}

const routeResults = await Promise.all(routes.map(assertRoute));
const badRoutes = routeResults.filter((item) => item.status !== 200 || item.redirected || !item.hasApp || !item.hasModule);

const rootHtml = await fetch(`${base}/`, {
  headers: { accept: "text/html" }
}).then((response) => response.text());
const metadata = {
  title: /<title>\s*暖胃\s*<\/title>/.test(rootHtml),
  viewportFitCover: /<meta\s+name="viewport"\s+content="[^"]*viewport-fit=cover[^"]*"\s*\/?>/.test(rootHtml),
  themeColor: /<meta\s+name="theme-color"\s+content="#f3a38c"\s*\/?>/.test(rootHtml),
  appleCapable: /<meta\s+name="apple-mobile-web-app-capable"\s+content="yes"\s*\/?>/.test(rootHtml),
  appleStatusBar: /<meta\s+name="apple-mobile-web-app-status-bar-style"\s+content="black-translucent"\s*\/?>/.test(rootHtml),
  appleTitle: /<meta\s+name="apple-mobile-web-app-title"\s+content="暖胃"\s*\/?>/.test(rootHtml),
  mobileCapable: /<meta\s+name="mobile-web-app-capable"\s+content="yes"\s*\/?>/.test(rootHtml),
  manifestLink: /<link\s+rel="manifest"\s+href="\/manifest\.webmanifest"\s*\/?>/.test(rootHtml),
  appleTouchIcon: /<link\s+rel="apple-touch-icon"\s+href="\/icons\/apple-touch-icon\.png"\s*\/?>/.test(rootHtml)
};
const metadataOk = Object.values(metadata).every(Boolean);

const manifestResponse = await fetch(`${base}/manifest.webmanifest`);
const manifest = await manifestResponse.json();
const manifestOk = manifestResponse.ok
  && manifest.name === "暖胃"
  && manifest.short_name === "暖胃"
  && manifest.id === "/"
  && manifest.display === "standalone"
  && Array.isArray(manifest.display_override)
  && manifest.display_override.includes("standalone")
  && manifest.start_url === "/"
  && manifest.scope === "/"
  && manifest.orientation === "portrait"
  && manifest.theme_color === "#f3a38c"
  && manifest.background_color === "#f3a38c"
  && Array.isArray(manifest.icons)
  && manifest.icons.some((icon) => icon.sizes === "192x192" && icon.purpose === "any")
  && manifest.icons.some((icon) => icon.sizes === "512x512" && icon.purpose === "any")
  && manifest.icons.some((icon) => icon.sizes === "192x192" && icon.purpose === "maskable")
  && manifest.icons.some((icon) => icon.sizes === "512x512" && icon.purpose === "maskable");

const iconResults = await Promise.all([
  ...manifest.icons.map((icon) => icon.src),
  "/icons/apple-touch-icon.png"
].map(async (src) => {
  const response = await fetch(`${base}${src}`);
  return { src, status: response.status, bytes: Number(response.headers.get("content-length") || 0) };
}));
const badIcons = iconResults.filter((item) => item.status !== 200 || item.bytes <= 0);

async function assertAiEndpoint(path, payload) {
  try {
    const response = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const text = await response.text();
    const data = text ? JSON.parse(text) : {};
    return {
      path,
      status: response.status,
      ok: (response.ok && data.ok === true)
        || ["AI_KEY_MISSING", "VISION_NOT_AVAILABLE", "VISION_FAILED", "FOOD_NOT_FOUND", "BAD_IMAGE"].includes(data.code),
      type: data.type || "",
      code: data.code || "",
      provider: data.provider || "",
      model: data.model || "",
      recentMessageLimitOk: !Array.isArray(payload.recentMessages) || payload.recentMessages.length <= 8
    };
  } catch (error) {
    return {
      path,
      status: 0,
      ok: false,
      code: "",
      error: error.message
    };
  }
}

const apiPayload = {
  todayMeals: [{ type: "meal", food: "小米粥", time: new Date().toISOString(), tags: ["清淡", "暖胃"] }],
  todaySymptoms: [],
  todayGoodStatus: [],
  sevenDaySummary: { days: 7, mealCount: 1, symptomCount: 0, averagePain: 0 },
  comfortFoods: ["小米粥", "面条"],
  cautionFoods: ["奶茶", "火锅"],
  recentMessages: Array.from({ length: 8 }, (_, index) => ({ role: index % 2 ? "assistant" : "user", content: `chat-${index}` }))
};
const aiResults = skipAi ? [] : await Promise.all([
  assertAiEndpoint("/api/ai/chat", { ...apiPayload, userMessage: "今天可以吃什么？" }),
  assertAiEndpoint("/api/ai/photo-record", { ...apiPayload, image: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD", optionalText: "" })
]);
const badAi = aiResults.filter((item) => !item.ok || item.recentMessageLimitOk === false);

const swText = await fetch(`${base}/service-worker.js`).then((response) => response.text());
const swPrecache = {
  root: swText.includes("\"/\""),
  index: swText.includes("\"/index.html\""),
  manifest: swText.includes("\"/manifest.webmanifest\""),
  icon192: swText.includes("\"/icons/icon-192.png\""),
  icon512: swText.includes("\"/icons/icon-512.png\""),
  maskable192: swText.includes("\"/icons/maskable-192.png\""),
  maskable512: swText.includes("\"/icons/maskable-512.png\""),
  appleTouchIcon: swText.includes("\"/icons/apple-touch-icon.png\""),
  hashedCss: /\/assets\/index-.*\.css/.test(swText),
  hashedJs: /\/assets\/index-.*\.js/.test(swText)
};
const swOk = swText.includes("addEventListener(\"install\"")
  && swText.includes("addEventListener(\"fetch\"")
  && Object.values(swPrecache).every(Boolean)
  && swText.includes("cache: \"reload\"")
  && swText.includes("当前离线，缓存还没有准备好")
  && swText.includes("self.clients.claim()");

let browserResult = {
  skipped: true,
  error: null,
  serviceWorkerRuntime: null,
  manifestUrl: null,
  installabilityErrors: [],
  interactions: null
};

if (!skipBrowser) {
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto(`${base}/`, { waitUntil: "load" });
    const appNameVisible = await page.getByRole("heading", { name: "暖胃" }).isVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload({ waitUntil: "load" });
    const swRuntime = await page.evaluate(async () => ({
      supported: "serviceWorker" in navigator,
      controlled: Boolean(navigator.serviceWorker.controller),
      registrations: (await navigator.serviceWorker.getRegistrations()).map((registration) => registration.scope)
    }));

    const client = await page.context().newCDPSession(page);
    const appManifest = await client.send("Page.getAppManifest");
    const installability = await client.send("Page.getInstallabilityErrors");

    await page.locator('button[data-action="new-meal"]').click();
    await page.locator('input[name="food"]').fill("rice egg");
    await page.locator('[data-chip-group="tags"] button').nth(8).click();
    await page.locator('[data-chip-group="tags"] button').nth(9).click();
    await page.locator('button[type="submit"]').click();
    await page.waitForURL("**/history");
    await page.locator(".record-card a").first().click();
    await page.waitForURL("**/record/**");
    const detailVisible = await page.getByRole("heading", { name: "rice egg" }).isVisible();
    await page.goto(`${base}/stats`, { waitUntil: "load" });
    const stayedOnStats = page.url().endsWith("/stats");
    const statsVisible = await page.locator(".stats-grid").isVisible();
    const aiPanelVisible = await page.locator(".ai-panel").isVisible();
    await page.locator('button[data-action="open-assistant"]').click();
    await page.waitForURL("**/assistant");
    const assistantVisible = await page.locator(".assistant-panel").isVisible();
    const storedRecords = await page.evaluate(() => JSON.parse(localStorage.getItem("stomach-pwa-records-v1") || "[]").length);

    await context.setOffline(true);
    await page.goto(`${base}/history`, { waitUntil: "load" });
    const stayedOnOfflineHistory = page.url().endsWith("/history");
    const offlineHistoryVisible = await page.locator(".timeline, .empty-state").isVisible();
    await context.setOffline(false);

    browserResult = {
      skipped: false,
      error: null,
      serviceWorkerRuntime: swRuntime,
      manifestUrl: appManifest.url,
      installabilityErrors: installability.installabilityErrors,
      interactions: {
        appNameVisible,
        detailVisible,
        stayedOnStats,
        statsVisible,
        aiPanelVisible,
        assistantVisible,
        storedRecords,
        stayedOnOfflineHistory,
        offlineHistoryVisible,
        errors
      }
    };
  } catch (error) {
    browserResult = {
      ...browserResult,
      skipped: false,
      error: error.message
    };
  } finally {
    if (browser) await browser.close();
  }
}

const result = {
  base,
  mode: {
    skipAi,
    skipBrowser
  },
  routes: routeResults,
  manifest: {
    ok: manifestOk,
    name: manifest.name,
    short_name: manifest.short_name,
    id: manifest.id,
    display: manifest.display,
    display_override: manifest.display_override,
    start_url: manifest.start_url,
    scope: manifest.scope,
    orientation: manifest.orientation,
    theme_color: manifest.theme_color,
    background_color: manifest.background_color,
    iconCount: manifest.icons?.length || 0
  },
  metadata: {
    ok: metadataOk,
    ...metadata
  },
  icons: iconResults,
  api: aiResults,
  serviceWorker: {
    ok: swOk,
    precache: swPrecache,
    runtime: browserResult.serviceWorkerRuntime
  },
  installability: {
    skipped: browserResult.skipped,
    browserError: browserResult.error,
    manifestUrl: browserResult.manifestUrl,
    errorCount: browserResult.installabilityErrors.length,
    errors: browserResult.installabilityErrors
  }
  ,
  interactions: browserResult.interactions
};

console.log(JSON.stringify(result, null, 2));

if (
  badRoutes.length
  || !metadataOk
  || !manifestOk
  || badIcons.length
  || badAi.length
  || !swOk
  || (!skipBrowser && browserResult.error)
  || (!skipBrowser && !browserResult.serviceWorkerRuntime?.supported)
  || (!skipBrowser && !browserResult.serviceWorkerRuntime?.controlled)
  || (!skipBrowser && browserResult.installabilityErrors.length)
  || (!skipBrowser && !browserResult.interactions?.appNameVisible)
  || (!skipBrowser && !browserResult.interactions?.detailVisible)
  || (!skipBrowser && !browserResult.interactions?.stayedOnStats)
  || (!skipBrowser && !browserResult.interactions?.statsVisible)
  || (!skipBrowser && !browserResult.interactions?.aiPanelVisible)
  || (!skipBrowser && !browserResult.interactions?.assistantVisible)
  || (!skipBrowser && browserResult.interactions?.storedRecords < 1)
  || (!skipBrowser && !browserResult.interactions?.stayedOnOfflineHistory)
  || (!skipBrowser && !browserResult.interactions?.offlineHistoryVisible)
  || (!skipBrowser && browserResult.interactions?.errors.length)
) {
  process.exit(1);
}
