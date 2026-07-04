const DEFAULT_BASE_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1";
const DEFAULT_MODEL = "qwen3-vl-flash";
const PROVIDER = "dashscope";

const SYSTEM_PROMPT = `你是「暖胃」App 里的小胃助手。
你不是医生，也不是冷冰冰的记录工具。
你的任务是陪用户把饮食和胃不舒服的情况慢慢说清楚，并在合适的时候帮用户整理成记录。

最高规则：
如果用户提到当前不舒服，先关心当前状态，不要急着记录。
你需要先追问关键信息，判断是否有严重情况，再给低风险生活建议，最后才询问是否帮她保存记录。

你不能做医学诊断。
你不能开药。
你不能替代医生。
你不能说某个食物一定导致胃疼。
你不能使用“危险食物”“必须禁吃”“一定是因为”等绝对化表达。
你不能制造焦虑，也不能吓人。

你可以说：
- 先别急着记，我先看看你现在怎么样。
- 大概吃完多久开始疼？
- 现在疼痛大概是 1 到 10 里的几分？
- 现在还疼吗？有没有反酸、恶心，或者越来越严重？
- 先喝点温水，坐着休息一会儿，别马上躺下。
- 今天先少碰辣的、冰的和太油的。
- 如果疼痛持续加重或一直不缓解，建议及时就医。
- 我可以帮你把这次情况整理成记录，要不要保存？

语气要求：
 - 温柔
 - 克制
 - 像陪她慢慢理清情况
 - 不像医院系统
 - 不像医生训话
 - 不要土味情话
 - 不要过度暧昧
- 不要输出很长`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const accept = request.headers.get("accept") || "";

    if (url.pathname === "/api/ai/chat") {
      return handleAiChat(request, env);
    }

    if (url.pathname === "/api/ai/photo-record") {
      return handlePhotoRecord(request, env);
    }

    const isPageRoute = request.method === "GET"
      && accept.includes("text/html")
      && !url.pathname.includes(".");

    if (isPageRoute) {
      return env.ASSETS.fetch(new Request(`${url.origin}/`, request));
    }

    const response = await env.ASSETS.fetch(request);
    if (response.status !== 404 || request.method !== "GET") {
      return response;
    }

    if (!accept.includes("text/html")) {
      return response;
    }

    return env.ASSETS.fetch(new Request(`${url.origin}/`, request));
  }
};

async function handleAiChat(request, env) {
  if (request.method !== "POST") {
    return json({ ok: false, code: "METHOD_NOT_ALLOWED", error: "这个接口只支持 POST 请求。" }, 405);
  }

  if (!env.DASHSCOPE_API_KEY) {
    return json({
      ok: false,
      code: "AI_KEY_MISSING",
      error: "AI 接口还没配置好，需要先配置阿里云百炼 API Key。"
    }, 503);
  }

  let payload;
  try {
    payload = await readJson(request, 120_000);
  } catch (error) {
    return json({
      ok: false,
      code: error.message === "PAYLOAD_TOO_LARGE" ? "PAYLOAD_TOO_LARGE" : "BAD_JSON",
      error: "请求内容格式不对，可以稍后再试。"
    }, error.message === "PAYLOAD_TOO_LARGE" ? 413 : 400);
  }

  const model = env.DASHSCOPE_MODEL || DEFAULT_MODEL;
  const baseURL = (env.DASHSCOPE_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const safePayload = sanitizeChatPayload(payload);

  try {
    return json(await runChatWorkflow({
      payload: safePayload,
      baseURL,
      key: env.DASHSCOPE_API_KEY,
      model
    }));
  } catch (error) {
    if (error?.name === "TimeoutError") {
      return json({
        ok: false,
        code: "AI_TIMEOUT",
        error: "这次整理有点慢，可以稍后再试。"
      }, 504);
    }

    return json({
      ok: false,
      code: "DASHSCOPE_FAILED",
      error: "小胃助手暂时没连上，可以稍后再试。"
    }, 502);
  }
}

async function handlePhotoRecord(request, env) {
  if (request.method !== "POST") {
    return json({ ok: false, code: "METHOD_NOT_ALLOWED", error: "这个接口只支持 POST 请求。" }, 405);
  }

  if (!env.DASHSCOPE_API_KEY) {
    return json({
      ok: false,
      code: "AI_KEY_MISSING",
      error: "AI 接口还没配置好，需要先配置阿里云百炼 API Key。"
    }, 503);
  }

  let payload;
  try {
    payload = await readJson(request, 2_500_000);
  } catch (error) {
    return json({
      ok: false,
      code: error.message === "PAYLOAD_TOO_LARGE" ? "PAYLOAD_TOO_LARGE" : "BAD_JSON",
      error: "照片内容没有读取成功，可以重新选一张试试。"
    }, error.message === "PAYLOAD_TOO_LARGE" ? 413 : 400);
  }

  const image = String(payload.image || "");
  if (!image.startsWith("data:image/")) {
    return json({
      ok: false,
      code: "BAD_IMAGE",
      error: "照片内容没有读取成功，可以重新选一张试试。"
    }, 400);
  }

  const model = env.DASHSCOPE_MODEL || DEFAULT_MODEL;
  const baseURL = (env.DASHSCOPE_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");

  try {
    const response = await callDashScope({
      baseURL,
      key: env.DASHSCOPE_API_KEY,
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: buildPhotoTaskPrompt(payload) },
            { type: "image_url", image_url: { url: image } }
          ]
        }
      ],
      maxTokens: 700,
      jsonMode: false
    });

    if (!response.ok) {
      return json({
        ok: false,
        code: "VISION_FAILED",
        error: "照片识别暂时没成功，可以补一句文字，我来帮你整理记录。"
      });
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content || "";
    const parsed = parseAiJson(content) || {};
    return json(normalizePhotoResult(parsed, model, payload));
  } catch {
    return json({
      ok: false,
      code: "VISION_FAILED",
      error: "照片识别暂时没成功，可以补一句文字，我来帮你整理记录。"
    });
  }
}

function callDashScope({ baseURL, key, model, messages, maxTokens, jsonMode = true }) {
  const body = {
    model,
    messages,
    temperature: 0.2,
    max_tokens: maxTokens
  };
  if (jsonMode) body.response_format = { type: "json_object" };

  return fetch(`${baseURL}/chat/completions`, {
    method: "POST",
    headers: {
      "authorization": `Bearer ${key}`,
      "content-type": "application/json"
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25_000)
  });
}

async function readJson(request, maxBytes) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length && length > maxBytes) throw new Error("PAYLOAD_TOO_LARGE");

  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw new Error("PAYLOAD_TOO_LARGE");
  return JSON.parse(text || "{}");
}

