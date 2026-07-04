import "./styles.css";

const STORAGE_KEY = "stomach-pwa-records-v1";
const SETTINGS_KEY = "stomach-pwa-settings-v1";
const CHAT_KEY = "stomach-pwa-chat-v15";
const AI_SESSION_KEY = "stomach-pwa-ai-care-session-v1";
const APP_NAME = "暖胃";
const ASSET = "/assets/ui/";

const MEAL_TYPES = ["早餐", "午餐", "晚餐", "加餐", "夜宵"];
const AMOUNTS = ["少量", "正常", "偏多"];
const FOOD_TAGS = ["清淡", "辛辣", "油腻", "生冷", "过甜", "咖啡", "夜宵", "空腹久"];
const SYMPTOMS = ["胃痛", "反酸", "胀气", "恶心", "烧心", "嗳气"];
const RELIEF_RESULTS = ["未缓解", "好一点", "明显缓解"];
const SAFE_FOODS = ["小米粥", "热汤", "软面"];
const WATCH_FOODS = ["冰饮", "夜宵", "辣椒"];
const SAFE_FOOD_DEFS = [
  { name: "小米粥", img: "13-安心食物图标-透明.png", keywords: ["小米粥", "米粥", "粥"] },
  { name: "热汤", img: "20-热汤图标-透明.png", keywords: ["热汤", "汤", "热水"] },
  { name: "软面", img: "21-软面图标-透明.png", keywords: ["软面", "面条", "面"] }
];
const WATCH_FOOD_DEFS = [
  { name: "冰饮", img: "25-冰饮图标-透明.png", keywords: ["冰饮", "冰水", "冷饮", "冰", "凉"] },
  { name: "夜宵", img: "22-夜宵图标-透明.png", keywords: ["夜宵", "太晚", "晚吃"] },
  { name: "辣椒", img: "23-辣椒图标-透明.png", keywords: ["辣椒", "辛辣", "麻辣", "辣"] }
];

const app = document.querySelector("#app");
let records = readRecords();
let settings = readSettings();
let toastTimer;
let aiLoading = false;
let selectedPhotoDataUrl = "";
let selectedPhotoName = "";

