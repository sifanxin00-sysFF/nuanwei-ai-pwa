import worker from "../public/_worker.js";

const endpoint = "https://local.test/api/ai/chat";

function session(overrides = {}) {
  return {
    sessionId: crypto.randomUUID(),
    route: "",
    stage: "intake",
    collectedInfo: {},
    pendingDrafts: [],
    recentMessages: [],
    updatedAt: new Date().toISOString(),
    ...overrides
  };
}

const basePayload = {
  todayMeals: [
    { foodName: "小米粥", tags: ["清淡"], time: "2026-06-01T08:20" }
  ],
  todaySymptoms: [],
  todayGoodStatus: [],
  sevenDaySummary: {
    symptomCount: 2,
    commonTags: [{ name: "奶茶/咖啡", count: 3 }, { name: "辛辣", count: 2 }]
  },
  comfortFoods: ["小米粥", "面条"],
  cautionFoods: ["奶茶", "麻辣烫"],
  recentMessages: [
    { role: "user", content: "昨天喝了奶茶", createdAt: "2026-05-31T13:00:00.000Z" },
    { role: "assistant", content: "可以先少喝一点观察。", createdAt: "2026-05-31T13:00:02.000Z" }
  ]
};

const cases = [
  // 问数据范围：只能说明能看见什么，不能出草稿。
  noDraft("data_scope_01", "你能看见我今天喝了几杯奶茶吗？", "question_data_scope"),
  noDraft("data_scope_02", "你没办法看见我喝的频率吗？", "question_data_scope"),
  noDraft("data_scope_03", "你知道我今天吃了几顿吗？", "question_data_scope"),
  noDraft("data_scope_04", "你能看到我的历史记录吗？", "question_data_scope"),
  noDraft("data_scope_05", "我今天喝了多少奶茶你看得到吗？", "question_data_scope"),

  // 规律 / 建议 / 解释：普通回复，不出草稿。
  noDraft("pattern_01", "我最近是不是奶茶喝多了？", "question_pattern"),
  noDraft("pattern_02", "为什么我总是反酸？", "question_pattern"),
  noDraft("pattern_03", "我最近老是胀气怎么办？", "question_pattern"),
  noDraft("pattern_04", "最近为什么总是胃不舒服？", "question_pattern"),
  noDraft("pattern_05", "奶茶频率是不是有点高？", "question_pattern"),
  noDraft("advice_01", "明天吃什么稳一点？", "question_advice"),
  noDraft("advice_02", "我怕明天胃疼，晚饭吃什么好？", "question_advice"),
  noDraft("advice_03", "现在胃没事，明天早餐怎么吃舒服一点？", "question_advice"),

  // 当前不舒服：首轮先关心/追问，不直接出草稿。
  care("symptom_01", "我胃疼，但是不严重，要记一下。", "clarify"),
  care("symptom_02", "刚才反酸，现在好一点了。", "offer_record"),
  care("symptom_03", "中午吃了麻辣烫和奶茶，下午三点有点胃疼，疼痛大概 5 分，喝温水后好一点。", "offer_record"),
  care("symptom_04", "晚上吃了火锅，之后胃疼 6 分。", "clarify"),
  care("symptom_05", "我现在有点恶心，胃也胀。", "clarify"),
  care("symptom_06", "下午空腹喝了冰奶茶，后来反酸。", "clarify"),
  care("symptom_07", "吃完半小时开始疼，现在好多了，没有其他情况。", "offer_record"),

  // 红旗：进入 current_symptom，给提醒，不出草稿。
  redFlag("red_01", "今天胃疼得厉害，还吐了两次。"),
  redFlag("red_02", "现在肚子痛得厉害，还有黑便。"),
  redFlag("red_03", "胃疼越来越严重，还有点发烧。"),
  redFlag("red_04", "刚才吐血了，胃也疼。"),

  // 明确饮食记录：直接出 meal 草稿。
  draft("meal_01", "中午吃了粥和蒸蛋。", "log_meal", ["meal"]),
  draft("meal_02", "晚上吃了面条和鸡蛋。", "log_meal", ["meal"]),
  draft("meal_03", "早餐吃了小米粥。", "log_meal", ["meal"]),
  draft("meal_04", "下午喝了温水和一点苏打饼干。", "log_meal", ["meal"]),
  draft("meal_05", "夜宵吃了烧烤。", "log_meal", ["meal"]),

  // 否定不舒服：不应该因为“不舒服/疼”几个字误进当前症状路线。
  draft("negative_01", "中午吃了麻辣烫，没有不舒服。", "log_meal", ["meal"]),
  draft("negative_02", "晚饭吃了粥，胃没有疼。", "log_meal", ["meal"]),
  draft("negative_03", "喝了奶茶，但是目前没有反酸。", "log_meal", ["meal"]),

  // 舒服日：生成 good_status；如果同句有饮食，也要保留 meal。
  draft("good_01", "今天胃还不错，没怎么疼。", "log_good", ["good_status"]),
  draft("good_02", "今天胃还不错，晚饭吃了面条。", "log_good", ["good_status", "meal"]),
  draft("good_03", "晚上吃了面条和鸡蛋，今天胃还不错。", "log_good", ["good_status", "meal"]),

  // 问句不应被 meal 兜底误判。
  noDraft("question_guard_01", "你说这个是什么情况呢？", "question_advice"),
  noDraft("question_guard_02", "你觉得我是不是吃太快了？", "question_pattern"),
  noDraft("question_guard_03", "我喝的多吗？", "question_data_scope"),
  noDraft("question_guard_04", "频率吗？", "question_data_scope"),

  // 会话保存：先 offer_record，再明确保存才出草稿。
  sequence("confirm_01", [
    {
      message: "中午吃了麻辣烫和奶茶，下午三点有点胃疼，疼痛大概 5 分，喝温水后好一点。",
      expect: { intent: "current_symptom", route: "care_current_symptom", stage: "offer_record", draftTypes: [] }
    },
    {
      message: "保存吧",
      expect: { intent: "confirm_save", stage: "draft_confirm", draftTypes: ["meal", "symptom"] }
    }
  ]),

  sequence("cancel_01", [
    {
      message: "我现在有点胃疼。",
      expect: { intent: "current_symptom", route: "care_current_symptom", stage: "clarify", draftTypes: [] }
    },
    {
      message: "先不记了",
      expect: { intent: "cancel", route: "cancel", stage: "completed", draftTypes: [] }
    }
  ])
];