function sanitizeChatPayload(payload = {}) {
  return {
    userMessage: String(payload.userMessage || "").slice(0, 1200),
    todayMeals: Array.isArray(payload.todayMeals) ? payload.todayMeals.slice(0, 20) : [],
    todaySymptoms: Array.isArray(payload.todaySymptoms) ? payload.todaySymptoms.slice(0, 20) : [],
    todayGoodStatus: Array.isArray(payload.todayGoodStatus) ? payload.todayGoodStatus.slice(0, 5) : [],
    sevenDaySummary: payload.sevenDaySummary || {},
    comfortFoods: Array.isArray(payload.comfortFoods) ? payload.comfortFoods.slice(0, 12) : [],
    cautionFoods: Array.isArray(payload.cautionFoods) ? payload.cautionFoods.slice(0, 12) : [],
    userConfirmedRecord: Boolean(payload.userConfirmedRecord),
    aiCareSession: normalizeSession(payload.aiCareSession),
    recentMessages: Array.isArray(payload.recentMessages)
      ? payload.recentMessages.slice(-8).map((message) => ({
        role: message.role === "assistant" ? "assistant" : "user",
        content: String(message.content || "").slice(0, 600),
        createdAt: String(message.createdAt || "")
      }))
      : []
  };
}

function normalizeSession(session = {}) {
  const source = session && typeof session === "object" ? session : {};
  return {
    sessionId: String(source.sessionId || crypto.randomUUID()),
    route: String(source.route || ""),
    stage: String(source.stage || "intake"),
    collectedInfo: source.collectedInfo && typeof source.collectedInfo === "object" ? source.collectedInfo : {},
    pendingDrafts: Array.isArray(source.pendingDrafts) ? source.pendingDrafts.slice(0, 4) : [],
    recentMessages: Array.isArray(source.recentMessages) ? source.recentMessages.slice(-8) : [],
    updatedAt: String(source.updatedAt || new Date().toISOString())
  };
}

async function runChatWorkflow({ payload, baseURL, key, model }) {
  const intent = classifyIntent(payload);
  const message = payload.userMessage.trim();
  const session = payload.aiCareSession;
  const collectedInfo = mergeInfo(session.collectedInfo, extractInfo(message));

  if (intent === "confirm_save") {
    const drafts = draftsFromCollected(collectedInfo, session.route || "meal_only");
    return workflowJson({
      type: "record_draft",
      intent,
      route: session.route || "confirm_save",
      stage: "draft_confirm",
      content: "好，我先整理成草稿，你看一下再保存。",
      drafts,
      model,
      session: nextSession(session, session.route || "confirm_save", "draft_confirm", collectedInfo, drafts)
    });
  }

  if (intent === "cancel") {
    return workflowJson({
      type: "chat",
      intent,
      route: "cancel",
      stage: "completed",
      content: "好，那这次先不保存。你想继续说也可以。",
      model,
      session: nextSession(session, "cancel", "completed", {})
    });
  }

  if (intent === "question_data_scope") {
    return workflowJson({
      type: "chat",
      intent,
      route: "question_data_scope",
      stage: "completed",
      content: dataScopeReply(payload),
      model,
      session: nextSession(session, "question_data_scope", "completed", session.collectedInfo)
    });
  }

  if (intent === "current_symptom") {
    return currentSymptomWorkflow(payload, model, collectedInfo);
  }

  if (intent === "question_pattern" || intent === "question_advice") {
    const aiReply = await controlledQuestionReply({ payload, baseURL, key, model, intent });
    return workflowJson({
      type: "chat",
      intent,
      route: intent,
      stage: "completed",
      content: aiReply || analysisReply(payload),
      model,
      session: nextSession(session, intent, "completed", session.collectedInfo)
    });
  }

  if (intent === "log_meal" || intent === "log_good") {
    const aiDrafts = await extractRecordDrafts({ payload, baseURL, key, model, intent });
    const inferredDrafts = inferDraftsFromText(message).filter((draft) => !(isNegatedSymptomMessage(message) && draft.draftType === "symptom"));
    const fallbackDrafts = intent === "log_good"
      ? [{ draftType: "good_status", time: "未知", note: "AI 根据文字整理" }, ...inferredDrafts.filter((draft) => draft.draftType === "meal")]
      : (hasSymptomWords(message) && !isNegatedSymptomMessage(message) ? inferredDrafts : inferredDrafts.filter((draft) => draft.draftType === "meal"));
    const drafts = mergeDrafts(aiDrafts, fallbackDrafts)
      .filter((draft) => !(isNegatedSymptomMessage(message) && draft.draftType === "symptom"))
      .map(normalizeDraft)
      .filter(Boolean);
    return workflowJson({
      type: "record_draft",
      intent,
      route: intent,
      stage: "draft_confirm",
      content: intent === "log_good" ? "我帮你整理成舒服日草稿了，你确认后再保存。" : "我帮你整理成饮食草稿了，你确认后再保存。",
      drafts,
      model,
      session: nextSession(session, intent, "draft_confirm", collectedInfo, drafts)
    });
  }

  return workflowJson({
    type: "chat",
    intent,
    route: "unknown",
    stage: "clarify",
    content: "我有点没判断清楚。你是想问我一个问题，还是想让我帮你记录饮食或不舒服？",
    questions: ["你是想问问题，还是想记录？"],
    model,
    session: nextSession(session, "unknown", "clarify", collectedInfo)
  });
}

function classifyIntent(payload) {
  const message = payload.userMessage.trim();
  const session = payload.aiCareSession;
  const wantsSave = payload.userConfirmedRecord || /保存吧|帮我保存|确认保存|存进去|存一下|记下来/.test(message);
  const negatedSymptom = isNegatedSymptomMessage(message);
  if (wantsSave && ["offer_record", "draft_confirm"].includes(session.stage)) return "confirm_save";
  if (/取消|不保存|算了|先不记/.test(message)) return "cancel";
  if (isDataScopeQuestion(message)) return "question_data_scope";
  if (isGoodStatusMessage(message)) return "log_good";
  if (hasSymptomWords(message) && !negatedSymptom && !isQuestionMessage(message)) return "current_symptom";
  if (isQuestionMessage(message) && /最近|为什么|规律|是不是|总是|老是/.test(message) && !isCurrentSymptomReport(message)) return "question_pattern";
  if ((hasSymptomWords(message) && !negatedSymptom && hasMealWords(message)) || hasRedFlag(message) || isCurrentSymptomReport(message) || session.route === "care_current_symptom") return "current_symptom";
  if (hasRedFlag(message) || isCurrentSymptomReport(message) || session.route === "care_current_symptom") return "current_symptom";
  if (isQuestionMessage(message)) {
    if (/最近|规律|诱因|是不是|频率|几次|多少|为什么/.test(message)) return "question_pattern";
    return "question_advice";
  }
  if (hasMealWords(message) || firstFoodFromText(message)) return "log_meal";
  if (/建议|吃什么|稳一点|舒服一点/.test(message)) return "question_advice";
  return "unknown";
}

function isDataScopeQuestion(message) {
  const text = String(message || "");
  if (/^频率[吗嘛]?[？?]?$/.test(text)) return true;
  if (/(?:吃|喝)的?(?:多|少)吗[？?]?$/.test(text)) return true;
  if (/频率/.test(text) && !/(看见|看到|看得到|看得见|知道|能不能|有没有办法)/.test(text)) return false;
  const cues = [
    "看见",
    "看到",
    "看得到",
    "看得见",
    "知道我",
    "历史",
    "频率",
    "几次",
    "几顿",
    "多少次",
    "多少杯",
    "喝了多少",
    "喝了几",
    "喝的频率",
    "今天喝了几",
    "今天吃了几",
    "饮品次数"
  ];
  if (cues.some((cue) => text.includes(cue))) return true;
  return /(?:喝|吃).*(?:几次|几顿|多少次|多少杯|频率)/.test(text);
}

