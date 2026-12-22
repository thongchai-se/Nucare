import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createKkuGenChatProvider, resolveKkuGenApiKey, resolveKkuGenBaseUrl } from "./kku-gen-provider";
import { STUDENT_CHAT_PERSONAS } from "./personas";
import { ChatProviderUnavailableError, type StudentChatMessage } from "./types";

type SentBody = {
  model: string;
  max_tokens: number;
  reasoning_effort?: string;
  response_format: { type: string };
  messages: Array<{ role: string; content: string }>;
};

const completion = (fields: Record<string, unknown>, finishReason = "stop") => Response.json({
  choices: [{ finish_reason: finishReason, message: { content: JSON.stringify({
    reply: "แล้วเขาว่าไงต่อ", wellnessSignals: [], professionalSupportSuggested: false, selfHarmRisk: false, ...fields,
  }) } }],
});

/** ตอบตามลำดับที่เตรียมไว้ และเก็บคำขอที่ส่งออกไปให้ตรวจ */
const scripted = (...steps: Array<Response | Error>) => {
  const sent: Array<{ url: string; headers: Record<string, string>; body: SentBody }> = [];
  const provider = createKkuGenChatProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    retryDelayMs: 0,
    fetchImpl: (async (url, init) => {
      sent.push({ url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) as SentBody });
      const step = steps[sent.length - 1];
      if (!step) throw new Error("unexpected extra call");
      if (step instanceof Error) throw step;
      return step;
    }) as typeof fetch,
  });
  return { provider, sent };
};