function asset(name) {
  return `${ASSET}${name}`;
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function uid() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function currentPath() {
  return window.location.pathname || "/";
}

function getQuery() {
  return new URLSearchParams(window.location.search);
}

function navigate(path) {
  window.history.pushState({}, "", path);
  render();
}

function goBack(fallback = "/") {
  if (window.history.length > 1) window.history.back();
  else navigate(fallback);
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  let toast = document.querySelector(".toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.className = "toast";
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add("show");
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2200);
}

function readRecords() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecords(nextRecords = records) {
  records = nextRecords;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

function readSettings() {
  try {
    return { lastExportAt: "", ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
  } catch {
    return { lastExportAt: "" };
  }
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function nowLocalInput() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function parseLocalDate(value) {
  return value ? new Date(value) : new Date();
}

function isToday(value) {
  return parseLocalDate(value).toDateString() === new Date().toDateString();
}

function formatTime(value) {
  return new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false }).format(parseLocalDate(value));
}

function formatShortDate(value) {
  return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" }).format(parseLocalDate(value));
}

function dateKey(value) {
  const date = parseLocalDate(value);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function dateTitle(key) {
  const date = parseLocalDate(key);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function groupByDay(list = records) {
  return [...list]
    .sort((a, b) => parseLocalDate(b.time || b.createdAt) - parseLocalDate(a.time || a.createdAt))
    .reduce((acc, record) => {
      const key = dateKey(record.time || record.createdAt);
      acc[key] = acc[key] || [];
      acc[key].push(record);
      return acc;
    }, {});
}

function todayStats() {
  const todayRecords = records.filter((record) => isToday(record.time || record.createdAt));
  return {
    meals: todayRecords.filter((record) => record.type === "meal").length,
    symptoms: todayRecords.filter((record) => record.type === "symptom").length,
    good: todayRecords.filter((record) => record.type === "good").length,
    last: todayRecords.sort((a, b) => parseLocalDate(b.time || b.createdAt) - parseLocalDate(a.time || a.createdAt))[0]
  };
}

function sevenDaySummary() {
  const start = new Date();
  start.setDate(start.getDate() - 6);
  start.setHours(0, 0, 0, 0);
  const recent = records.filter((record) => parseLocalDate(record.time || record.createdAt) >= start);
  const symptoms = recent.filter((record) => record.type === "symptom");
  return {
    mealCount: recent.filter((record) => record.type === "meal").length,
    symptomCount: symptoms.length,
    goodCount: recent.filter((record) => record.type === "good").length,
    averagePain: symptoms.length ? Number((symptoms.reduce((sum, item) => sum + Number(item.pain || item.painLevel || 0), 0) / symptoms.length).toFixed(1)) : 0
  };
}

function recentRecords(days = 14) {
  const start = new Date();
  start.setDate(start.getDate() - (days - 1));
  start.setHours(0, 0, 0, 0);
  return records.filter((record) => parseLocalDate(record.time || record.createdAt) >= start);
}

function recordSearchText(record) {
  return [
    record.food,
    record.foodName,
    record.foods,
    record.mealType,
    record.amount,
    record.note,
    record.cause,
    ...(record.tags || []),
    ...(record.symptoms || [])
  ].filter(Boolean).join(" ");
}

function matchesKeywords(record, keywords = []) {
  const text = recordSearchText(record);
  return keywords.some((keyword) => text.includes(keyword));
}

function lastMatchText(items) {
  const last = [...items].sort((a, b) => parseLocalDate(b.time || b.createdAt) - parseLocalDate(a.time || a.createdAt))[0];
  return last ? `最近一次：${formatShortDate(last.time || last.createdAt)}` : "";
}

function safeFoodInsights() {
  const recent = recentRecords();
  const source = recent.filter((record) => record.type === "meal" || record.type === "good");
  return SAFE_FOOD_DEFS.map((def) => {
    const matched = source.filter((record) => matchesKeywords(record, def.keywords));
    return {
      ...def,
      count: matched.length,
      meta: `出现 ${matched.length} 次`,
      sub: matched.length ? lastMatchText(matched) : "最近暂无记录"
    };
  });
}

function watchFoodInsights() {
  const recent = recentRecords();
  const symptomDays = new Set(recent.filter((record) => record.type === "symptom").map((record) => dateKey(record.time || record.createdAt)));
  return WATCH_FOOD_DEFS.map((def) => {
    const matched = recent.filter((record) => {
      const sameDaySymptom = symptomDays.has(dateKey(record.time || record.createdAt));
      return matchesKeywords(record, def.keywords) && (record.type === "symptom" || sameDaySymptom);
    });
    return {
      ...def,
      count: matched.length,
      meta: `关联不舒服 ${matched.length} 次`,
      sub: matched.length ? "建议：先少碰几天，看看变化" : "最近暂无关联"
    };
  });
}

function mainTab() {
  const path = currentPath();
  if (path === "/history" || path === "/stats") return "history";
  if (path === "/assistant") return "assistant";
  return "today";
}

function appShell({ title = APP_NAME, content, tab = true, back = false, settingsButton = false, className = "" }) {
  return `
    <main class="app-shell ${tab ? "with-tab" : ""} ${className}">
      <header class="app-header">
        <div class="header-slot">
          ${back ? `<button class="round-icon" type="button" data-action="back" aria-label="返回">${icon("back")}</button>` : ""}
        </div>
        <h1>${escapeHtml(title)}</h1>
        <div class="header-slot right">
          ${settingsButton ? `<button class="round-icon" type="button" data-action="go-settings" aria-label="设置">${icon("settings")}</button>` : ""}
        </div>
      </header>
      <section class="view">${content}</section>
      ${tab ? bottomNav(mainTab()) : ""}
    </main>
  `;
}

function bottomNav(active) {
  const items = [
    { key: "today", href: "/", label: "今日", icon: "calendar" },
    { key: "history", href: "/history", label: "回顾", icon: "history" },
    { key: "assistant", href: "/assistant", label: "小胃", icon: "stomach" }
  ];
  return `
    <nav class="bottom-nav" aria-label="主导航">
      ${items.map((item) => `
        <a href="${item.href}" data-link class="nav-item ${active === item.key ? "active" : ""}">
          <span class="nav-icon">${icon(item.icon)}</span>
          <span>${item.label}</span>
        </a>
      `).join("")}
    </nav>
  `;
}

function icon(name) {
  const icons = {
    back: `<svg viewBox="0 0 24 24"><path d="M15 5 8 12l7 7" /></svg>`,
    settings: `<svg viewBox="0 0 24 24"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.05.05a2 2 0 1 1-2.83 2.83l-.05-.05a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.07a1.7 1.7 0 0 0-1.03-1.56 1.7 1.7 0 0 0-1.88.34l-.05.05a2 2 0 1 1-2.83-2.83l.05-.05A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.07A1.7 1.7 0 0 0 4.6 8a1.7 1.7 0 0 0-.34-1.88l-.05-.05a2 2 0 1 1 2.83-2.83l.05.05A1.7 1.7 0 0 0 8.97 3.6 1.7 1.7 0 0 0 10 2.07V2a2 2 0 1 1 4 0v.07a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.88-.34l.05-.05a2 2 0 1 1 2.83 2.83l-.05.05A1.7 1.7 0 0 0 19.4 8c.12.38.45.74 1.56.74H21a2 2 0 1 1 0 4h-.07A1.7 1.7 0 0 0 19.4 15Z"/></svg>`,
    calendar: `<svg viewBox="0 0 24 24"><path d="M7 3v3M17 3v3M4 9h16M5 5h14v15H5z"/><path d="M9 13h6"/></svg>`,
    history: `<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.34-5.66L4 8.7"/><path d="M4 4v4.7h4.7M12 7v5l3 2"/></svg>`,
    stomach: `<svg viewBox="0 0 24 24"><path d="M12 5v3"/><path d="M8 8h8a4 4 0 0 1 4 4v3.5A4.5 4.5 0 0 1 15.5 20h-7A4.5 4.5 0 0 1 4 15.5V12a4 4 0 0 1 4-4Z"/><path d="M9 14h.01M15 14h.01"/><path d="M9.5 16.5c1.4 1 3.6 1 5 0"/></svg>`,
    refresh: `<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v4.7h-4.7"/></svg>`,
    plus: `<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>`,
    camera: `<svg viewBox="0 0 24 24"><path d="M8 7l1.5-2h5L16 7h3v12H5V7z"/><circle cx="12" cy="13" r="3"/></svg>`,
    send: `<svg viewBox="0 0 24 24"><path d="M4 12 20 4l-4 16-3.5-6.5L4 12Z"/></svg>`,
    edit: `<svg viewBox="0 0 24 24"><path d="m4 20 4.5-1 10-10a2 2 0 0 0-3-3l-10 10L4 20Z"/></svg>`,
    leaf: `<svg viewBox="0 0 24 24"><path d="M19 4C10 4 5 9 5 16c0 2 1 3 3 3 7 0 11-6 11-15Z"/><path d="M8 17c2-4 5-6 9-8"/></svg>`,
    download: `<svg viewBox="0 0 24 24"><path d="M12 4v10m0 0 4-4m-4 4-4-4M5 20h14"/></svg>`,
    share: `<svg viewBox="0 0 24 24"><path d="M12 15V4m0 0 4 4m-4-4-4 4"/><path d="M6 11v9h12v-9"/></svg>`,
    info: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 10v6M12 7h.01"/></svg>`,
    doc: `<svg viewBox="0 0 24 24"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v5h5M9 13h6M9 17h5"/></svg>`,
    chevron: `<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>`,
    check: `<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg>`
  };
  return icons[name] || "";
}

function img(name, alt = "") {
  return `<img src="${asset(name)}" alt="${escapeHtml(alt)}" loading="lazy" />`;
}

function homeView() {
  const stat = todayStats();
  const taskDone = stat.meals + stat.symptoms + stat.good > 0 ? 1 : 0;
  return appShell({
    title: "今天小胃还好吗？",
    settingsButton: true,
    content: `
      <section class="today-hero">
        <div class="mascot-hero">${img("01-大吉祥物-透明.png", "小胃")}</div>
        <h2>今天先轻轻记一条</h2>
        <p>${stat.meals} 次饮食 · ${stat.symptoms} 次不舒服</p>
      </section>

      <section class="task-card">
        <div>
          <h3>今日暖胃小任务</h3>
          <p>记一条，就能慢慢看出规律</p>
          <strong>${taskDone}/1</strong>
        </div>
        ${img("02-任务日历图标-透明.png", "任务")}
      </section>

      <section class="quick-grid">
        <button class="quick-card green" data-action="new-meal" type="button">
          <span>记饭</span>${img("03-记饭碗图标-透明.png", "记饭")}
        </button>
        <button class="quick-card pink" data-action="new-symptom" type="button">
          <span>不舒服</span>${img("04-不舒服脸图标-透明.png", "不舒服")}
        </button>
        <button class="quick-card yellow" data-action="new-good" type="button">
          <span>还不错</span>${img("05-还不错太阳图标-透明.png", "还不错")}
        </button>
      </section>

      <button class="whisper-card" type="button" data-action="open-assistant">
        ${img("07-小胃悄悄话图标-透明.png", "小胃")}
        <div>
          <h3>小胃悄悄话</h3>
          <p>${escapeHtml(todayWhisper())}</p>
        </div>
        <span>♡</span>
      </button>
    `
  });
}

function todayWhisper() {
  if (!records.length) return "今天不用记很多，先记一条就好";
  if (todayStats().symptoms) return "不舒服也没关系，慢慢找线索";
  return "今天还不错，继续温柔照顾自己";
}

function pageHeader(title, body = "", image = "") {
  return `
    <section class="page-intro">
      <div>
        <h2>${escapeHtml(title)}</h2>
        ${body ? `<p>${escapeHtml(body)}</p>` : ""}
      </div>
      ${image ? `<div class="intro-img">${img(image, title)}</div>` : ""}
    </section>
  `;
}

function chipButtons(items, selected = [], name) {
  return `<div class="chip-row" data-chip-group="${name}">
    ${items.map((item) => `<button class="chip ${selected.includes(item) ? "selected" : ""}" type="button" data-chip="${escapeHtml(item)}">${escapeHtml(item)}</button>`).join("")}
  </div>`;
}

function mealFormView() {
  const editing = records.find((record) => record.id === getQuery().get("edit") && record.type === "meal");
  const data = editing || {};
  return appShell({
    title: editing ? "编辑这顿饭" : "记一顿饭",
    back: true,
    tab: false,
    content: `
      <form class="form-stack meal-form" data-form="meal">
        <input type="hidden" name="id" value="${escapeHtml(data.id || "")}" />
        <section class="form-card food-card-form with-mascot">
          <h2><i></i>这顿吃了什么？</h2>
          <input name="food" value="${escapeHtml(data.food || data.foodName || "")}" placeholder="小米粥、鸡蛋、面包..." />
          <img class="corner-mascot" src="${asset("06-右上小胃吉祥物-透明.png")}" alt="" />
        </section>

        <section class="row-card">
          <span class="soft-icon">${icon("history")}</span>
          <strong>时间</strong>
          <input class="plain-time" name="time" type="datetime-local" value="${escapeHtml(normalizeDateTimeInput(data.time || nowLocalInput()))}" />
        </section>

        <section class="form-card">
          <h2><i></i>饭量</h2>
          <div class="segmented">
            ${AMOUNTS.map((amount) => `
              <label class="${(data.amount || "正常") === amount ? "active" : ""}">
                <input type="radio" name="amount" value="${amount}" ${(data.amount || "正常") === amount ? "checked" : ""} />
                <span>${amount}</span>
              </label>
            `).join("")}
          </div>
        </section>

        <section class="form-card">
          <h2><i></i>标签 <small>（可多选）</small></h2>
          ${chipButtons(FOOD_TAGS, data.tags || [], "tags")}
        </section>

        <section class="form-card">
          <h2><i></i>备注 <small>（可不填）</small></h2>
          <textarea name="note" maxlength="100" placeholder="可不填，想说点什么...">${escapeHtml(data.note || "")}</textarea>
        </section>

        <button class="save-button" type="submit">保存这顿饭</button>
      </form>
    `
  });
}

function symptomFormView() {
  const editing = records.find((record) => record.id === getQuery().get("edit") && record.type === "symptom");
  const data = editing || {};
  const pain = Number(data.pain || data.painLevel || 4);
  return appShell({
    title: editing ? "编辑不舒服" : "记一次不舒服",
    back: true,
    tab: false,
    className: "symptom-page",
    content: `
      <form class="form-stack symptom-form" data-form="symptom">
        <input type="hidden" name="id" value="${escapeHtml(data.id || "")}" />
        <input type="hidden" name="time" value="${escapeHtml(normalizeDateTimeInput(data.time || nowLocalInput()))}" />
        <div class="symptom-mascot">${img("08-不舒服页小胃-透明.png", "不舒服的小胃")}</div>
        <section class="form-card">
          <h2>不舒服程度</h2>
          <p>0 表示没有不舒服，10 表示非常难受</p>
          <div class="pain-scale" style="--pain-percent: ${pain * 10}%">
            <output class="pain-badge" data-pain-output>${pain}</output>
            <input class="pain-range" name="pain" type="range" min="0" max="10" value="${pain}" />
          </div>
          <div class="range-labels">${Array.from({ length: 11 }, (_, i) => `<span>${i}</span>`).join("")}</div>
          <hr />
          <h2>有哪些感觉？ <small>（可多选）</small></h2>
          ${chipButtons(SYMPTOMS, data.symptoms || [], "symptoms")}
          <hr />
          <h2>可能和什么有关？</h2>
          <textarea name="cause" maxlength="80" placeholder="比如吃太撑、喝冰的、太晚吃...">${escapeHtml(data.cause || data.note || "")}</textarea>
          <hr />
          <h2>缓解情况</h2>
          <div class="segmented">
            ${RELIEF_RESULTS.map((item) => `
              <label class="${(data.result || "好一点") === item ? "active" : ""}">
                <input type="radio" name="result" value="${item}" ${(data.result || "好一点") === item ? "checked" : ""} />
                <span>${item}</span>
              </label>
            `).join("")}
          </div>
          <hr />
          <h2>备注 <small>（可不填）</small></h2>
          <textarea name="note" maxlength="80" placeholder="想说点什么...">${escapeHtml(data.extraNote || "")}</textarea>
        </section>
        <button class="save-button coral" type="submit">保存这次记录</button>
      </form>
    `
  });
}

function goodFormView() {
  return appShell({
    title: "今天还不错",
    back: true,
    tab: false,
    content: `
      <form class="form-stack good-form" data-form="good">
        <section class="comfort-hero-card">
          <div class="bubble">小胃今天很安稳 ❤</div>
          ${img("09-安稳小胃吉祥物-透明.png", "安稳小胃")}
          <h2>记录一个舒服日</h2>
          <p>这对以后判断安心食物很重要</p>
        </section>
        <section class="form-card">
          <h2>今天整体感觉</h2>
          <div class="segmented mood">
            ${["很舒服", "还可以", "比较稳定"].map((item) => `
              <label class="${item === "还可以" ? "active" : ""}">
                <input type="radio" name="feel" value="${item}" ${item === "还可以" ? "checked" : ""} />
                <span>${item}</span>
              </label>
            `).join("")}
          </div>
        </section>
        <section class="form-card">
          <h2>今天吃了比较安心的东西</h2>
          <input name="foods" placeholder="小米粥、热水、清淡饭..." />
        </section>
        <section class="form-card">
          <h2>一句话备注 <small>（可不填）</small></h2>
          <textarea name="note" maxlength="80" placeholder="想说点什么..."></textarea>
        </section>
        <button class="save-button" type="submit">保存安心日</button>
      </form>
    `
  });
}

function reviewView() {
  const summary = sevenDaySummary();
  const grouped = groupByDay();
  const recentDays = Object.keys(grouped).slice(0, 3);
  const safeItems = safeFoodInsights();
  const watchItems = watchFoodInsights();
  return appShell({
    title: "",
    content: `
      <section class="review-head">
        <div>
          <h1>回顾</h1>
          <p>看看规律，慢慢变得更舒服</p>
        </div>
        ${img("19-回顾页右上斜放小胃-透明.png", "小胃")}
      </section>

      <section class="chart-card">
        <div class="chart-title">
          <div><h2>最近 7 天</h2><p>饮食 ${summary.mealCount} 次 · 不舒服 ${summary.symptomCount} 次</p></div>
          <span>近 7 天⌄</span>
        </div>
        ${miniChart()}
      </section>

      <section class="insight-grid">
        <a class="insight-card safe" href="/safe-foods" data-link>
          <h3>吃了比较安心</h3>
          <p>最近感觉不错的食物</p>
          ${foodRows(safeItems)}
          <small>更多安心食物 ›</small>
        </a>
        <a class="insight-card watch" href="/watch-foods" data-link>
          <h3>最近先少碰</h3>
          <p>可能让你不适的食物</p>
          ${foodRows(watchItems)}
          <small>更多少碰食物 ›</small>
        </a>
      </section>

      <section class="recent-section">
        <div class="section-row"><h2>最近记录</h2><a href="/records" data-link>全部记录 ›</a></div>
        <div class="day-list">
          ${recentDays.length ? recentDays.map((key, index) => daySummaryCard(key, grouped[key], index === 0)).join("") : emptyCard("还没有记录", "先记一顿饭，回顾页就会开始长出来。")}
        </div>
      </section>
    `
  });
}

function miniChart() {
  const points = [35, 42, 52, 58, 58, 48, 36];
  const labels = Array.from({ length: 7 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - i));
    return `${date.getMonth() + 1}/${date.getDate()}`;
  });
  const coords = points.map((y, i) => `${24 + i * 48},${90 - y}`);
  return `
    <svg class="mini-chart" viewBox="0 0 340 118" role="img" aria-label="最近 7 天趋势">
      <path d="M20 24H320M20 58H320M20 92H320" />
      <polyline points="${coords.join(" ")}" />
      ${coords.map((coord) => {
        const [x, y] = coord.split(",");
        return `<circle cx="${x}" cy="${y}" r="3.2" />`;
      }).join("")}
      ${labels.map((label, i) => `<text x="${24 + i * 48}" y="112">${label}</text>`).join("")}
    </svg>
  `;
}

function foodRows(items) {
  return `<div class="food-rows">${items.map((item) => `
    <div><img src="${asset(item.img)}" alt="" /><span>${item.name}</span><em>${item.count || 0}</em></div>
  `).join("")}</div>`;
}

function daySummaryCard(key, dayRecords, today = false) {
  const meals = dayRecords.filter((record) => record.type === "meal").length;
  const symptoms = dayRecords.filter((record) => record.type === "symptom").length;
  return `
    <a class="day-summary ${today ? "today" : ""}" href="/day/${key}" data-link>
      <i></i>
      <div>
        <h3>${dateTitle(key)} ${today ? "<span>今天</span>" : ""}</h3>
        <p>饮食 ${meals} 次 · 不舒服 ${symptoms} 次</p>
      </div>
      <strong>查看详情 ›</strong>
    </a>
  `;
}

function dateDetailView(key) {
  const dayRecords = groupByDay()[key] || [];
  const meals = dayRecords.filter((record) => record.type === "meal").length;
  const symptoms = dayRecords.filter((record) => record.type === "symptom").length;
  return appShell({
    title: dateTitle(key),
    back: true,
    tab: false,
    content: `
      <section class="day-hero">
        <div>
          <h2>这一天</h2>
          <p>饮食 ${meals} 次 · 不舒服 ${symptoms} 次</p>
          <strong>整体：${symptoms ? "有一点波动" : "比较安稳"}</strong>
        </div>
        ${img("19-回顾页右上斜放小胃-透明.png", "小胃")}
      </section>
      <section class="timeline">
        <h3>• 记录时间线 •</h3>
        ${dayRecords.length ? dayRecords.sort((a, b) => parseLocalDate(a.time || a.createdAt) - parseLocalDate(b.time || b.createdAt)).map(timelineItem).join("") : emptyCard("这天没有记录", "可以从今日页补一条。")}
      </section>
      <button class="summary-button" data-action="summarize-day" data-key="${escapeHtml(key)}" type="button">问小胃总结这一天 ${img("18-总结按钮小胃-透明.png", "")}</button>
    `
  });
}

function timelineItem(record) {
  const isSymptom = record.type === "symptom";
  const image = record.type === "meal"
    ? (record.food || "").includes("面") ? "17-晚餐面条图标-透明.png" : "16-早餐粥图标-透明.png"
    : record.type === "symptom" ? "04-不舒服脸图标-透明.png" : "05-还不错太阳图标-透明.png";
  return `
    <article class="timeline-item ${isSymptom ? "symptom" : "meal"}">
      <span class="timeline-dot">${record.type === "meal" ? "🍴" : isSymptom ? "☹" : "✓"}</span>
      <div class="timeline-card">
        <div class="record-top">
          <h2>${formatTime(record.time || record.createdAt)} <small>${recordTypeLabel(record)}</small></h2>
          ${record.type === "good" ? "" : `<button type="button" data-action="edit-record" data-id="${escapeHtml(record.id)}">编辑 ${icon("edit")}</button>`}
        </div>
        <p>${escapeHtml(recordTitle(record))}</p>
        ${isSymptom ? `<mark>可能原因：${escapeHtml(record.cause || record.note || "先观察")}</mark>` : `<div class="mini-tags"><span>清淡</span><span>${escapeHtml(record.amount || "正常")}</span></div>`}
        <img src="${asset(image)}" alt="" />
      </div>
    </article>
  `;
}

function summarizeDay(key) {
  const dayRecords = groupByDay()[key] || [];
  const meals = dayRecords.filter((record) => record.type === "meal").length;
  const symptoms = dayRecords.filter((record) => record.type === "symptom").length;
  const lines = dayRecords
    .sort((a, b) => parseLocalDate(a.time || a.createdAt) - parseLocalDate(b.time || b.createdAt))
    .map((record) => `${formatTime(record.time || record.createdAt)} ${recordTypeLabel(record)}：${recordTitle(record)}${recordMeta(record) ? `（${recordMeta(record)}）` : ""}`);
  const userMessage = `帮我总结${dateTitle(key)}这一天：饮食 ${meals} 次，不舒服 ${symptoms} 次。${lines.join("；") || "这天没有详细记录。"}`;
  navigate("/assistant");
  window.setTimeout(() => sendAiMessage(userMessage, { requestedDay: key, requestedDayRecords: dayRecords }), 0);
}

function recordsView() {
  const grouped = groupByDay();
  const days = Object.keys(grouped);
  return appShell({
    title: "全部记录",
    back: true,
    tab: false,
    content: `
      <section class="keep-card">
        ${img("24-全部记录坚持记录小胃-透明.png", "小胃")}
        <div><h2>坚持记录</h2><p>回顾是一种成长，让我们看看最近的情况吧。</p></div>
      </section>
      <section class="records-list">
        ${days.length ? days.map((key, index) => daySummaryCard(key, grouped[key], index === 0)).join("") : emptyCard("还没有记录", "从今日页开始记第一条。")}
      </section>
      <button class="load-more" type="button">加载更早记录</button>
    `
  });
}

function safeFoodsView() {
  const items = safeFoodInsights();
  return foodInsightPage({
    title: "吃了比较安心",
    tone: "safe",
    tip: "只是记录线索，不代表医学建议",
    items,
    emptyText: "最近记录里还没有能归到安心食物的线索。",
    cta: "问小胃：还能吃什么？",
    ctaSub: "探索更多安全饮食建议"
  });
}

function watchFoodsView() {
  const items = watchFoodInsights();
  return foodInsightPage({
    title: "最近先少碰",
    tone: "watch",
    tip: "先观察，不吓自己",
    items,
    emptyText: "最近记录里还没有明显的不舒服关联线索。",
    cta: "问小胃：怎么调整？",
    ctaSub: "获取专属养胃建议"
  });
}

function foodInsightPage({ title, tone, tip, items, emptyText, cta, ctaSub }) {
  return appShell({
    title,
    back: true,
    tab: false,
    className: `${tone}-page`,
    content: `
      <div class="notice-pill">${icon("leaf")} ${escapeHtml(tip)}</div>
      <section class="food-detail-list">
        ${items.map((item) => `
          <article class="food-detail-card">
            <div class="leaf-badge">${icon(tone === "safe" ? "leaf" : "info")}</div>
            <div>
              <h2>${escapeHtml(item.name)}</h2>
              <p>${escapeHtml(item.meta)}</p>
              ${item.sub ? `<small>${escapeHtml(item.sub)}</small>` : ""}
            </div>
            <img src="${asset(item.img)}" alt="" />
          </article>
        `).join("")}
      </section>
      <button class="food-cta" type="button" data-action="open-assistant">
        <div><h2>${escapeHtml(cta)}</h2><p>${escapeHtml(ctaSub)}</p></div>
        ${img("09-安稳小胃吉祥物-透明.png", "小胃")}
        ${icon("chevron")}
      </button>
    `
  });
}

function settingsView() {
  return appShell({
    title: "设置",
    back: true,
    tab: false,
    content: `
      <section class="settings-list">
        ${settingsItem("share", "PWA 安装提示", "Chrome 更多 -> 添加到主屏幕", "show-pwa-modal", "green")}
        ${settingsItem("download", "导出我的记录", "保存一份本地记录", "show-export-modal", "blue")}
        ${settingsItem("mascot", "关于小胃助手", "只做记录整理，不做医学诊断", "show-about-modal", "peach")}
        ${settingsItem("info", "版本 1.5", "", "show-version-modal", "purple")}
      </section>
      <section class="settings-mascot">
        <p>慢一点，<br />小胃会记得。</p>
        ${img("01-大吉祥物-透明.png", "小胃")}
      </section>
    `
  });
}

function settingsItem(iconName, title, sub, action, color) {
  return `
    <button class="settings-item" type="button" data-action="${action}">
      <span class="settings-icon ${color}">${iconName === "mascot" ? img("06-右上小胃吉祥物-透明.png", "") : icon(iconName)}</span>
      <span><strong>${escapeHtml(title)}</strong>${sub ? `<small>${escapeHtml(sub)}</small>` : ""}</span>
      ${icon("chevron")}
    </button>
  `;
}

function assistantView() {
  const messages = readChatMessages();
  const visibleMessages = messages.length ? messages : seedAssistantMessages();
  return appShell({
    title: "小胃",
    settingsButton: true,
    className: "assistant-shell",
    content: `
      <section class="chat-thread">
        ${visibleMessages.map(chatBubble).join("")}
        ${aiLoading ? chatBubble({ role: "assistant", content: "我在整理，稍等一下。" }) : ""}
      </section>
      <div class="chat-bottom-space" aria-hidden="true"></div>
      <section class="chat-input-bar">
        <button type="button" data-action="start-new-ai-chat" aria-label="开启新对话">${icon("refresh")}</button>
        <button type="button" data-action="pick-ai-photo">${icon("camera")}</button>
        <input type="file" accept="image/*" capture="environment" data-ai-photo hidden />
        <input data-ai-message placeholder="${selectedPhotoName ? `已选：${escapeHtml(selectedPhotoName)}` : "跟小胃说点什么..."}" />
        <button class="send" type="button" data-action="${selectedPhotoDataUrl ? "send-ai-photo" : "send-ai-message"}" ${aiLoading ? "disabled" : ""}>${icon("send")}</button>
      </section>
    `
  });
}

function seedAssistantMessages() {
  return [
    { role: "assistant", content: "我可以帮你整理记录，\n看看最近有哪些饮食线索。", createdAt: new Date().toISOString() },
    { role: "user", content: "今天中午吃了麻辣烫，下午有点胀气", createdAt: new Date().toISOString() },
    { role: "assistant", content: "收到，我帮你记录一下这次不舒服，\n也会留意和饮食的关系 🌿", createdAt: new Date().toISOString(), drafts: [demoDraft()] }
  ];
}

function demoDraft() {
  return {
    draftId: "demo-draft",
    draftType: "symptom",
    status: "preview",
    symptoms: ["胀气"],
    cause: "麻辣烫",
    painLevel: 3,
    time: nowLocalInput()
  };
}

function chatBubble(message) {
  const role = message.role === "user" ? "user" : "assistant";
  const content = displayMessageContent(role, message.content || "");
  return `
    <article class="message-row ${role}">
      ${role === "assistant" ? `<div class="avatar">${img("06-右上小胃吉祥物-透明.png", "小胃")}</div>` : ""}
      <div class="message-stack">
        <div class="message-bubble"><p>${escapeHtml(content).replaceAll("\n", "<br />")}</p></div>
        <time>${formatTime(message.createdAt || new Date())}</time>
        ${message.redFlagMessage ? `<p class="warning-text">${escapeHtml(message.redFlagMessage)}</p>` : ""}
        ${message.shouldOfferRecord ? `<button class="soft-button" type="button" data-action="offer-ai-record">帮我保存这次情况</button>` : ""}
        ${Array.isArray(message.drafts) ? message.drafts.map(draftCard).join("") : ""}
      </div>
    </article>
  `;
}

function displayMessageContent(role, content) {
  const text = String(content || "");
  if (role === "assistant" && isTechnicalAiError(text)) return "小胃助手暂时没连上，可以稍后再试。";
  return text;
}

function draftCard(draft) {
  const status = draft.status || "pending";
  return `
    <article class="draft-card ${status}" data-draft-id="${escapeHtml(draft.draftId)}" data-draft-type="${escapeHtml(draft.draftType)}">
      <h3>${icon("doc")} 草稿：${draft.draftType === "meal" ? "饮食记录" : draft.draftType === "good" ? "舒服日" : "不舒服记录"}</h3>
      ${draftFields(draft)}
      ${status === "pending" || status === "preview" ? `
        <div class="draft-actions">
          <button class="outline-button" type="button" data-action="${status === "preview" ? "cancel-demo-draft" : "cancel-ai-draft"}" data-id="${escapeHtml(draft.draftId)}">取消</button>
          <button class="solid-button" type="button" data-action="${status === "preview" ? "save-demo-draft" : "save-ai-draft"}" data-id="${escapeHtml(draft.draftId)}">保存</button>
        </div>
      ` : `<p class="muted">${status === "saved" ? "已保存" : "已取消"}</p>`}
    </article>
  `;
}

function draftFields(draft) {
  if (draft.draftType === "meal") {
    return `
      ${draftField("食物", "foodName", draft.foodName || draft.food || "")}
      ${draftField("时间", "time", normalizeDateTimeInput(draft.time), "datetime-local")}
      ${draftField("饭量", "amount", draft.amount || "正常")}
      ${draftField("标签", "tags", (draft.tags || []).join("、"))}
    `;
  }
  if (draft.draftType === "good" || draft.draftType === "good_status") {
    return `
      ${draftField("时间", "time", normalizeDateTimeInput(draft.time), "datetime-local")}
      ${draftField("备注", "note", draft.note || "今天还不错")}
    `;
  }
  return `
    ${draftField("症状", "symptoms", (draft.symptoms || ["胀气"]).join("、"))}
    ${draftField("可能原因", "cause", draft.cause || draft.note || "麻辣烫")}
    ${draftField("程度", "painLevel", draft.painLevel ?? draft.pain ?? 3, "number")}
    ${draftField("时间", "time", normalizeDateTimeInput(draft.time), "datetime-local")}
  `;
}

function draftField(label, name, value, type = "text") {
  return `
    <label class="draft-field">
      <span>${label}</span>
      <input data-draft-field="${name}" type="${type}" value="${escapeHtml(value)}" />
    </label>
  `;
}

function detailView(id) {
  const record = records.find((item) => item.id === id);
  if (!record) {
    return appShell({ title: "记录详情", back: true, tab: false, content: emptyCard("没有找到这条记录", "它可能已经被删除。") });
  }
  return appShell({
    title: "记录详情",
    back: true,
    tab: false,
    content: `
      <section class="detail-card ${record.type}">
        <h2>${escapeHtml(recordTitle(record))}</h2>
        <p>${escapeHtml(recordMeta(record))}</p>
        <dl>
          <div><dt>类型</dt><dd>${recordTypeLabel(record)}</dd></div>
          <div><dt>时间</dt><dd>${formatShortDate(record.time || record.createdAt)} ${formatTime(record.time || record.createdAt)}</dd></div>
          ${record.type === "symptom" ? `<div><dt>程度</dt><dd>${record.pain || record.painLevel || 0}/10</dd></div>` : ""}
          ${record.note ? `<div><dt>备注</dt><dd>${escapeHtml(record.note)}</dd></div>` : ""}
        </dl>
        <div class="form-actions">
          ${record.type === "good" ? "" : `<button class="solid-button" type="button" data-action="edit-record" data-id="${escapeHtml(record.id)}">编辑</button>`}
          <button class="outline-button" type="button" data-action="delete-record" data-id="${escapeHtml(record.id)}">删除</button>
        </div>
      </section>
    `
  });
}

function notFoundView() {
  return appShell({ title: "页面不存在", back: true, tab: false, content: emptyCard("没找到这个页面", "可以回到今日继续记录。") });
}

function emptyCard(title, text) {
  return `<section class="empty-card"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p></section>`;
}

function recordTypeLabel(record) {
  if (record.type === "meal") return record.mealType || "饮食";
  if (record.type === "symptom") return "不舒服";
  return "舒服日";
}

function recordTitle(record) {
  if (record.type === "meal") return record.food || record.foodName || "未命名饮食";
  if (record.type === "symptom") return (record.symptoms || []).join("、") || record.symptom || "不舒服";
  return record.note || "今天还不错";
}

function recordMeta(record) {
  if (record.type === "meal") return [record.amount, ...(record.tags || []).slice(0, 2)].filter(Boolean).join(" · ") || "已记录";
  if (record.type === "symptom") return `程度 ${record.pain || record.painLevel || 0}/10${record.cause ? ` · ${record.cause}` : ""}`;
  return "记录了一个舒服日";
}

function normalizeDateTimeInput(value) {
  const text = String(value || "");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return text.slice(0, 16);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(text)) return text.replace(" ", "T").slice(0, 16);
  return nowLocalInput();
}

function selectedChips(name) {
  return [...document.querySelectorAll(`[data-chip-group="${name}"] .chip.selected`)].map((item) => item.dataset.chip);
}

function upsertRecord(record) {
  const id = record.id || uid();
  const normalized = { createdAt: new Date().toISOString(), ...record, id };
  if (record.id && records.some((item) => item.id === record.id)) {
    saveRecords(records.map((item) => item.id === record.id ? { ...item, ...normalized } : item));
  } else {
    saveRecords([normalized, ...records]);
  }
}

function handleMealSubmit(form) {
  const data = new FormData(form);
  upsertRecord({
    id: data.get("id") || "",
    type: "meal",
    food: data.get("food")?.trim() || "未命名饮食",
    time: data.get("time") || nowLocalInput(),
    mealType: data.get("mealType") || "午餐",
    amount: data.get("amount") || "正常",
    tags: selectedChips("tags"),
    note: data.get("note")?.trim() || ""
  });
  showToast("这顿饭已保存");
  navigate("/");
}

function handleSymptomSubmit(form) {
  const data = new FormData(form);
  upsertRecord({
    id: data.get("id") || "",
    type: "symptom",
    time: data.get("time") || nowLocalInput(),
    pain: Math.min(10, Math.max(0, Number(data.get("pain") || 0))),
    symptoms: selectedChips("symptoms"),
    cause: data.get("cause")?.trim() || "",
    result: data.get("result") || "好一点",
    note: data.get("note")?.trim() || ""
  });
  showToast("这次记录已保存");
  navigate("/");
}

function handleGoodSubmit(form) {
  const data = new FormData(form);
  upsertRecord({
    type: "good",
    time: nowLocalInput(),
    feel: data.get("feel") || "还可以",
    foods: data.get("foods")?.trim() || "",
    note: data.get("note")?.trim() || "今天还不错"
  });
  showToast("安心日已保存");
  navigate("/");
}

function editRecord(id) {
  const record = records.find((item) => item.id === id);
  if (!record || record.type === "good") return;
  navigate(`/${record.type === "meal" ? "meal" : "symptom"}?edit=${encodeURIComponent(id)}`);
}

function deleteRecord(id) {
  const record = records.find((item) => item.id === id);
  if (!record) return;
  if (!window.confirm(`删除这条${recordTypeLabel(record)}记录？`)) return;
  saveRecords(records.filter((item) => item.id !== id));
  showToast("记录已删除");
  navigate("/history");
}

function exportData() {
  const payload = { app: APP_NAME, exportedAt: new Date().toISOString(), records };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${APP_NAME}-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  settings.lastExportAt = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" }).format(new Date());
  saveSettings();
  showToast("已准备导出文件");
}

function openModal(type) {
  const modal = document.createElement("div");
  modal.className = "modal-mask";
  const content = {
    pwa: `<div class="modal-mascot large">${img("01-大吉祥物-透明.png", "小胃")}</div><h2>安装到主屏幕</h2><ol><li>用 Chrome 打开本页面</li><li>点击右上角「更多」</li><li>选择「添加到主屏幕」或「安装」</li></ol><button class="solid-button centered" data-action="close-modal">知道了</button>`,
    export: `<h2>导出我的记录</h2><p>会把本机记录保存为一份文件，方便你备份。</p><div class="modal-actions"><button class="outline-button" data-action="close-modal">取消</button><button class="solid-button" data-action="confirm-export">开始导出</button></div>`,
    about: `<div class="modal-mascot large">${img("01-大吉祥物-透明.png", "小胃")}</div><h2>关于小胃助手</h2><p>小胃只帮你整理饮食和不舒服记录，帮你发现可能的生活线索。它不能替代医生，也不做医学诊断。</p><button class="solid-button centered" data-action="close-modal">我知道了</button>`,
    version: `<div class="modal-mascot large">${img("01-大吉祥物-透明.png", "小胃")}</div><h2>当前版本：1.5</h2><p>最近更新：优化记录和回顾体验。</p><button class="solid-button centered" data-action="close-modal">知道了</button>`
  }[type];
  modal.innerHTML = `<section class="modal-sheet">${content}</section>`;
  document.body.appendChild(modal);
}

function closeModal() {
  document.querySelector(".modal-mask")?.remove();
}

function readChatMessages() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHAT_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((message) => {
      if (message.role) return [message];
      const migrated = [];
      if (message.message) migrated.push({ messageId: uid(), role: "user", content: message.message, createdAt: message.at || new Date().toISOString(), relatedDraftIds: [] });
      if (message.reply) migrated.push({ messageId: uid(), role: "assistant", content: message.reply, createdAt: message.at || new Date().toISOString(), relatedDraftIds: [] });
      return migrated;
    });
  } catch {
    return [];
  }
}

