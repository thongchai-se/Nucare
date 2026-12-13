import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createKkuGenChatProvider, resolveKkuGenApiKey, resolveKkuGenBaseUrl } from "./kku-gen-provider";
import { ChatProviderUnavailableError } from "./types";

describe("resolveKkuGenApiKey", () => {
  it("reads AI_API_KEY or aiapikey alias", () => {
    assert.equal(resolveKkuGenApiKey({ AI_API_KEY: " key-a " }), "key-a");
    assert.equal(resolveKkuGenApiKey({ aiapikey: "key-b" }), "key-b");
    assert.equal(resolveKkuGenApiKey({}), null);
  });
});

describe("resolveKkuGenBaseUrl", () => {
  it("defaults to KKU Gen endpoint", () => {
    assert.equal(resolveKkuGenBaseUrl({}), "https://gen.ai.kku.ac.th/api/v1");
    assert.equal(
      resolveKkuGenBaseUrl({ KKU_GEN_BASE_URL: "https://gen.ai.kku.ac.th/api/v1/" }),
      "https://gen.ai.kku.ac.th/api/v1"
    );
  });
});

describe("createKkuGenChatProvider", () => {
  it("blocks homework without calling the API", async () => {
    let called = false;
    const provider = createKkuGenChatProvider({
      apiKey: "test-key",
      fetchImpl: (async () => {
        called = true;
        return new Response("{}");
      }) as typeof fetch,
    });

    const reply = await provider.reply({
      personaId: "peer-male",
      content: "ช่วยทำการบ้านวิชาคณิตให้หน่อย",
      history: [],
    });

    assert.equal(reply.blockedReason, "homework");
    assert.equal(called, false);
  });

  it("posts OpenAI-compatible chat completions and returns Thai reply", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const provider = createKkuGenChatProvider({
      apiKey: "test-key",
      model: "gemini-3.8-flash",
      fetchImpl: (async (url, init) => {
        calls.push({ url: String(url), init });
        return new Response(
          JSON.stringify({
            choices: [{ finish_reason: "stop", message: { content: JSON.stringify({
              reply: "เข้าใจเลยว่าหนักนะ เล่าต่อได้",
              wellnessSignals: ["ANXIETY_THEME"],
              professionalSupportSuggested: true,
            }) } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch,
    });

    const reply = await provider.reply({
      personaId: "peer-female",
      content: "วันนี้เครียดมาก",
      intent: "plan",
      history: [
        { role: "user", content: "เมื่อวานกลัวว่าจะทำร้ายตัวเอง" },
        { role: "assistant", content: "ตอนนี้รู้สึกอย่างไรบ้างคะ" },
        { role: "user", content: "วันนี้เครียดมาก" },
      ],
    });

    assert.equal(reply.blockedReason, null);
    assert.match(reply.content, /เข้าใจ/);
    assert.deepEqual(reply.wellnessSignals, ["ANXIETY_THEME"]);
    assert.equal(reply.professionalSupportSuggested, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://gen.ai.kku.ac.th/api/v1/chat/completions");

    const body = JSON.parse(String(calls[0]?.init?.body || "{}")) as {
      model: string;
      max_tokens: number;
      reasoning_effort: string;
      response_format: { type: string };
      messages: Array<{ role: string; content: string }>;
    };
    assert.equal(body.model, "gemini-3.8-flash");
    assert.equal(body.max_tokens, 2048);
    assert.equal(body.reasoning_effort, "low");
    assert.deepEqual(body.response_format, { type: "json_object" });
    assert.equal(body.messages[0]?.role, "system");
    assert.match(body.messages[0]?.content || "", /คุยภาษาไทย/);
    assert.match(body.messages[0]?.content || "", /พี่เมย์[\s\S]*ไม่ใช้ ครับ/);
    assert.match(body.messages[0]?.content || "", /ให้เสนอก้าวเดียว/);
    assert.match(body.messages[0]?.content || "", /ผู้ใช้เคยเลือกให้ช่วยคิด/);
    assert.ok(body.messages.some(({ content }) => content === "ตอนนี้รู้สึกอย่างไรบ้างคะ"));
    assert.ok(!body.messages.some(({ content }) => content.includes("เมื่อวานกลัว")));
    assert.equal(body.messages.filter(({ content }) => content === "วันนี้เครียดมาก").length, 1);
    assert.equal(body.messages.at(-1)?.content, "วันนี้เครียดมาก");

    const headers = calls[0]?.init?.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer test-key");
  });

  it("ใช้คำขอในบทสนทนาได้เองเมื่อเว็บไม่ส่งโหมด และแยกคำแนะนำทั่วไปออกจากกรณีช่วยเหลือเร่งด่วน", async () => {
    const content = "ขอเล่าก่อนนะ พรุ่งนี้มีงานสองชิ้นที่ต้องส่ง";
    const provider = createKkuGenChatProvider({ apiKey: "test-key", fetchImpl: async (_url, init) => {
      const { messages } = JSON.parse(String(init?.body)) as { messages: { role: string; content: string }[] };
      const prompt = messages[0]?.content ?? "";
      assert.match(prompt, /ดูจากข้อความล่าสุดและบริบท/);
      assert.match(prompt, /พี่ต้น[\s\S]*ไม่ใช้ ค่ะ หรือ คะ/);
      assert.match(prompt, /ถ้าขอให้ฟัง ให้รับฟังโดยไม่รีบเสนอทางออก/);
      assert.match(prompt, /โดยไม่ชวนไปพบหมอหรือผู้เชี่ยวชาญเอง/);
      assert.match(prompt, /หากมีอันตรายเร่งด่วน/);
      assert.doesNotMatch(prompt, /ผู้ใช้เคยเลือก/);
      assert.deepEqual(messages.at(-1), { role: "user", content });
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        reply: "สองงานวันเดียวมันแน่นจริง พี่ฟังอยู่ เล่าต่อได้เลย",
        wellnessSignals: [],
        professionalSupportSuggested: false,
      }) } }] });
    } });

    const reply = await provider.reply({ personaId: "peer-male", content, history: [] });
    assert.equal(reply.professionalSupportSuggested, false);
    assert.equal(reply.crisisSuggested, false);
  });

  it("ให้คำตอบช่วยเหลือด่วนจากระบบโดยไม่เรียกโมเดล", async () => {
    let calls = 0;
    const provider = createKkuGenChatProvider({
      apiKey: "test-key",
      fetchImpl: (async () => { calls += 1; return new Response("{}"); }) as typeof fetch,
    });

    const reply = await provider.reply({
      personaId: "peer-male",
      content: "อยากตายจริง ๆ",
      history: [],
    });

    assert.equal(reply.crisisSuggested, true);
    assert.match(reply.content, /ห้องฉุกเฉิน/);
    assert.equal(calls, 0);
  });

  it("แจ้งบริการไม่พร้อมเมื่อขาด key, upstream ปฏิเสธ, ตอบว่าง, คำตอบขาด หรือหมดเวลา", async () => {
    const input = { personaId: "peer-male", content: "กังวลเรื่องการนำเสนองาน", history: [] } as const;
    const missingKey = createKkuGenChatProvider({ apiKey: "" });
    await assert.rejects(missingKey.reply({ ...input, history: [] }), ChatProviderUnavailableError);
    const truncatedReply = Response.json({
      choices: [{ finish_reason: "length", message: { content: "ตอนนั้นคงทำให้รู้สึก" } }],
    });
    for (const fixture of [new Response("error", { status: 503 }), new Response("{}"), truncatedReply]) {
      const provider = createKkuGenChatProvider({ apiKey: "test-key", fetchImpl: async () => fixture });
      await assert.rejects(provider.reply({ ...input, history: [] }), ChatProviderUnavailableError);
    }
    const slow = createKkuGenChatProvider({ apiKey: "test-key", timeoutMs: 1, fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("fixture timeout")), { once: true });
    }) });
    await assert.rejects(slow.reply({ ...input, history: [] }), ChatProviderUnavailableError);
  });

  it("ปฏิเสธรหัสวิกฤตจากโมเดลและข้อมูลนอกชุดที่อนุญาต", async () => {
    for (const wellnessSignals of [["SELF_HARM_CRISIS"], ["ข้อความส่วนตัวที่ไม่ใช่รหัส"]]) {
      const provider = createKkuGenChatProvider({ apiKey: "test-key", fetchImpl: async () => Response.json({
        choices: [{ message: { content: JSON.stringify({
          reply: "เราคุยกันต่อได้ครับ",
          wellnessSignals,
          professionalSupportSuggested: false,
        }) } }],
      }) });
      await assert.rejects(provider.reply({ personaId: "peer-male", content: "อยากคุยด้วย", history: [] }), ChatProviderUnavailableError);
    }
  });
});