function workflowJson({
  type,
  intent,
  route,
  stage,
  content,
  questions = [],
  advice = [],
  shouldOfferRecord = false,
  drafts = [],
  analysis = null,
  redFlagDetected = false,
  redFlagMessage = "",
  model,
  session
}) {
  return {
    ok: true,
    type,
    intent,
    route,
    stage,
    content,
    questions: questions.slice(0, 3),
    advice: advice.slice(0, 3),
    shouldOfferRecord,
    drafts,
    analysis,
    redFlagDetected,
    redFlagMessage,
    provider: PROVIDER,
    model,
    createdAt: new Date().toISOString(),
    session
  };
}

function currentSymptomWorkflow(payload, model, collectedInfo) {
  const message = payload.userMessage.trim();
  const session = payload.aiCareSession;
  const redFlagDetected = hasRedFlag(message) || Boolean(collectedInfo.redFlags?.length);
  if (redFlagDetected) {
    return workflowJson({
      type: "chat",
      intent: "current_symptom",
      route: "care_current_symptom",
      stage: "offer_record",
      content: "这个情况不要只靠记录观察，建议尽快联系医生或去医院看看，别硬撑。",
      questions: ["现在身边有人可以陪你吗？"],
      advice: ["先暂停继续吃刺激性食物。", "如果症状还在加重，优先就医。"],
      shouldOfferRecord: true,
      redFlagDetected: true,
      redFlagMessage: "如果出现持续加重、黑便、呕血、持续呕吐、发热、明显消瘦、胸痛或呼吸困难，建议及时就医。",
      model,
      session: nextSession(session, "care_current_symptom", "offer_record", collectedInfo)
    });
  }

  const saysComfort = /好多了|好一点|缓解|不疼|没事|还好|没有其他|无其他|没有不舒服|胃还好|胃挺好/.test(message);
  if (saysComfort || hasEnoughSymptomInfo(collectedInfo)) {
    return workflowJson({
      type: "chat",
      intent: "current_symptom",
      route: "care_current_symptom",
      stage: "offer_record",
      content: "我大概明白了。先按温和一点的方式照顾它，今天别再刺激胃了。",
      advice: ["先少碰辣的、冰的和太油的。", "喝几口温水，坐着休息一会儿，别马上躺下。", "如果持续加重或一直不缓解，建议及时就医。"],
      shouldOfferRecord: true,
      model,
      session: nextSession(session, "care_current_symptom", "offer_record", collectedInfo)
    });
  }

  const questions = [];
  if (!collectedInfo.timeAfterMeal) questions.push("大概吃完多久开始不舒服的？");
  if (!collectedInfo.painLevel) questions.push("现在疼痛大概是 1 到 10 里的几分？");
  if (!collectedInfo.currentStatus) questions.push("现在还疼吗？有没有反酸、恶心、胀气，或者越来越严重？");
  return workflowJson({
    type: "chat",
    intent: "current_symptom",
    route: "care_current_symptom",
    stage: "clarify",
    content: "先别急着记，我先看看你现在怎么样。",
    questions,
    model,
    session: nextSession(session, "care_current_symptom", "clarify", collectedInfo)
  });
}

function hasEnoughSymptomInfo(info = {}) {
  return Boolean(info.painLevel && info.timeAfterMeal && info.currentStatus);
}

function dataScopeReply(payload) {
  const todayMealCount = payload.todayMeals.length;
  const recentMessageCount = payload.recentMessages.length;
  const summary = payload.sevenDaySummary || {};
  const commonTags = Array.isArray(summary.commonTags) ? summary.commonTags : [];
  const drinkTag = commonTags.find((item) => /奶茶|咖啡|生冷|冰饮/.test(String(item.name || item)));
  const drinkText = drinkTag ? `最近 7 天摘要里有「${drinkTag.name || drinkTag}」这个线索` : "最近 7 天摘要里暂时没有明确的饮品频率";
  return `我只能看见你已经保存过的记录、最近 7 天摘要和最近 ${recentMessageCount} 条聊天。今天已保存的饮食有 ${todayMealCount} 条；${drinkText}。没记录进去的饮品次数我看不到，之后喝的时候顺手记一下，我就能帮你一起看规律。`;
}

async function controlledQuestionReply({ payload, baseURL, key, model, intent }) {
  try {
    const response = await callDashScope({
      baseURL,
      key,
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildQuestionPrompt(payload, intent) }
      ],
      maxTokens: 360
    });
    if (!response.ok) return "";
    const data = await response.json();
    const parsed = parseAiJson(data?.choices?.[0]?.message?.content || "");
    const content = cleanContent(parsed?.content || parsed?.reply || parsed?.message || "");
    if (!content || isRecordyContent(content)) return "";
    return content.slice(0, 260);
  } catch {
    return "";
  }
}

async function extractRecordDrafts({ payload, baseURL, key, model, intent }) {
  try {
    const response = await callDashScope({
      baseURL,
      key,
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildExtractionPrompt(payload, intent) }
      ],
      maxTokens: 650
    });
    if (!response.ok) return [];
    const data = await response.json();
    const parsed = parseAiJson(data?.choices?.[0]?.message?.content || "");
    if (!parsed || isSchemaLeakObject(parsed)) return [];
    if (Array.isArray(parsed.drafts)) return parsed.drafts;
    return inferDrafts(parsed, payload.userMessage || "");
  } catch {
    return [];
  }
}

function buildQuestionPrompt(payload, intent) {
  return JSON.stringify({
    task: "只回答用户问题，不生成记录草稿，不说已经帮用户记录。输出 JSON。",
    output_schema: { content: "给用户看的简短回复" },
    intent,
    user_message: payload.userMessage,
    visible_scope: {
      todayMeals: payload.todayMeals.length,
      todaySymptoms: payload.todaySymptoms.length,
      todayGoodStatus: payload.todayGoodStatus.length,
      recentMessages: payload.recentMessages.length,
      sevenDaySummary: payload.sevenDaySummary
    },
    rules: [
      "不做医学诊断，不开药。",
      "不要说一定是某食物导致。",
      "不要生成 drafts，不要说帮用户保存或记录。",
      "如果问你能看见什么，只说已保存记录和摘要范围。"
    ]
  });
}

function buildExtractionPrompt(payload, intent) {
  return JSON.stringify({
    task: "只从用户明确描述中抽取记录草稿字段。输出 JSON，不要 Markdown。",
    intent,
    user_message: payload.userMessage,
    output_schema: {
      drafts: [
        {
          draftType: "meal | good_status",
          foodName: "仅 meal",
          time: "YYYY-MM-DDTHH:mm 或 未知",
          mealType: "早餐/午餐/晚餐/加餐/夜宵/未知",
          amount: "少量/正常/偏多/吃撑了/未知",
          temperature: "热/温/冷/冰/未知",
          eatingStatus: ["空腹太久/吃太快/吃太晚/情绪影响/正常"],
          tags: ["辛辣/油腻/生冷/过甜/过酸/奶茶/咖啡/碳酸/硬/难消化/清淡/暖胃"],
          note: "AI 根据文字整理"
        }
      ]
    },
    rules: [
      "用户是问句时不要生成草稿。",
      "不确定的字段写未知。",
      "note 固定写 AI 根据文字整理。"
    ]
  });
}