function saveChatMessages(messages) {
  localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-80)));
}

function appendChatMessage(message) {
  saveChatMessages([...readChatMessages(), { messageId: uid(), createdAt: new Date().toISOString(), relatedDraftIds: [], ...message }]);
}

function recentAiMessages() {
  return readChatMessages()
    .filter((message) => ["user", "assistant"].includes(message.role) && message.content)
    .slice(-8)
    .map((message) => ({
      messageId: message.messageId,
      role: message.role,
      content: message.content,
      createdAt: message.createdAt,
      relatedDraftIds: message.relatedDraftIds || [],
      provider: message.provider || "",
      model: message.model || ""
    }));
}

function createCareSession() {
  return { sessionId: uid(), route: "", stage: "intake", collectedInfo: {}, pendingDrafts: [], recentMessages: [], updatedAt: new Date().toISOString() };
}

function readCareSession() {
  try {
    const parsed = JSON.parse(localStorage.getItem(AI_SESSION_KEY) || "null");
    return parsed && typeof parsed === "object" ? { ...createCareSession(), ...parsed } : createCareSession();
  } catch {
    return createCareSession();
  }
}

function saveCareSession(session) {
  localStorage.setItem(AI_SESSION_KEY, JSON.stringify({ ...createCareSession(), ...session, recentMessages: recentAiMessages(), updatedAt: new Date().toISOString() }));
}