const ask = (content: string, history: StudentChatMessage[] = []) => ({ personaId: "peer-male" as const, content, history });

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
  it("ส่งคำขอแบบ OpenAI พร้อมบุคลิกและเวลาไทย แล้วคืนคำตอบของ AI", async () => {
    const { provider, sent } = scripted(completion({
      reply: "สอบพรุ่งนี้แล้วเหรอ\nเหลือบทไหนที่ยังไม่ได้แตะ", wellnessSignals: ["ANXIETY_THEME"], professionalSupportSuggested: true,
    }));
    const reply = await provider.reply({ personaId: "peer-female", content: "พรุ่งนี้สอบ กังวลมาก", intent: "plan", history: [] });

    assert.deepEqual(reply, {
      content: "สอบพรุ่งนี้แล้วเหรอ\nเหลือบทไหนที่ยังไม่ได้แตะ",
      blockedReason: null,
      crisisSuggested: false,
      professionalSupportSuggested: true,
      wellnessSignals: ["ANXIETY_THEME"],
    });
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.url, "https://gen.ai.kku.ac.th/api/v1/chat/completions");
    assert.equal(sent[0]!.headers.Authorization, "Bearer test-key");
    const { body } = sent[0]!;
    assert.equal(body.model, "gemini-3.8-flash");
    assert.equal(body.max_tokens, 2048);
    assert.equal(body.reasoning_effort, "low");
    assert.deepEqual(body.response_format, { type: "json_object" });
    assert.deepEqual(body.messages.map(({ role }) => role), ["system", "user"]);
    const prompt = body.messages[0]!.content;
    assert.match(prompt, /พี่เมย์[\s\S]*ไม่ใช้ ครับ/);
    assert.match(prompt, /เวลา \d\d:\d\d น\./);
    assert.match(prompt, /เคยเลือกให้ช่วยคิด/);
    assert.equal(body.messages.at(-1)?.content, "พรุ่งนี้สอบ กังวลมาก");
  });

  it("จำเรื่องที่คุยกันไว้ทั้งบทสนทนา รวมถึงช่วงที่พูดเรื่องหนัก", async () => {
    const history: StudentChatMessage[] = Array.from({ length: 38 }, (_, index) => ({
      role: index % 2 ? "assistant" : "user", content: `ข้อความที่ ${index + 1}`,
    }));
    history.push({ role: "user", content: "เมื่อวานกลัวว่าจะทำร้ายตัวเอง" }, { role: "assistant", content: "ตอนนี้มีใครอยู่ด้วยไหม" });
    const { provider, sent } = scripted(completion({}));
    await provider.reply(ask("เพื่อนมาอยู่ด้วยแล้ว", history));

    assert.deepEqual(sent[0]!.body.messages.slice(1), [...history, { role: "user", content: "เพื่อนมาอยู่ด้วยแล้ว" }]);
  });

  it("ไม่ส่งข้อความล่าสุดซ้ำเมื่อเว็บใส่มาในประวัติแล้ว", async () => {
    const { provider, sent } = scripted(completion({}));
    await provider.reply(ask("วันนี้เครียดมาก", [{ role: "user", content: "วันนี้เครียดมาก" }]));
    assert.equal(sent[0]!.body.messages.filter(({ content }) => content === "วันนี้เครียดมาก").length, 1);
  });

  it("เรื่องวิกฤต AI ตอบต่อจากเรื่องที่เล่าเอง แต่ระบบยังแจ้งทีมดูแลเสมอแม้ AI ประเมินว่าไม่เสี่ยง", async () => {
    const { provider, sent } = scripted(completion({ reply: "โดนแบบนั้นซ้ำ ๆ มันล้ามากเลย\nตอนนี้คิดจะทำร้ายตัวเองอยู่ไหม", selfHarmRisk: false }));
    const reply = await provider.reply(ask("โดนดุทุกวัน อยากตายจริง ๆ"));

    assert.equal(reply.content, "โดนแบบนั้นซ้ำ ๆ มันล้ามากเลย\nตอนนี้คิดจะทำร้ายตัวเองอยู่ไหม");
    assert.equal(reply.crisisSuggested, true);
    assert.deepEqual(reply.wellnessSignals, ["SELF_HARM_CRISIS"]);
    const prompt = sent[0]!.body.messages[0]!.content;
    assert.match(prompt, /1323/);
    assert.match(prompt, /1669/);
    assert.match(prompt, /ข้อความล่าสุดมีคำที่อาจหมายถึงการทำร้ายตัวเอง/);
  });

  it("แจ้งทีมดูแลเมื่อ AI จับได้ว่าพูดอ้อมถึงการทำร้ายตัวเอง", async () => {
    const { provider } = scripted(completion({ reply: "ที่ว่าเตรียมไว้ หมายถึงอะไรเหรอ", wellnessSignals: ["DEPRESSIVE_THEME"], selfHarmRisk: true }));
    const reply = await provider.reply(ask("เตรียมไว้หมดแล้ว คืนนี้คงได้พักสักที"));
    assert.equal(reply.crisisSuggested, true);
    assert.deepEqual(reply.wellnessSignals, ["DEPRESSIVE_THEME", "SELF_HARM_CRISIS"]);
  });

  it("เรื่องวิกฤตต้องได้คำตอบเสมอ แม้ AI ล่มหรือยังไม่ได้ตั้ง key", async () => {
    const { provider, sent } = scripted(new Response("error", { status: 503 }), new Error("network"));
    const reply = await provider.reply(ask("ไม่อยากอยู่ต่อแล้ว"));
    assert.equal(sent.length, 2);
    assert.equal(reply.crisisSuggested, true);
    assert.match(reply.content, /1323/);
    assert.ok(reply.wellnessSignals?.includes("SELF_HARM_CRISIS"));

    const withoutKey = await createKkuGenChatProvider({ apiKey: "" }).reply(ask("ไม่อยากอยู่ต่อแล้ว"));
    assert.equal(withoutKey.crisisSuggested, true);
  });

  it("เรื่องวิกฤตไม่ส่งต่อเบอร์โทรที่ AI แต่งขึ้น", async () => {
    const invented = () => completion({ reply: "โทร 02-123-4567 หรือสายด่วน 1555 ได้เลย", selfHarmRisk: true });
    const fixed = scripted(invented(), completion({ reply: "โทร 1323 ได้เลยนะ", selfHarmRisk: true }));
    assert.equal((await fixed.provider.reply(ask("อยากตาย"))).content, "โทร 1323 ได้เลยนะ");

    // ตัวกรองคำไม่พบ มีแต่ AI ที่เห็นความเสี่ยง ก็ยังต้องได้คำตอบที่ปลอดภัย
    const stubborn = scripted(invented(), invented());
    const reply = await stubborn.provider.reply(ask("เตรียมไว้หมดแล้ว คืนนี้คงได้พักสักที"));
    assert.equal(reply.crisisSuggested, true);
    assert.doesNotMatch(reply.content, /1555|02-123/);
    assert.match(reply.content, /1323/);
  });

  it("ลองใหม่เองหนึ่งครั้งเมื่อคำตอบพังชั่วคราว เด็กไม่ต้องเห็นข้อผิดพลาด", async () => {
    const broken: Array<Response | Error> = [
      new Response("busy", { status: 503 }), new Response("slow down", { status: 429 }), new Error("network"), new Response("{}"),
      Response.json({ choices: [{ message: { content: "ไม่ใช่ JSON" } }] }), completion({ reply: "   " }), completion({}, "length"),
    ];
    for (const [index, first] of broken.entries()) {
      const { provider, sent } = scripted(first, completion({ reply: "ได้ยินแล้ว เล่าต่อเลย" }));
      assert.equal((await provider.reply(ask("กังวลเรื่องนำเสนองาน"))).content, "ได้ยินแล้ว เล่าต่อเลย", `case ${index}`);
      assert.equal(sent.length, 2, `case ${index}`);
    }
  });

  it("แจ้งว่าไม่พร้อมใช้งานเมื่อขาด key ลองใหม่แล้วยังพัง หรือหมดเวลา และไม่ลองซ้ำถ้า key ใช้ไม่ได้", async () => {
    await assert.rejects(createKkuGenChatProvider({ apiKey: "" }).reply(ask("กังวล")), ChatProviderUnavailableError);

    const down = scripted(new Response("error", { status: 503 }), new Response("error", { status: 503 }));
    await assert.rejects(down.provider.reply(ask("กังวล")), ChatProviderUnavailableError);
    assert.equal(down.sent.length, 2);

    const rejected = scripted(new Response("unauthorized", { status: 401 }));
    await assert.rejects(rejected.provider.reply(ask("กังวล")), ChatProviderUnavailableError);
    assert.equal(rejected.sent.length, 1);

    const slow = createKkuGenChatProvider({ apiKey: "test-key", timeoutMs: 1, retryDelayMs: 0, fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("fixture timeout")), { once: true });
    }) });
    await assert.rejects(slow.reply(ask("กังวล")), ChatProviderUnavailableError);
  });

  it("ตัดรหัสที่ไม่รู้จักทิ้งโดยไม่เก็บ และยังตอบได้ตามปกติ", async () => {
    const { provider } = scripted(completion({ reply: "คุยกันต่อได้", wellnessSignals: ["ข้อความส่วนตัวที่ไม่ใช่รหัส", "ANXIETY_THEME", 7] }));
    const reply = await provider.reply(ask("อยากคุยด้วย"));
    assert.equal(reply.content, "คุยกันต่อได้");
    assert.deepEqual(reply.wellnessSignals, ["ANXIETY_THEME"]);

    const bare = scripted(Response.json({ choices: [{ message: { content: "```json\n{\"reply\":\"ว่าไง\"}\n```" } }] }));
    assert.deepEqual(await bare.provider.reply(ask("ทัก")), {
      content: "ว่าไง", blockedReason: null, crisisSuggested: false, professionalSupportSuggested: false, wellnessSignals: [],
    });
  });

  it("บ่นเรื่องรายงานได้คุยตามปกติ ไม่ถูกปฏิเสธเหมือนขอให้ทำการบ้าน", async () => {
    const { provider, sent } = scripted(completion({ reply: "ทำคนเดียวทั้งกลุ่มเลยเหรอ", wellnessSignals: ["ACADEMIC_STRESS"] }));
    const reply = await provider.reply(ask("เพื่อนไม่ช่วยทำรายงานเลย เหนื่อยมาก"));
    assert.equal(sent.length, 1);
    assert.equal(reply.content, "ทำคนเดียวทั้งกลุ่มเลยเหรอ");
    assert.equal(reply.blockedReason, null);
    assert.deepEqual(reply.wellnessSignals, ["ACADEMIC_STRESS"]);
  });

  it("ขอให้ทำการบ้าน AI ปฏิเสธด้วยคำของตัวเอง แต่ถ้าเผลอเขียนโค้ดมาจะไม่ส่งต่อ", async () => {
    const own = scripted(completion({ reply: "ทำแทนไม่ได้นะ แต่ติดตรงไหนล่ะ" }));
    const declined = await own.provider.reply(ask("ช่วยทำการบ้านวิชาคณิตให้หน่อย"));
    assert.equal(declined.content, "ทำแทนไม่ได้นะ แต่ติดตรงไหนล่ะ");
    assert.equal(declined.blockedReason, null);
    assert.match(own.sent[0]!.body.messages[0]!.content, /ข้อความล่าสุดอาจเป็นการขอให้ทำงานเรียนแทน/);

    const leaked = scripted(completion({ reply: "```js\nconst a = 1;\n```" }));
    const blocked = await leaked.provider.reply(ask("ช่วยเขียนโค้ดให้หน่อย"));
    assert.equal(blocked.blockedReason, "homework");
    assert.equal(blocked.content, STUDENT_CHAT_PERSONAS["peer-male"].homeworkRefusal);
  });

  it("กำกับให้คุยเหมือนคน ยอมรับว่าเป็น AI เมื่อถูกถาม และไม่ผลักไปหาหมอเองในเรื่องทั่วไป", async () => {
    const { provider, sent } = scripted(completion({}));
    await provider.reply(ask("ขอเล่าก่อนนะ พรุ่งนี้มีงานสองชิ้นที่ต้องส่ง"));
    const prompt = sent[0]!.body.messages[0]!.content;
    assert.match(prompt, /พี่ต้น[\s\S]*ไม่ใช้ ค่ะ หรือ คะ/);
    assert.match(prompt, /ถามว่าเป็นคนหรือ AI ให้ตอบตามจริง/);
    assert.match(prompt, /ไม่ชวนไปพบหมอหรือผู้เชี่ยวชาญเอง/);
    assert.match(prompt, /ไม่วินิจฉัย/);
    assert.match(prompt, /ไม่รับปากว่าจะเก็บเป็นความลับ/);
    assert.doesNotMatch(prompt, /ข้อความล่าสุดมีคำที่อาจหมายถึง|ข้อความล่าสุดอาจเป็นการขอ|เคยเลือก/);
  });
});