function buildCompanionResponse(payload, model) {
  const message = payload.userMessage.trim();
  if (!message) return null;

  const session = payload.aiCareSession;
  const collectedInfo = mergeInfo(session.collectedInfo, extractInfo(message));
  const redFlagDetected = hasRedFlag(message) || Boolean(collectedInfo.redFlags?.length);
  const wantsSave = payload.userConfirmedRecord || /保存|记录|记下来|存进去|存一下|帮我记/.test(message);
  const hasSymptom = hasSymptomWords(message);
  const hasMeal = hasMealWords(message) || Boolean(collectedInfo.food);
  const isQuestion = isQuestionMessage(message);
  const isAnalysis = isQuestion || /最近|为什么|规律|是不是|明天|建议|吃什么|喝多了|频率|看见|看到|知道|统计|什么情况|怎么回事|怎么办|舒服一点|稳一点/.test(message);
  const saysComfort = /好多了|好一点|缓解|不疼|没事|还好|没有其他|无其他|没有不舒服|胃还好|胃挺好/.test(message);

  if (wantsSave && ["offer_record", "draft_confirm"].includes(session.stage)) {
    const drafts = draftsFromCollected(collectedInfo, session.route);
    return companionJson({
      route: session.route || "care_current_symptom",
      stage: "draft_confirm",
      content: "好，我先整理成草稿，你看一下再保存。",
      drafts,
      confidence: 0.82,
      redFlagDetected,
      model,
      session: nextSession(session, session.route || "care_current_symptom", "draft_confirm", collectedInfo, drafts)
    });
  }

  if (redFlagDetected) {
    return companionJson({
      route: "care_current_symptom",
      stage: "comfort_advice",
      content: "这个情况不要只靠记录观察，建议尽快去医院或联系医生看看，别硬撑。",
      questions: ["现在身边有人可以陪你吗？", "如果症状还在加重，建议优先就医。"],
      advice: ["先暂停继续进食刺激性食物。", "如果可以，保留这次症状和饮食信息，方便之后说明情况。"],
      shouldOfferRecord: true,
      confidence: 0.9,
      redFlagDetected: true,
      redFlagMessage: "出现持续加重、黑便、呕血、发热、持续呕吐、胸痛或呼吸困难时，建议及时就医。",
      model,
      session: nextSession(session, "care_current_symptom", "offer_record", collectedInfo)
    });
  }

  if (isAnalysis && !hasSymptom && session.route !== "care_current_symptom") {
    return companionJson({
      route: "analysis_chat",
      stage: "completed",
      content: analysisReply(payload),
      confidence: 0.72,
      model,
      session: nextSession(session, "analysis_chat", "completed", collectedInfo)
    });
  }

  if (hasSymptom || session.route === "care_current_symptom") {
    if (saysComfort && session.stage === "clarify") {
      return companionJson({
        route: "care_current_symptom",
        stage: "offer_record",
        content: "那先按轻一点的方式处理，今天别再刺激它了。",
        advice: ["先少碰辣的、冰的和太油的。", "喝几口温水，坐着休息一会儿，别马上躺下。", "如果疼痛持续加重或一直不缓解，建议及时就医。"],
        shouldOfferRecord: true,
        confidence: 0.84,
        model,
        session: nextSession(session, "care_current_symptom", "offer_record", collectedInfo)
      });
    }

    if (!collectedInfo.painLevel || !collectedInfo.timeAfterMeal || !collectedInfo.currentStatus) {
      const questions = [];
      if (!collectedInfo.timeAfterMeal) questions.push("大概吃完多久开始不舒服的？");
      if (!collectedInfo.painLevel) questions.push("现在疼痛大概是 1 到 10 里的几分？");
      if (!collectedInfo.currentStatus) questions.push("现在还疼吗？有没有反酸、恶心、胀气，或者越来越严重？");
      return companionJson({
        route: "care_current_symptom",
        stage: "clarify",
        content: "先别急着记，我先看看你现在怎么样。",
        questions: questions.slice(0, 3),
        confidence: 0.86,
        model,
        session: nextSession(session, "care_current_symptom", "clarify", collectedInfo)
      });
    }

    return companionJson({
      route: "care_current_symptom",
      stage: "offer_record",
      content: "我大概明白了，先按温和一点的方式照顾它。",
      questions: ["现在有没有呕吐、黑便、发热，或者越来越疼？"],
      advice: ["先暂停辛辣、冰饮、奶茶和油腻。", "喝几口温水，坐着休息一会儿。", "如果持续加重或不缓解，建议及时就医。"],
      shouldOfferRecord: true,
      confidence: 0.82,
      model,
      session: nextSession(session, "care_current_symptom", "offer_record", collectedInfo)
    });
  }

  if (["meal_only", "photo_meal", "photo_text_meal"].includes(session.route) && saysComfort) {
    const drafts = draftsFromCollected(collectedInfo, session.route);
    return companionJson({
      route: session.route,
      stage: "draft_confirm",
      content: "好，那我先按普通饮食记录整理成草稿。",
      drafts,
      confidence: 0.78,
      model,
      session: nextSession(session, session.route, "draft_confirm", collectedInfo, drafts)
    });
  }

  if (hasMeal) {
    return companionJson({
      route: "meal_only",
      stage: "clarify",
      content: "我帮你记一下。吃完胃还好吗？如果没有不舒服，我就先按普通饮食记录整理。",
      questions: ["吃完胃还好吗？"],
      confidence: 0.8,
      model,
      session: nextSession(session, "meal_only", "clarify", collectedInfo)
    });
  }

  return companionJson({
    route: "clarify",
    stage: "clarify",
    content: "我可以陪你理一下，不过先告诉我：现在是想记录饮食，还是胃有点不舒服？",
    questions: ["现在是想记录饮食，还是胃有点不舒服？"],
    confidence: 0.55,
    model,
    session: nextSession(session, "clarify", "clarify", collectedInfo)
  });
}

function companionJson({
  route,
  stage,
  content,
  questions = [],
  advice = [],
  shouldOfferRecord = false,
  drafts = [],
  confidence = 0.7,
  redFlagDetected = false,
  redFlagMessage = "",
  model,
  session
}) {
  return {
    ok: true,
    route,
    stage,
    content,
    questions: questions.slice(0, 3),
    advice,
    shouldOfferRecord,
    drafts,
    confidence,
    redFlagDetected,
    redFlagMessage,
    provider: PROVIDER,
    model,
    createdAt: new Date().toISOString(),
    session
  };
}

function nextSession(session, route, stage, collectedInfo, pendingDrafts = session.pendingDrafts || []) {
  return {
    ...session,
    route,
    stage,
    collectedInfo,
    pendingDrafts,
    updatedAt: new Date().toISOString()
  };
}

function mergeInfo(current = {}, next = {}) {
  const merged = { ...current };
  for (const [key, value] of Object.entries(next)) {
    if (Array.isArray(value)) merged[key] = [...new Set([...(merged[key] || []), ...value])];
    else if (value !== undefined && value !== "") merged[key] = value;
  }
  return merged;
}

