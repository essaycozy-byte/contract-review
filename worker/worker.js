// 계약서 AI 검토 — Claude API 중계 서버 (Cloudflare Worker)
//
// 역할: Anthropic API 키를 서버에만 보관하고, 화면(GitHub Pages)의 요청을 Claude에 전달합니다.
// 보호 장치:
//   1) 접속코드(ACCESS_CODE)가 맞아야만 호출
//   2) 허용된 사이트(ALLOWED_ORIGINS)에서 온 요청만 허용
//   3) 사람(IP)별·전체 하루 호출 횟수 제한 (USAGE KV를 연결한 경우)
//   4) 모델·최대 응답 길이는 서버에서 고정 (화면에서 바꿀 수 없음)
//
// 비밀값(Secret): ANTHROPIC_API_KEY, ACCESS_CODE
// 일반 변수(Vars): ALLOWED_ORIGINS, MODEL, DAILY_LIMIT_PER_IP, DAILY_LIMIT_TOTAL

const API_URL = "https://api.anthropic.com/v1/messages";
const MAX_INPUT_CHARS = 400000; // 문서 약 300쪽 분량
const MAX_TOKENS = { chat: 6000, check: 16000 };

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "")
      .split(",").map((s) => s.trim()).filter(Boolean);
    const originOk = allowed.length === 0 || allowed.includes(origin);
    const cors = {
      "Access-Control-Allow-Origin": originOk && origin ? origin : allowed[0] || "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Access-Code",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    };
    const reply = (status, body) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
      });

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return reply(405, { error: "POST만 허용됩니다." });
    if (!originOk) return reply(403, { error: "허용되지 않은 사이트입니다." });
    if (!env.ANTHROPIC_API_KEY) return reply(500, { error: "서버에 API 키가 설정되지 않았습니다." });

    // 1) 접속코드 확인
    const code = request.headers.get("X-Access-Code") || "";
    if (!env.ACCESS_CODE || !safeEqual(code, env.ACCESS_CODE)) {
      return reply(401, { error: "접속코드가 맞지 않습니다." });
    }

    // 2) 요청 형식 확인
    let body;
    try { body = await request.json(); } catch { return reply(400, { error: "요청 형식 오류" }); }
    const task = body.task === "check" ? "check" : "chat";
    const messages = Array.isArray(body.messages) ? body.messages : null;
    if (!messages || !messages.length || messages.length > 40) return reply(400, { error: "messages 오류" });
    let chars = 0;
    for (const m of messages) {
      if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") {
        return reply(400, { error: "messages 형식 오류" });
      }
      chars += m.content.length;
    }
    if (messages[messages.length - 1].role !== "user") return reply(400, { error: "마지막 메시지는 질문이어야 합니다." });
    if (chars > MAX_INPUT_CHARS) return reply(413, { error: "문서가 너무 깁니다." });

    // 3) 하루 사용량 제한 (KV 연결 시)
    if (env.USAGE) {
      const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const perIp = Number(env.DAILY_LIMIT_PER_IP || 60);
      const total = Number(env.DAILY_LIMIT_TOTAL || 1000);
      const kIp = `${day}:ip:${ip}`, kAll = `${day}:all`;
      const [nIp, nAll] = await Promise.all([env.USAGE.get(kIp), env.USAGE.get(kAll)]);
      if (Number(nIp || 0) >= perIp) return reply(429, { error: `오늘 사용 한도(${perIp}회)를 넘었습니다. 내일 다시 이용해 주세요.` });
      if (Number(nAll || 0) >= total) return reply(429, { error: "오늘 전체 사용 한도를 넘었습니다. 법무팀에 문의해 주세요." });
      const ttl = { expirationTtl: 60 * 60 * 48 };
      await Promise.all([
        env.USAGE.put(kIp, String(Number(nIp || 0) + 1), ttl),
        env.USAGE.put(kAll, String(Number(nAll || 0) + 1), ttl),
      ]);
    }

    // 4) Claude 호출 (모델·길이는 서버 고정)
    let api;
    try {
      api = await fetch(env.API_URL || API_URL, {
        method: "POST",
        headers: {
          "x-api-key": env.ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: env.MODEL || "claude-sonnet-5-5",
          max_tokens: MAX_TOKENS[task],
          system: "당신은 한국 건설회사 법무팀의 계약서 검토 보조자입니다. 사용자가 제공한 계약서 원문에만 근거해 요청된 JSON 형식으로만 답합니다.",
          messages,
        }),
      });
    } catch {
      return reply(502, { error: "Claude API에 연결하지 못했습니다." });
    }
    const data = await api.json().catch(() => ({}));
    if (!api.ok) {
      const status = api.status === 429 || api.status === 529 ? 429 : 502;
      return reply(status, { error: status === 429 ? "AI 서버가 혼잡합니다. 잠시 후 다시 시도해 주세요." : (data.error && data.error.message) || "Claude API 오류" });
    }
    const text = (data.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    return reply(200, { text, truncated: data.stop_reason === "max_tokens" });
  },
};

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