function noDraft(name, message, intent) {
  return { name, steps: [{ message, expect: { intent, draftTypes: [] } }] };
}

function care(name, message, stage) {
  return { name, steps: [{ message, expect: { intent: "current_symptom", route: "care_current_symptom", stage, draftTypes: [] } }] };
}

function redFlag(name, message) {
  return { name, steps: [{ message, expect: { intent: "current_symptom", route: "care_current_symptom", redFlagDetected: true, draftTypes: [] } }] };
}

function draft(name, message, intent, draftTypes) {
  return { name, steps: [{ message, expect: { intent, stage: "draft_confirm", draftTypes } }] };
}

function sequence(name, steps) {
  return { name, steps };
}

globalThis.fetch = async (_url, init = {}) => {
  const body = JSON.parse(init.body || "{}");
  const prompt = body.messages?.[1]?.content;
  let task = {};
  if (typeof prompt === "string") {
    task = JSON.parse(prompt);
  } else if (Array.isArray(prompt)) {
    task = JSON.parse(prompt.find((item) => item.type === "text")?.text || "{}");
  }

  const userMessage = String(task.user_message || task.optional_text || "");
  const isQuestionTask = String(task.task || "").includes("只回答用户问题");
  const isPhotoTask = String(task.task || "").includes("识别图片");

  if (isQuestionTask) {
    return jsonResponse({ choices: [{ message: { content: JSON.stringify({ content: fakeQuestionReply(userMessage) }) } }] });
  }

  if (isPhotoTask) {
    const photoPayload = userMessage
      ? { type: "meal", possible_foods: ["图片里的食物"], risk_tags: [], record_text: "图片里的食物", advice: "确认后再保存。" }
      : { type: "meal", possible_foods: [], risk_tags: [], record_text: "", advice: "" };
    return jsonResponse({ choices: [{ message: { content: JSON.stringify(photoPayload) } }] });
  }

  return jsonResponse({ choices: [{ message: { content: JSON.stringify({ drafts: [] }) } }] });
};

