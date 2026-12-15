import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { summarizeTextServerSide } from "../liveIntel.ts";

const ORIGINAL_FETCH = globalThis.fetch;
const ORIGINAL_DATE_NOW = Date.now;
const ORIGINAL_ENV = {
  ENABLE_LOCAL_OLLAMA: process.env.ENABLE_LOCAL_OLLAMA,
  OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
  OLLAMA_MODEL: process.env.OLLAMA_MODEL,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
};

let fakeNow = 1_700_000_000_000;

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

function makeTranslateResponse(text) {
  return new Response(JSON.stringify([[[text, "en", null, null]]]), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function makeOllamaResponse(titleKo, summaryKo) {
  return new Response(
    JSON.stringify({
      response: JSON.stringify({ titleKo, summaryKo }),
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
}

describe("summarizeTextServerSide Ollama opt-in and cooldown", () => {
  beforeEach(() => {
    delete process.env.ENABLE_LOCAL_OLLAMA;
    delete process.env.OLLAMA_BASE_URL;
    delete process.env.OLLAMA_MODEL;
    delete process.env.GEMINI_API_KEY;
    // Advance past any prior test's 60s cooldown window so tests are isolated.
    fakeNow += 120_000;
    Date.now = () => fakeNow;
  });

  afterEach(() => {
    globalThis.fetch = ORIGINAL_FETCH;
    Date.now = ORIGINAL_DATE_NOW;
    restoreEnv();
  });

  it("skips Ollama completely by default when opt-in env vars are unset", async () => {
    const calledUrls = [];

    globalThis.fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      calledUrls.push(url);
      if (url.includes("translate.googleapis.com")) {
        return makeTranslateResponse("번역된 한국어 텍스트");
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const result = await summarizeTextServerSide(
      "New AI Reasoning Benchmark Released",
      "Researchers released a new benchmark evaluating multi-step reasoning capabilities across frontier models."
    );

    assert.equal(
      calledUrls.some((url) => url.includes("127.0.0.1:11434")),
      false,
      "Expected zero requests to 127.0.0.1:11434 when opt-in is unset"
    );
    assert.equal(result.engine, "자동 요약 파이프라인");
    assert.equal(result.titleKo, "번역된 한국어 텍스트");
    assert.equal(result.summaryKo, "번역된 한국어 텍스트");
  });

  it("proceeds directly to Gemini API when Ollama is opted out and GEMINI_API_KEY is set", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    const calledUrls = [];

    globalThis.fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      calledUrls.push(url);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        titleKo: "제미나이 한국어 제목",
                        summaryKo: "제미나이 2문장 요약입니다.",
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const result = await summarizeTextServerSide(
      "Gemini Fallback Check",
      "Testing that Gemini API is called directly when Ollama opt-in is unset."
    );

    assert.equal(calledUrls.length, 1);
    assert.equal(calledUrls[0].includes("generativelanguage.googleapis.com"), true);
    assert.deepEqual(result, {
      titleKo: "제미나이 한국어 제목",
      summaryKo: "제미나이 2문장 요약입니다.",
      engine: "Gemini API",
    });
  });

  it("uses default localhost endpoint and default model when ENABLE_LOCAL_OLLAMA=1", async () => {
    process.env.ENABLE_LOCAL_OLLAMA = "1";

    let capturedUrl = "";
    let capturedBody = null;

    globalThis.fetch = async (input, init) => {
      capturedUrl = typeof input === "string" ? input : input.toString();
      capturedBody = init?.body ? JSON.parse(String(init.body)) : null;
      return makeOllamaResponse("로컬 올라마 제목", "로컬 올라마 2문장 요약입니다.");
    };

    const result = await summarizeTextServerSide(
      "Frontier Model Release",
      "A new frontier model improved reasoning accuracy while reducing inference latency."
    );

    assert.equal(capturedUrl, "http://127.0.0.1:11434/api/generate");
    assert.equal(capturedBody?.model, "qwen2.5:1.5b");
    assert.equal(capturedBody?.stream, false);
    assert.deepEqual(result, {
      titleKo: "로컬 올라마 제목",
      summaryKo: "로컬 올라마 2문장 요약입니다.",
      engine: "Local Ollama",
    });
  });

  it("resolves custom OLLAMA_BASE_URL (stripping trailing slash) and OLLAMA_MODEL", async () => {
    process.env.OLLAMA_BASE_URL = "http://10.0.0.5:11434///";
    process.env.OLLAMA_MODEL = "llama3.2:3b";

    let capturedUrl = "";
    let capturedModel = "";

    globalThis.fetch = async (input, init) => {
      capturedUrl = typeof input === "string" ? input : input.toString();
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      capturedModel = body.model ?? "";
      return makeOllamaResponse("커스텀 호스트 제목", "커스텀 호스트 요약입니다.");
    };

    const result = await summarizeTextServerSide(
      "Custom Ollama Host Test",
      "Testing custom OLLAMA_BASE_URL resolution without ENABLE_LOCAL_OLLAMA."
    );

    assert.equal(capturedUrl, "http://10.0.0.5:11434/api/generate");
    assert.equal(capturedModel, "llama3.2:3b");
    assert.equal(result.engine, "Local Ollama");
  });

  it("activates 60,000ms cooldown on failure and recovers after cooldown expiry", async () => {
    process.env.ENABLE_LOCAL_OLLAMA = "1";

    let ollamaAttempts = 0;
    let ollamaShouldSucceed = false;

    globalThis.fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("127.0.0.1:11434/api/generate")) {
        ollamaAttempts += 1;
        if (!ollamaShouldSucceed) {
          throw new TypeError("fetch failed (ECONNREFUSED)");
        }
        return makeOllamaResponse("복구된 제목", "쿨다운 만료 후 복구된 요약입니다.");
      }
      if (url.includes("translate.googleapis.com")) {
        return makeTranslateResponse("폴백 번역");
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    // First call fails and trips the 60,000ms cooldown.
    const first = await summarizeTextServerSide(
      "Cold Start Failure",
      "Ollama daemon is stopped so the first probe fails and activates cooldown."
    );
    assert.equal(ollamaAttempts, 1);
    assert.equal(first.engine, "자동 요약 파이프라인");

    // Subsequent call within 60,000ms skips Ollama immediately.
    fakeNow += 30_000;
    const duringCooldown = await summarizeTextServerSide(
      "During Cooldown",
      "This request should skip Ollama immediately without probing."
    );
    assert.equal(ollamaAttempts, 1);
    assert.equal(duringCooldown.engine, "자동 요약 파이프라인");

    // Advance past the 60,000ms cooldown and bring Ollama back up.
    fakeNow += 30_000;
    ollamaShouldSucceed = true;
    const recovered = await summarizeTextServerSide(
      "After Cooldown Recovery",
      "Ollama daemon is healthy again after the cooldown window expires."
    );
    assert.equal(ollamaAttempts, 2);
    assert.deepEqual(recovered, {
      titleKo: "복구된 제목",
      summaryKo: "쿨다운 만료 후 복구된 요약입니다.",
      engine: "Local Ollama",
    });
  });

  it("activates cooldown on non-OK HTTP status from Ollama", async () => {
    process.env.ENABLE_LOCAL_OLLAMA = "1";

    let ollamaAttempts = 0;

    globalThis.fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("127.0.0.1:11434/api/generate")) {
        ollamaAttempts += 1;
        return new Response("Internal Server Error", { status: 500 });
      }
      if (url.includes("translate.googleapis.com")) {
        return makeTranslateResponse("HTTP 오류 폴백");
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const first = await summarizeTextServerSide("Non-OK First", "Ollama returns HTTP 500 error.");
    const second = await summarizeTextServerSide("Non-OK Second", "Second call during cooldown.");

    assert.equal(ollamaAttempts, 1);
    assert.equal(first.engine, "자동 요약 파이프라인");
    assert.equal(second.engine, "자동 요약 파이프라인");
  });

  it("guards concurrent cold bursts so 24 parallel calls only send one failing Ollama probe", async () => {
    process.env.ENABLE_LOCAL_OLLAMA = "1";

    let ollamaAttempts = 0;

    globalThis.fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("127.0.0.1:11434/api/generate")) {
        ollamaAttempts += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        throw new Error("The operation was aborted due to timeout");
      }
      if (url.includes("translate.googleapis.com")) {
        return makeTranslateResponse("병렬 폴백 번역");
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const results = await Promise.all(
      Array.from({ length: 24 }, (_, idx) =>
        summarizeTextServerSide(
          `Concurrent Item ${idx + 1}`,
          `Parallel cold burst item ${idx + 1} waiting on Ollama health probe.`
        )
      )
    );

    assert.equal(ollamaAttempts, 1, "Expected only a single in-flight Ollama probe across 24 parallel items");
    assert.equal(results.length, 24);
    for (const res of results) {
      assert.equal(res.engine, "자동 요약 파이프라인");
    }
  });
});