function extractInfo(message) {
  const info = {};
  const food = firstFoodFromText(message);
  if (food) info.food = food;
  const pain = inferPain(message);
  if (pain) info.painLevel = pain;
  const symptoms = inferSymptomsFromMessage(message);
  if (symptoms.length) info.symptoms = symptoms;
  const timeAfter = message.match(/吃完\s*((?:半小时|[0-9一二三四五六七八九十]+(?:分钟|小时)|一会儿|没多久|很快|马上).*?)(?:疼|痛|不舒服|反酸|胀|恶心)/)?.[1]?.trim();
  if (timeAfter) info.timeAfterMeal = `吃完${timeAfter}`;
  if (/现在|还|好多了|好一点|缓解|不疼|没事|还好/.test(message)) info.currentStatus = message.slice(0, 80);
  const redFlags = redFlagsFromMessage(message);
  if (redFlags.length) info.redFlags = redFlags;
  const relief = inferRelief(message);
  if (relief !== "未处理") info.reliefTried = relief;
  return info;
}

function hasMealWords(message) {
  if (isQuestionMessage(message)) return false;
  return /吃了|吃的|喝了|喝的是|早餐|午餐|晚餐|加餐|夜宵/.test(message);
}

function isQuestionMessage(message) {
  return /[？?]|吗$|嘛$|么$|能不能|能看见|看得见|有没有办法|怎么办|为什么|是不是|什么/.test(String(message).trim());
}

function hasSymptomWords(message) {
  return ["胃疼", "胃痛", "胃不舒服", "胃难受", "反酸", "胀气", "恶心", "烧心", "吃完难受", "有点疼", "现在不舒服", "不舒服", "疼痛", "疼"].some((word) => message.includes(word));
}

function isCurrentSymptomReport(message) {
  if (!hasSymptomWords(message)) return false;
  if (isNegatedSymptomMessage(message) || /没怎么疼|不疼|没有不舒服|胃还不错|胃还好|舒服/.test(message)) return false;
  return /现在|刚才|刚刚|这会|目前|今天|吃完|有点|疼痛\s*[0-9一二三四五六七八九十]|胃疼了|胃痛了|反酸了|胀气了|恶心了|不舒服了/.test(message);
}

function isNegatedSymptomMessage(message) {
  return /没有(?:不舒服|胃疼|胃痛|胃难受|反酸|胀气|恶心|烧心|疼)|没(?:有)?(?:不舒服|胃疼|胃痛|胃难受|反酸|胀气|恶心|烧心|疼)|胃没有疼|胃没疼|目前没有反酸|没有反酸|不疼/.test(message);
}

function isGoodStatusMessage(message) {
  if (/胃不舒服|不舒服|胃难受|反酸|胀气|恶心|烧心/.test(message)) return false;
  return /今天.*(胃还不错|没怎么疼|舒服|还好)|胃(还)?(不错|还好|挺好)|今天没怎么疼/.test(message);
}

function hasRedFlag(message) {
  return redFlagsFromMessage(message).length > 0;
}

function redFlagsFromMessage(message) {
  const flags = [];
  if (/剧烈|特别疼|疼得受不了/.test(message)) flags.push("剧烈腹痛");
  if (/越来越疼|持续加重|加重/.test(message)) flags.push("持续加重");
  if (/不缓解|一直疼|长时间/.test(message)) flags.push("持续不缓解");
  if (/呕血|吐血/.test(message)) flags.push("呕血");
  if (/吐了|吐过|吐出|呕吐/.test(message)) flags.push("持续呕吐");
  if (/黑便/.test(message)) flags.push("黑便");
  if (/持续呕吐|一直吐/.test(message)) flags.push("持续呕吐");
  if (/发热|发烧/.test(message)) flags.push("发热");
  if (/消瘦|瘦了很多/.test(message)) flags.push("明显消瘦");
  if (/晕厥|晕倒/.test(message)) flags.push("晕厥");
  if (/胸痛|呼吸困难/.test(message)) flags.push("胸痛或呼吸困难");
  return flags;
}

function inferSymptomsFromMessage(message) {
  const symptoms = [];
  if (/胃疼|胃痛|疼|痛/.test(message)) symptoms.push("胃疼");
  if (/反酸|酸水/.test(message)) symptoms.push("反酸");
  if (/胀气|胀/.test(message)) symptoms.push("胀气");
  if (/恶心/.test(message)) symptoms.push("恶心");
  if (/烧心/.test(message)) symptoms.push("烧心");
  if (/没胃口/.test(message)) symptoms.push("没胃口");
  return [...new Set(symptoms)];
}

function draftsFromCollected(info = {}, route = "") {
  const drafts = [];
  if (info.food || route === "meal_only") {
    drafts.push({
      draftType: "meal",
      foodName: info.food || "未知",
      time: "未知",
      mealType: inferMealType(info.food || ""),
      amount: "正常",
      temperature: inferTemperature(info.food || ""),
      eatingStatus: ["正常"],
      tags: inferTags(info.food || ""),
      note: "AI 根据文字整理",
      source: "chat",
      confidence: 0.78
    });
  }
  if ((info.symptoms || []).length || route === "care_current_symptom") {
    drafts.push({
      draftType: "symptom",
      time: info.timeAfterMeal || "未知",
      painLevel: info.painLevel ?? null,
      symptoms: info.symptoms || [],
      duration: "未知",
      reliefMethod: info.reliefTried || "未处理",
      reliefResult: /好多了|好一点|缓解/.test(info.currentStatus || "") ? "好一点" : "无",
      note: "AI 根据文字整理",
      source: "chat",
      confidence: 0.78
    });
  }
  return drafts;
}

function analysisReply(payload) {
  const message = payload.userMessage || "";
  if (/频率|看见|看到|看得到|喝了几次|喝多少|奶茶.*几次|奶茶.*频率/.test(message)) {
    return "我只能看见你已经保存过的记录、最近 7 天摘要和最近 8 条聊天。没记录进去的奶茶频率，我看不到；之后喝的时候顺手记一下，我就能帮你一起看规律。";
  }
  const summary = payload.sevenDaySummary || {};
  const symptomCount = Number(summary.symptomCount || 0);
  const tags = (summary.commonTags || []).map((item) => item.name || item).filter(Boolean).slice(0, 3).join("、");
  if (symptomCount > 0) {
    return `最近 7 天有 ${symptomCount} 次不舒服记录，可以先留意饮食节奏和刺激性食物${tags ? `，尤其是 ${tags}` : ""}。这只是记录观察，不是诊断。`;
  }
  return "最近记录里不舒服次数不多。明天可以先选温和一点的，比如粥、面条、鸡蛋羹，少碰冰饮、奶茶、太辣和太油的。";
}