function resetCareSession() {
  localStorage.removeItem(AI_SESSION_KEY);
}

function todayAiContext() {
  const todayRecords = records.filter((record) => isToday(record.time || record.createdAt));
  return {
    todayMeals: todayRecords.filter((record) => record.type === "meal"),
    todaySymptoms: todayRecords.filter((record) => record.type === "symptom"),
    todayGoodStatus: todayRecords.filter((record) => record.type === "good"),
    sevenDaySummary: sevenDaySummary(),
    comfortFoods: SAFE_FOODS,
    cautionFoods: WATCH_FOODS
  };
}

function aiPayload(extra = {}) {
  return { ...todayAiContext(), recentMessages: recentAiMessages(), aiCareSession: readCareSession(), ...extra };
}

async function sendAiMessage(forcedMessage = "", extraPayload = {}) {
  const input = document.querySelector("[data-ai-message]");
  const userMessage = forcedMessage || input?.value.trim() || "";
  if (!userMessage || aiLoading) return;
  appendChatMessage({ role: "user", content: userMessage });
  aiLoading = true;
  render();
  try {
    const response = await fetch("/api/ai/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(aiPayload({ userMessage, ...extraPayload }))
    });
    const data = await readApiJson(response, "小胃助手暂时没连上，可以稍后再试。");
    if (!response.ok || data.ok === false) throw new Error(data?.error || data?.message || "小胃助手暂时没连上，可以稍后再试。");
    if (data.session) saveCareSession(data.session);
    appendChatMessage(aiMessageFromResponse(data));
  } catch (error) {
    appendChatMessage({ role: "assistant", content: friendlyAiError(error) });
  } finally {
    aiLoading = false;
    render();
  }
}