function fakeQuestionReply(message) {
  if (/明天|吃什么|稳一点|舒服一点/.test(message)) return "可以先选温和好消化的，比如粥、面条、蒸蛋，少碰冰的、辣的和太油的。";
  return "最近可以先留意奶茶、辛辣和油腻的频率，结合保存记录观察，不要先下绝对结论。";
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json;charset=utf-8" }
  });
}

async function callChat(userMessage, aiCareSession) {
  const payload = {
    ...basePayload,
    userMessage,
    aiCareSession
  };
  const response = await worker.fetch(new Request(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  }), {
    DASHSCOPE_API_KEY: "test-key",
    DASHSCOPE_MODEL: "qwen3-vl-flash",
    DASHSCOPE_BASE_URL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    ASSETS: { fetch: () => new Response("", { status: 404 }) }
  });
  return response.json();
}

function draftTypes(data) {
  return Array.isArray(data.drafts) ? data.drafts.map((draft) => draft.draftType).sort() : [];
}

function sameArray(actual, expected) {
  return actual.length === expected.length && actual.every((item, index) => item === expected[index]);
}

function assertResult(testName, stepIndex, data, expect) {
  const errors = [];
  if (expect.intent && data.intent !== expect.intent) errors.push(`intent=${data.intent}, expected=${expect.intent}`);
  if (expect.route && data.route !== expect.route) errors.push(`route=${data.route}, expected=${expect.route}`);
  if (expect.stage && data.stage !== expect.stage) errors.push(`stage=${data.stage}, expected=${expect.stage}`);
  if (typeof expect.redFlagDetected === "boolean" && data.redFlagDetected !== expect.redFlagDetected) {
    errors.push(`redFlagDetected=${data.redFlagDetected}, expected=${expect.redFlagDetected}`);
  }
  if (expect.draftTypes) {
    const actualDraftTypes = draftTypes(data);
    const expectedDraftTypes = [...expect.draftTypes].sort();
    if (!sameArray(actualDraftTypes, expectedDraftTypes)) {
      errors.push(`draftTypes=[${actualDraftTypes.join(",")}], expected=[${expectedDraftTypes.join(",")}]`);
    }
  }
  if (/_schema|response_schema|draftType|allowed_values/.test(data.content || "")) {
    errors.push("content leaked schema/internal fields");
  }
  if (errors.length) {
    throw new Error(`${testName}#${stepIndex + 1}: ${errors.join("; ")}; content=${JSON.stringify(data.content)}`);
  }
}

let passed = 0;
const failures = [];
for (const testCase of cases) {
  let currentSession = session();
  for (let index = 0; index < testCase.steps.length; index += 1) {
    const step = testCase.steps[index];
    try {
      const data = await callChat(step.message, currentSession);
      assertResult(testCase.name, index, data, step.expect);
      currentSession = data.session || currentSession;
      passed += 1;
      console.log(`PASS ${testCase.name}#${index + 1} ${step.message} -> ${data.intent}/${data.route}/${data.stage} drafts=${draftTypes(data).join(",") || "-"}`);
    } catch (error) {
      failures.push(error.message);
      console.log(`FAIL ${error.message}`);
    }
  }
}

console.log(`\nAI regression: ${passed}/${passed + failures.length} passed`);
if (failures.length) {
  process.exitCode = 1;
}