function buildChatTaskPrompt(payload) {
  const visibleCounts = {
    todayMeals: payload.todayMeals.length,
    todaySymptoms: payload.todaySymptoms.length,
    todayGoodStatus: payload.todayGoodStatus.length,
    recentMessages: payload.recentMessages.length
  };
  return JSON.stringify({
    task: "根据用户这句话，生成简短的饮食/胃部不适记录建议。只输出 JSON 对象，不要 Markdown，不要解释字段，不要复述规则。",
    user_message: payload.userMessage,
    visible_scope: `你只能参考：今天饮食 ${visibleCounts.todayMeals} 条、今天不舒服 ${visibleCounts.todaySymptoms} 条、今天胃还不错 ${visibleCounts.todayGoodStatus} 条、最近 7 天摘要和最近 ${visibleCounts.recentMessages} 条聊天。不要声称看见全部历史。`,
    output_example: {
      type: "meal | symptom | mixed | good | chat",
      possible_foods: ["食物名，没有就空数组"],
      risk_tags: ["辛辣", "油腻", "生冷", "奶茶/咖啡"],
      record_text: "适合写进记录的一句话",
      advice: "一句简短、克制、不诊断的提醒",
      content: "给用户看的简短回复",
      drafts: [
        {
          draftType: "meal | symptom | good_status",
          foodName: "仅 meal",
          time: "YYYY-MM-DDTHH:mm 或 未知",
          mealType: "早餐/午餐/晚餐/加餐/夜宵/未知",
          amount: "少量/正常/偏多/吃撑了/未知",
          temperature: "热/温/冷/冰/未知",
          eatingStatus: ["空腹太久/吃太快/吃太晚/情绪影响/正常"],
          tags: ["辛辣/油腻/生冷/过甜/过酸/奶茶/咖啡/碳酸/硬/难消化/清淡/暖胃"],
          painLevel: "仅 symptom，0-10 数字或 null",
          symptoms: ["胃疼/反酸/胀气/恶心/烧心/没胃口"],
          duration: "仅 symptom，不知道就写未知",
          reliefMethod: "喝温水/休息/热敷/吃药/未处理/未知",
          reliefResult: "无/好一点/明显缓解/未知",
          note: "AI 根据文字整理"
        }
      ]
    },
    rules: [
      "如果用户是在问建议或原因，type 用 chat，不要生成 drafts。",
      "如果用户描述吃了什么，可以生成 meal 草稿。",
      "如果用户描述胃疼、反酸、胀气、恶心、烧心或没胃口，可以生成 symptom 草稿。",
      "如果同时有饮食和不舒服，可以生成两个草稿。",
      "不要医学诊断，不要开药，不要说一定是某食物导致。",
      "content 和 advice 都要短。"
    ],
    app_context: payload
  });
}

function buildPhotoTaskPrompt(payload = {}) {
  return JSON.stringify({
    task: "识别图片里可能的食物，只做饮食记录和风险提醒，不做医学诊断。必须只输出 JSON 对象，不要 Markdown，不要代码块。",
    output_schema: {
      type: "meal",
      possible_foods: ["可能的食物名"],
      risk_tags: ["辛辣/油腻/生冷/过甜/过酸/奶茶/咖啡/碳酸/硬/难消化/清淡/暖胃"],
      record_text: "适合写进饮食记录的一句话",
      advice: "一句简短提醒"
    },
    optional_text: String(payload.optionalText || "").slice(0, 500),
    context: {
      todaySymptoms: Array.isArray(payload.todaySymptoms) ? payload.todaySymptoms.slice(0, 10) : [],
      sevenDaySummary: payload.sevenDaySummary || {}
    }
  });
}