async function sendAiPhoto() {
  if (!selectedPhotoDataUrl || aiLoading) {
    showToast("先选择一张食物照片");
    return;
  }
  const optionalText = document.querySelector("[data-ai-message]")?.value.trim() || "";
  appendChatMessage({ role: "user", content: optionalText ? `发了一张食物照片：${optionalText}` : "发了一张食物照片，想整理成饮食记录。" });
  aiLoading = true;
  render();
  try {
    const response = await fetch("/api/ai/photo-record", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(aiPayload({ image: selectedPhotoDataUrl, optionalText }))
    });
    const data = await readApiJson(response, "照片识别暂时不可用，可以补一句文字，我来帮你整理记录。");
    if (!response.ok || data.ok === false) throw new Error(data?.error || data?.message || "照片识别暂时不可用，可以补一句文字，我来帮你整理记录。");
    if (data.session) saveCareSession(data.session);
    appendChatMessage(aiMessageFromResponse(data));
    selectedPhotoDataUrl = "";
    selectedPhotoName = "";
  } catch (error) {
    appendChatMessage({ role: "assistant", content: friendlyAiError(error, "照片识别暂时不可用，可以补一句文字，我来帮你整理记录。") });
  } finally {
    aiLoading = false;
    render();
  }
}

function aiMessageFromResponse(data) {
  const drafts = Array.isArray(data.drafts)
    ? data.drafts.map((draft) => ({ ...draft, draftId: uid(), status: "pending" }))
    : [];
  return {
    role: "assistant",
    content: data.content || "我帮你整理好了，确认后就能保存。",
    questions: Array.isArray(data.questions) ? data.questions : [],
    advice: Array.isArray(data.advice) ? data.advice : [],
    shouldOfferRecord: Boolean(data.shouldOfferRecord),
    redFlagMessage: data.redFlagMessage || "",
    provider: data.provider || "dashscope",
    model: data.model || "",
    createdAt: data.createdAt || new Date().toISOString(),
    relatedDraftIds: drafts.map((draft) => draft.draftId),
    drafts
  };
}

async function readApiJson(response, fallback) {
  const text = await response.text();
  if (!text.trim()) throw new Error(fallback);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(fallback);
  }
}

function friendlyAiError(error, fallback = "小胃助手暂时没连上，可以稍后再试。") {
  const message = String(error?.message || "");
  if (!message || isTechnicalAiError(message)) return fallback;
  return message;
}

function isTechnicalAiError(message) {
  const text = String(message || "");
  return (
    text === "Failed to fetch" ||
    text.includes("NetworkError") ||
    text.includes("JSON") ||
    text.includes("Unexpected end") ||
    text.includes("Failed to execute 'json'") ||
    text.includes("SyntaxError") ||
    text.includes("Not Found")
  );
}

function saveAiDraft(draftId) {
  const card = [...document.querySelectorAll("[data-draft-id]")].find((item) => item.dataset.draftId === draftId);
  if (!card) return;
  const type = card.dataset.draftType;
  const value = (name) => card.querySelector(`[data-draft-field="${name}"]`)?.value.trim() || "";
  if (type === "meal") {
    upsertRecord({ type: "meal", food: value("foodName") || "未命名食物", time: value("time") || nowLocalInput(), amount: value("amount") || "正常", tags: splitDraftList(value("tags")) });
  } else if (type === "good" || type === "good_status") {
    upsertRecord({ type: "good", time: value("time") || nowLocalInput(), note: value("note") || "今天还不错" });
  } else {
    upsertRecord({ type: "symptom", time: value("time") || nowLocalInput(), pain: Math.min(10, Math.max(0, Number(value("painLevel") || 0))), symptoms: splitDraftList(value("symptoms")), cause: value("cause"), note: value("cause") });
  }
  updateDraftStatus(draftId, "saved");
  showToast("记录已保存");
  render();
}