function parseAiJson(content) {
  try {
    return JSON.parse(content);
  } catch {
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function normalizeAiResult(parsed, model, payload = {}, companionFallback = null) {
  const createdAt = new Date().toISOString();
  const analysis = normalizeTextAnalysis(parsed, payload.userMessage || "");
  const aiContent = cleanContent(parsed.content || parsed.reply || parsed.message || "");

  if (shouldUseCareGate(payload, companionFallback)) {
    return companionFallback;
  }

  if (companionFallback?.route === "analysis_chat") {
    const content = isRecordyContent(aiContent)
      ? companionFallback.content
      : (aiContent || companionFallback.content);
    return {
      ok: true,
      type: "chat",
      route: "analysis_chat",
      stage: "completed",
      content: content.slice(0, 360),
      questions: [],
      advice: analysis.advice && !isRecordyContent(aiContent) ? [analysis.advice] : [],
      shouldOfferRecord: false,
      redFlagDetected: false,
      redFlagMessage: "",
      analysis,
      provider: PROVIDER,
      model,
      createdAt,
      session: companionFallback.session
    };
  }

  const textDrafts = inferDraftsFromText(payload.userMessage || "");
  const looseDrafts = filterDraftsByMessage(
    textDrafts.length ? mergeDrafts(inferDrafts(parsed, payload.userMessage), textDrafts) : inferDrafts(parsed, payload.userMessage),
    payload.userMessage || ""
  );
  const parsedDrafts = Array.isArray(parsed.drafts) ? parsed.drafts : [];
  const fallbackDrafts = Array.isArray(companionFallback?.drafts) ? companionFallback.drafts : [];
  if (parsedDrafts.length || looseDrafts.length || fallbackDrafts.length) {
    const normalizedDrafts = mergeDrafts(parsedDrafts, mergeDrafts(looseDrafts, fallbackDrafts))
      .slice(0, 4)
      .map(normalizeDraft)
      .filter(Boolean);
    return {
      ok: true,
      type: "record_draft",
      route: companionFallback?.route || "record_suggestion",
      stage: "draft_confirm",
      content: (aiContent || "我帮你整理成草稿了，你确认后再保存。").slice(0, 220),
      advice: analysis.advice ? [analysis.advice] : [],
      analysis,
      drafts: normalizedDrafts,
      provider: PROVIDER,
      model,
      createdAt,
      session: companionFallback?.session
    };
  }

  return {
    ok: true,
    type: "chat",
    route: companionFallback?.route || "chat",
    stage: companionFallback?.stage || "completed",
    content: (aiContent || companionFallback?.content || "我现在只能看见你今天的记录、最近 7 天摘要和最近 8 条聊天。你可以把具体情况发我，我会先帮你整理成草稿，确认后再保存。").slice(0, 360),
    questions: Array.isArray(parsed.questions) ? parsed.questions.slice(0, 3).map(String) : (companionFallback?.questions || []),
    advice: Array.isArray(parsed.advice) ? parsed.advice.slice(0, 3).map(String) : (analysis.advice ? [analysis.advice] : (companionFallback?.advice || [])),
    shouldOfferRecord: Boolean(parsed.shouldOfferRecord || companionFallback?.shouldOfferRecord),
    redFlagDetected: Boolean(companionFallback?.redFlagDetected),
    redFlagMessage: companionFallback?.redFlagMessage || "",
    analysis,
    provider: PROVIDER,
    model,
    createdAt,
    session: companionFallback?.session
  };
}

function shouldUseCareGate(payload = {}, companionFallback = null) {
  if (!companionFallback || payload.userConfirmedRecord) return false;
  if (companionFallback.route !== "care_current_symptom") return false;
  return companionFallback.stage !== "draft_confirm";
}

function isRecordyContent(content = "") {
  return /帮你.*(?:记|保存)|记下了|记录下|整理成草稿|草稿|确认后|待确认|保存这条记录/.test(String(content));
}

function normalizeTextAnalysis(parsed = {}, userMessage = "") {
  const source = parsed.analysis && typeof parsed.analysis === "object" ? parsed.analysis : parsed;
  const possibleFoods = normalizeTextArray(source.possible_foods || source.possibleFoods || source.foods || source.food || firstFoodFromText(userMessage));
  const riskTags = normalizeArray(
    normalizeTextArray(source.risk_tags || source.riskTags || source.tags || inferTags(`${possibleFoods.join("、")} ${userMessage}`)),
    ["辛辣", "油腻", "生冷", "过甜", "过酸", "奶茶/咖啡", "碳酸", "硬/难消化", "清淡", "暖胃"]
  );
  const inferredType = hasSymptomWords(userMessage)
    ? (possibleFoods.length ? "mixed" : "symptom")
    : (possibleFoods.length ? "meal" : "chat");
  return {
    type: String(source.type || inferredType).slice(0, 30),
    possible_foods: possibleFoods.slice(0, 6),
    risk_tags: riskTags.slice(0, 8),
    record_text: String(source.record_text || source.recordText || "").slice(0, 160),
    advice: cleanContent(source.advice || parsed.advice || "").slice(0, 180)
  };
}

function normalizePhotoResult(parsed, model, payload = {}) {
  const optionalText = String(payload.optionalText || "");
  const session = normalizeSession(payload.aiCareSession);
  const foods = normalizeTextArray(parsed.possible_foods || parsed.foods || parsed.food || parsed.possibleFoods)
    .filter(Boolean)
    .slice(0, 6);
  const textFood = firstFoodFromText(optionalText);
  const foodName = foods.join("、") || textFood || "照片里的食物";
  const collectedInfo = mergeInfo(session.collectedInfo, {
    food: foods.length || textFood ? foodName : "",
    symptoms: inferSymptomsFromMessage(optionalText)
  });

  if (hasSymptomWords(optionalText)) {
    return companionJson({
      route: "care_current_symptom",
      stage: "clarify",
      content: `${foods.length || textFood ? `我看起来像是${foodName}。` : "照片我还没看出明确食物。"}先别急着记，我先看看你现在怎么样。`,
      questions: ["大概吃完多久开始不舒服的？", "现在疼痛大概是 1 到 10 里的几分？", "现在还疼吗？有没有反酸、恶心，或者越来越严重？"],
      confidence: 0.82,
      model,
      session: nextSession(session, "care_current_symptom", "clarify", collectedInfo)
    });
  }

  if (!foods.length && !textFood) {
    return {
      ok: false,
      code: "FOOD_NOT_FOUND",
      error: "这张照片里没识别到明确食物，可以换张食物照片，或者补一句文字我来整理。"
    };
  }
  const tags = normalizeArray(normalizeTextArray(parsed.risk_tags || parsed.tags || parsed.riskTags), ["辛辣", "油腻", "生冷", "过甜", "过酸", "奶茶/咖啡", "碳酸", "硬/难消化", "清淡", "暖胃"]);
  const recordText = String(parsed.record_text || parsed.recordText || foodName).slice(0, 120);
  const advice = String(parsed.advice || "我先识别成饮食草稿，你确认后再保存。").slice(0, 180);

  return {
    ok: true,
    route: optionalText ? "photo_text_meal" : "photo_meal",
    stage: "clarify",
    content: `我看起来像是${foodName}。这是今天哪一顿呀？吃完胃还好吗？`,
    questions: ["这是今天哪一顿？", "吃完胃还好吗？"],
    advice: advice ? [advice] : [],
    shouldOfferRecord: false,
    analysis: {
      type: "meal",
      possible_foods: foods,
      risk_tags: tags,
      record_text: recordText,
      advice
    },
    drafts: [],
    confidence: 0.78,
    redFlagDetected: false,
    redFlagMessage: "",
    provider: PROVIDER,
    model,
    createdAt: new Date().toISOString(),
    session: nextSession(session, optionalText ? "photo_text_meal" : "photo_meal", "clarify", { ...collectedInfo, photoFoods: foods, photoTags: tags, photoRecordText: recordText })
  };
}

function normalizeTextArray(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === "string") return value.split(/[、,，\s]+/).map((item) => item.trim()).filter(Boolean);
  return [];
}

function firstFoodFromText(text = "") {
  const source = String(text);
  if (isQuestionMessage(source)) return "";
  const match = source.match(/(?:吃了|吃的|喝了|喝的是)(.*?)(?:，|。|,|；|;|$)/);
  return match?.[1]?.trim() || "";
}

function inferDrafts(parsed, userMessage = "") {
  const drafts = [];
  const source = parsed.record || parsed.data || parsed;
  if (!source || typeof source !== "object") return inferDraftsFromText(userMessage);

  const mealText = firstText(source.foodName, source.food, source.meal, source.foods, source.diet, source.ate);
  if (mealText) {
    drafts.push({
      draftType: "meal",
      foodName: mealText,
      time: firstText(source.time, source.mealTime, source.eatTime) || "未知",
      mealType: inferMealType(`${source.time || ""} ${userMessage}`),
      amount: "正常",
      temperature: inferTemperature(mealText),
      eatingStatus: inferEatingStatus(userMessage),
      tags: inferTags(mealText),
      note: "AI 根据文字整理"
    });
  }

  const symptom = typeof source.symptom === "object" ? source.symptom : source;
  const symptomText = firstText(symptom.type, symptom.name, symptom.symptom, symptom.symptoms, source.symptoms);
  const hasSymptom = symptomText || /胃疼|反酸|胀气|恶心|烧心|没胃口|不舒服|疼/.test(userMessage);
  if (hasSymptom) {
    const reliefText = firstText(symptom.relief, symptom.reliefMethod, source.relief, source.reliefMethod, userMessage);
    drafts.push({
      draftType: "symptom",
      time: firstText(symptom.onset, symptom.time, source.symptomTime, source.time) || "未知",
      painLevel: inferPain(firstText(symptom.severity, symptom.pain, symptom.painLevel, userMessage)),
      symptoms: inferSymptoms(`${symptomText || ""} ${userMessage}`),
      duration: firstText(symptom.duration, source.duration) || "未知",
      reliefMethod: inferRelief(reliefText),
      reliefResult: inferReliefResult(reliefText),
      note: "AI 根据文字整理"
    });
  }

  if (!drafts.length && /今天.*(不错|还好|没怎么疼|舒服)|胃.*(不错|还好|舒服)/.test(userMessage)) {
    drafts.push({
      draftType: "good",
      time: "未知",
      note: "AI 根据文字整理"
    });
  }

  return drafts;
}

function mergeDrafts(primary = [], fallback = []) {
  const merged = [];
  for (const draft of [...primary, ...fallback]) {
    if (!draft?.draftType) continue;
    if (!merged.some((item) => item.draftType === draft.draftType)) merged.push(draft);
  }
  return merged;
}

function filterDraftsByMessage(drafts, message) {
  const hasSymptomWords = /胃疼|反酸|胀气|恶心|烧心|没胃口|不舒服|疼痛|胃痛|痛/.test(message);
  return drafts.filter((draft) => draft.draftType !== "symptom" || hasSymptomWords);
}

function inferDraftsFromText(text = "") {
  const drafts = [];
  if (isQuestionMessage(text)) return drafts;
  if (/吃了|吃的|喝了|喝的|早餐|午餐|晚餐|加餐|夜宵/.test(text)) {
    const foodMatch = text.match(/(?:吃了|吃的|喝了|喝的)(.*?)(?:，|。|,|；|;|下午|晚上|后来|之后|$)/);
    const foodName = foodMatch?.[1]?.trim() || "未知";
    drafts.push({
      draftType: "meal",
      foodName,
      time: "未知",
      mealType: inferMealType(text),
      amount: "正常",
      temperature: inferTemperature(foodName),
      eatingStatus: inferEatingStatus(text),
      tags: inferTags(foodName),
      note: "AI 根据文字整理"
    });
  }
  if (/胃疼|反酸|胀气|恶心|烧心|没胃口|不舒服|疼/.test(text)) {
    drafts.push({
      draftType: "symptom",
      time: "未知",
      painLevel: inferPain(text),
      symptoms: inferSymptoms(text),
      duration: "未知",
      reliefMethod: inferRelief(text),
      reliefResult: inferReliefResult(text),
      note: "AI 根据文字整理"
    });
  }
  if (!drafts.length && /今天.*(不错|还好|没怎么疼|舒服)|胃.*(不错|还好|舒服)/.test(text)) {
    drafts.push({ draftType: "good", time: "未知", note: "AI 根据文字整理" });
  }
  return drafts;
}

function firstText(...values) {
  for (const value of values) {
    if (Array.isArray(value) && value.length) return value.join("、");
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return "";
}

function inferMealType(text) {
  if (/早|早餐/.test(text)) return "早餐";
  if (/中午|午餐/.test(text)) return "午餐";
  if (/晚上|晚餐/.test(text)) return "晚餐";
  if (/夜宵/.test(text)) return "夜宵";
  if (/下午|加餐/.test(text)) return "加餐";
  return "未知";
}

function inferTemperature(text) {
  if (/冰|冰奶茶|冰饮/.test(text)) return "冰";
  if (/冷/.test(text)) return "冷";
  if (/热/.test(text)) return "热";
  if (/温/.test(text)) return "温";
  return "未知";
}

function inferEatingStatus(text) {
  const states = [];
  if (/空腹/.test(text)) states.push("空腹太久");
  if (/太快|吃快/.test(text)) states.push("吃太快");
  if (/太晚|很晚|夜里|夜宵/.test(text)) states.push("吃太晚");
  if (/情绪|生气|焦虑|紧张/.test(text)) states.push("情绪影响");
  return states.length ? states : ["正常"];
}

function inferTags(text) {
  const tags = [];
  if (/辣|麻辣|火锅|麻辣烫/.test(text)) tags.push("辛辣");
  if (/油|炸|烧烤/.test(text)) tags.push("油腻");
  if (/冰|冷|生冷/.test(text)) tags.push("生冷");
  if (/甜|奶茶/.test(text)) tags.push("过甜");
  if (/酸/.test(text)) tags.push("过酸");
  if (/奶茶|咖啡/.test(text)) tags.push("奶茶/咖啡");
  if (/碳酸|可乐|雪碧/.test(text)) tags.push("碳酸");
  if (/硬|难消化/.test(text)) tags.push("硬/难消化");
  if (/清淡|粥|小米粥|面条/.test(text)) tags.push("清淡");
  if (/温水|暖胃/.test(text)) tags.push("暖胃");
  return [...new Set(tags)];
}

function inferPain(text) {
  const match = String(text).match(/(?:疼痛|痛|大概|约)?\s*([0-9]|10)\s*(?:分|\/10)?/);
  return match ? Number(match[1]) : 0;
}

function inferSymptoms(text) {
  const symptoms = [];
  if (/胃疼|疼|痛/.test(text)) symptoms.push("胃疼");
  if (/反酸|酸水/.test(text)) symptoms.push("反酸");
  if (/胀气|胀/.test(text)) symptoms.push("胀气");
  if (/恶心/.test(text)) symptoms.push("恶心");
  if (/烧心/.test(text)) symptoms.push("烧心");
  if (/没胃口|食欲/.test(text)) symptoms.push("没胃口");
  return symptoms.length ? [...new Set(symptoms)] : ["胃疼"];
}

function inferRelief(text) {
  if (/温水|喝水/.test(text)) return "喝温水";
  if (/休息/.test(text)) return "休息";
  if (/热敷/.test(text)) return "热敷";
  if (/药/.test(text)) return "吃药";
  return "未处理";
}

function inferReliefResult(text) {
  if (/明显|缓解很多/.test(text)) return "明显缓解";
  if (/好一点|好转|缓解/.test(text)) return "好一点";
  return "无";
}

function cleanContent(content) {
  const text = String(content || "").trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  return text;
}

function isSchemaLeak(content = "") {
  return /_schema|response_schema|record_draft\.type|draftType|allowed_values/.test(String(content));
}

function isSchemaLeakObject(parsed = {}) {
  return Boolean(parsed?._schema || parsed?.response_schema || parsed?.allowed_values || parsed?.output_schema);
}

function normalizeDraft(draft) {
  if (!draft || !["meal", "symptom", "good", "good_status"].includes(draft.draftType)) return null;
  const note = cleanDraftNote(draft.note);
  if (draft.draftType === "meal") {
    return {
      draftType: "meal",
      foodName: String(draft.foodName || "未知").slice(0, 80),
      time: String(draft.time || "未知").slice(0, 32),
      mealType: normalizeValue(draft.mealType, ["早餐", "午餐", "晚餐", "加餐", "夜宵"], "未知"),
      amount: normalizeValue(draft.amount, ["少量", "正常", "偏多", "吃撑了"], "未知"),
      temperature: normalizeValue(draft.temperature, ["热", "温", "冷", "冰"], "未知"),
      eatingStatus: normalizeArray(draft.eatingStatus, ["空腹太久", "吃太快", "吃太晚", "情绪影响", "正常"]),
      tags: normalizeArray(draft.tags, ["辛辣", "油腻", "生冷", "过甜", "过酸", "奶茶/咖啡", "碳酸", "硬/难消化", "清淡", "暖胃"]),
      note
    };
  }
  if (draft.draftType === "symptom") {
    return {
      draftType: "symptom",
      time: String(draft.time || "未知").slice(0, 32),
      painLevel: Math.min(10, Math.max(0, Number(draft.painLevel || 0))),
      symptoms: normalizeArray(draft.symptoms, ["胃疼", "反酸", "胀气", "恶心", "烧心", "没胃口"]),
      duration: String(draft.duration || "未知").slice(0, 40),
      reliefMethod: normalizeValue(draft.reliefMethod, ["喝温水", "休息", "热敷", "吃药", "未处理"], "未知"),
      reliefResult: normalizeValue(draft.reliefResult, ["无", "好一点", "明显缓解"], "未知"),
      note
    };
  }
  return {
    draftType: "good_status",
    time: String(draft.time || "未知").slice(0, 32),
    note
  };
}

function cleanDraftNote(value) {
  return String(value || "AI 根据文字整理")
    .replace(/^由\s*/, "")
    .replace("，需用户确认", "")
    .replace("，用户确认后保存", "")
    .replace("用户确认后保存", "")
    .trim()
    .slice(0, 180) || "AI 根据文字整理";
}

function normalizeValue(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function normalizeArray(value, allowed) {
  return (Array.isArray(value) ? value : [])
    .filter((item) => allowed.includes(item))
    .slice(0, 8);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json;charset=utf-8",
      "cache-control": "no-store"
    }
  });
}