function cancelAiDraft(draftId) {
  updateDraftStatus(draftId, "cancelled");
  showToast("草稿已取消");
  render();
}

function updateDraftStatus(draftId, status) {
  const nextMessages = readChatMessages().map((message) => ({
    ...message,
    drafts: Array.isArray(message.drafts) ? message.drafts.map((draft) => draft.draftId === draftId ? { ...draft, status } : draft) : message.drafts
  }));
  saveChatMessages(nextMessages);
}

function splitDraftList(value) {
  return String(value || "").split(/[、,，\s]+/).map((item) => item.trim()).filter(Boolean).slice(0, 10);
}

async function handleAiPhotoInput(input) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    selectedPhotoDataUrl = await compressImage(file);
    selectedPhotoName = file.name;
    showToast("照片已选择，可以发送给小胃");
    render();
  } catch {
    showToast("照片读取失败，可以重新选一张");
  }
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const image = new Image();
      image.onerror = reject;
      image.onload = () => {
        const maxSize = 1024;
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function clearAiChat() {
  if (!window.confirm("清空本机聊天记录？不会删除已经保存的饮食和不舒服记录。")) return;
  saveChatMessages([]);
  resetCareSession();
  selectedPhotoDataUrl = "";
  selectedPhotoName = "";
  showToast("聊天已清空");
  render();
}

function startNewAiChat() {
  saveChatMessages([]);
  resetCareSession();
  selectedPhotoDataUrl = "";
  selectedPhotoName = "";
  showToast("已开始新的对话");
  render();
}

function render() {
  const path = currentPath();
  if (path === "/") app.innerHTML = homeView();
  else if (path === "/meal") app.innerHTML = mealFormView();
  else if (path === "/symptom") app.innerHTML = symptomFormView();
  else if (path === "/good") app.innerHTML = goodFormView();
  else if (path === "/history" || path === "/stats") app.innerHTML = reviewView();
  else if (path === "/records") app.innerHTML = recordsView();
  else if (path === "/safe-foods") app.innerHTML = safeFoodsView();
  else if (path === "/watch-foods") app.innerHTML = watchFoodsView();
  else if (path === "/settings") app.innerHTML = settingsView();
  else if (path === "/assistant") app.innerHTML = assistantView();
  else if (path.startsWith("/day/")) app.innerHTML = dateDetailView(decodeURIComponent(path.replace("/day/", "")));
  else if (path.startsWith("/record/")) app.innerHTML = detailView(decodeURIComponent(path.replace("/record/", "")));
  else app.innerHTML = notFoundView();
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("[data-link]");
  if (link) {
    event.preventDefault();
    navigate(link.getAttribute("href"));
    return;
  }

  const chip = event.target.closest("[data-chip]");
  if (chip) {
    chip.classList.toggle("selected");
    chip.setAttribute("aria-pressed", chip.classList.contains("selected"));
    return;
  }

  const actionEl = event.target.closest("[data-action]");
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  const id = actionEl.dataset.id;

  if (action === "back") goBack();
  if (action === "new-meal") navigate("/meal");
  if (action === "new-symptom") navigate("/symptom");
  if (action === "new-good") navigate("/good");
  if (action === "go-home") navigate("/");
  if (action === "go-history") navigate("/history");
  if (action === "go-settings") navigate("/settings");
  if (action === "open-assistant") navigate("/assistant");
  if (action === "summarize-day") summarizeDay(actionEl.dataset.key);
  if (action === "edit-record") editRecord(id);
  if (action === "delete-record") deleteRecord(id);
  if (action === "show-pwa-modal") openModal("pwa");
  if (action === "show-export-modal") openModal("export");
  if (action === "show-about-modal") openModal("about");
  if (action === "show-version-modal") openModal("version");
  if (action === "close-modal") closeModal();
  if (action === "confirm-export") { exportData(); closeModal(); }
  if (action === "send-ai-message") sendAiMessage();
  if (action === "send-ai-photo") sendAiPhoto();
  if (action === "offer-ai-record") sendAiMessage("保存吧", { userConfirmedRecord: true });
  if (action === "save-ai-draft") saveAiDraft(id);
  if (action === "cancel-ai-draft") cancelAiDraft(id);
  if (action === "save-demo-draft") {
    upsertRecord({ type: "symptom", time: nowLocalInput(), symptoms: ["胀气"], cause: "麻辣烫", pain: 3, note: "AI 示例草稿" });
    showToast("示例草稿已保存");
    navigate("/history");
  }
  if (action === "cancel-demo-draft") showToast("草稿已取消");
  if (action === "clear-ai-chat") clearAiChat();
  if (action === "start-new-ai-chat") startNewAiChat();
  if (action === "pick-ai-photo") document.querySelector("[data-ai-photo]")?.click();
  if (action === "focus-ai-input") document.querySelector("[data-ai-message]")?.focus();
});

document.addEventListener("input", (event) => {
  if (event.target.name === "pain") {
    const output = document.querySelector("[data-pain-output]");
    if (output) output.textContent = event.target.value;
    event.target.closest(".pain-scale")?.style.setProperty("--pain-percent", `${Number(event.target.value) * 10}%`);
  }
});

document.addEventListener("change", (event) => {
  if (event.target.matches("[data-ai-photo]")) handleAiPhotoInput(event.target);
  if (event.target.matches('.segmented input[type="radio"]')) {
    event.target.closest(".segmented")?.querySelectorAll("label").forEach((label) => {
      label.classList.toggle("active", label.querySelector("input")?.checked);
    });
  }
});

document.addEventListener("submit", (event) => {
  const form = event.target.closest("form");
  if (!form) return;
  event.preventDefault();
  if (form.dataset.form === "meal") handleMealSubmit(form);
  if (form.dataset.form === "symptom") handleSymptomSubmit(form);
  if (form.dataset.form === "good") handleGoodSubmit(form);
});

window.addEventListener("popstate", render);
window.addEventListener("online", () => showToast("网络已恢复"));
window.addEventListener("offline", () => showToast("当前离线，已使用本机缓存"));

const redirectedPath = sessionStorage.getItem("stomach-pwa-redirect");
if (redirectedPath) {
  sessionStorage.removeItem("stomach-pwa-redirect");
  window.history.replaceState({}, "", redirectedPath);
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    try {
      await navigator.serviceWorker.register("/service-worker.js");
    } catch {
      showToast("离线缓存暂时不可用");
    }
  });
}

render();
