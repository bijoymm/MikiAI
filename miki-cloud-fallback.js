/**
 * MIKI AI Assistant — Cloudflare Worker Cloud Backend
 * Required: GEMINI_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY, MIKI_OPERATOR_ID
 * Optional PC registration secret: MIKI_BRIDGE_TOKEN. Never use the PC WebSocket password here.
 * WebSocket /live -> authenticated Gemini Live proxy
 * Optional KV Binding (if you use /register-pc): MIKI_KV
 * Endpoints:
 *   POST /           -> general chat fallback (gemini-3.5-flash-lite / gemini-helium)
 *   POST /script     -> video storyboard / coding (gemini-3.5-flash-lite / gemini-4-hydrogen)
 *   POST /tts        -> Gemini TTS WAV (gemini-3.8-flash-lite-tts)
 *   POST /video     -> Gemini Omni Flash image-to-video and native speech
 *   POST /media      -> Image (gemini-3.1-flash-lite-image)
 *   GET  /pc-urls    -> registered PC bridge URLs
 *   POST /register-pc -> register PC bridge URL
 *   GET  /news       -> live Google News RSS search
 */

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMMA_CHAT_MODEL = "gemma-4-26b-a4b-it";
const ALLOWED_ORIGIN = "*";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const NEWS_PROVIDER = "Google News RSS";
const NEWS_CATEGORIES = new Set(["politics", "economy", "entertainment", "sports", "tech", "cyber"]);
const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

function extractText(interaction) {
  if (typeof interaction?.output_text === "string" && interaction.output_text.trim()) {
    return interaction.output_text;
  }
  const parts = [];
  for (const step of interaction?.steps || []) {
    if (step?.type === "model_output") {
      for (const block of step?.content || []) {
        if (block?.type === "text" && block.text) parts.push(block.text);
      }
    }
  }
  return parts.join("\n").trim();
}

function extractBinaryOutput(interaction, targetType) {
  const conv = targetType === "image" ? interaction?.output_image : interaction?.output_audio;
  if (conv?.data) {
    return {
      data: conv.data,
      mimeType: conv.mime_type || (targetType === "image" ? "image/png" : "audio/wav"),
    };
  }
  for (const step of interaction?.steps || []) {
    if (step?.type === "model_output") {
      for (const block of step?.content || []) {
        if (block?.type === targetType && block.data) {
          return {
            data: block.data,
            mimeType: block.mime_type || (targetType === "image" ? "image/png" : "audio/wav"),
          };
        }
      }
    }
  }
  return null;
}

function currentDateInstruction() {
  return `Current UTC date and time: ${new Date().toISOString()}. Apply the user's timezone when explicitly provided.`;
}

function decodeFeedText(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (entity, value) => {
    if (value[0] !== "#") return XML_ENTITIES[value.toLowerCase()];
    const codePoint = value[1].toLowerCase() === "x" ? parseInt(value.slice(2), 16) : Number(value.slice(1));
    return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : entity;
  });
}

function newsField(item, tag) {
  const value = item.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"))?.[1]?.trim() || "";
  const cdata = value.match(/^<!\[CDATA\[([\s\S]*)\]\]>$/);
  return cdata ? cdata[1] : decodeFeedText(value);
}

async function fetchNews(params) {
  const category = params.get("category") || "all";
  const query = params.get("q")?.trim().slice(0, 500);
  const topic = query || `${NEWS_CATEGORIES.has(category) ? category : "top"} news when:1d`;
  const language = /[\u0980-\u09ff]/.test(topic) ? "bn" : "en";
  const country = language === "bn" ? "BD" : "US";
  const endpoint = new URL("https://news.google.com/rss/search");
  endpoint.search = new URLSearchParams({ q: topic, hl: `${language}-${country}`, gl: country, ceid: `${country}:${language}` });

  try {
    const response = await fetch(endpoint, {
      headers: { Accept: "application/rss+xml, application/xml" },
      redirect: "manual",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok || !response.body) throw new Error("News feed unavailable");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let feed = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 1_000_000) throw new Error("News feed too large");
        feed += decoder.decode(value, { stream: true });
      }
      feed += decoder.decode();
    } finally {
      await reader.cancel().catch(() => {});
    }
    if (!/<rss\b/i.test(feed)) throw new Error("Invalid news feed");

    const items = [];
    const seen = new Set();
    for (const [, item] of feed.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
      const title = newsField(item, "title").slice(0, 500);
      const url = newsField(item, "link");
      if (!title || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      const date = Date.parse(newsField(item, "pubDate"));
      const summary = decodeFeedText(newsField(item, "description").replace(/<[^>]*>/g, " "))
        .replace(/\s+/g, " ").trim().slice(0, 450);
      items.push({
        id: url, url, title, summary, platform: "Google News", edition: country === "BD" ? "BD" : "International",
        category: NEWS_CATEGORIES.has(category) ? category : "all",
        ...(Number.isFinite(date) ? { publishedAt: new Date(date).toISOString() } : {}),
      });
      if (items.length === 10) break;
    }
    return jsonResponse({ ok: true, items, providerUsed: NEWS_PROVIDER });
  } catch {
    return jsonResponse({ ok: false, items: [], providerUsed: NEWS_PROVIDER, error: "Live news feed unavailable." }, 502);
  }
}

async function isOperator(authorization, env) {
  if (!authorization?.startsWith("Bearer ") || !env.MIKI_OPERATOR_ID ||
      !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return false;
  try {
    const endpoint = new URL("/auth/v1/user", env.SUPABASE_URL);
    if (endpoint.protocol !== "https:") return false;
    const res = await fetch(endpoint, {
      headers: { Authorization: authorization, apikey: env.SUPABASE_ANON_KEY },
      // Workers before 2026-12-22 reject redirect: "error" before sending the request.
      // Never forward the bearer token. Only a successful response can authorize the operator.
      redirect: "manual", signal: AbortSignal.timeout(6000),
    });
    return res.ok && (await res.json()).id === env.MIKI_OPERATOR_ID;
  } catch {
    return false;
  }
}

function openLiveSession(url, env) {
  const [client, socket] = Object.values(new WebSocketPair());
  const voiceName = url.searchParams.get("voice") === "Charon" ? "Charon" : "Aoede";
  let upstream;
  let state = "auth";
  const stop = (code, reason) => {
    if (state === "closed") return;
    state = "closed";
    clearTimeout(timeout);
    if (socket.readyState === 1) socket.close(code, reason);
    if (upstream?.readyState === 1) upstream.close(1000, "Session ended");
  };
  const timeout = setTimeout(() => stop(1008, "Setup timed out"), 20000);
  socket.accept();
  socket.addEventListener("close", () => stop(1000, "Closed"));
  socket.addEventListener("error", () => stop(1011, "Connection failed"));
  socket.addEventListener("message", async ({ data }) => {
    try {
      if (typeof data !== "string" || data.length > 256000) return stop(1009, "Invalid frame");
      const message = JSON.parse(data);
      if (state === "ready") {
        if (message.setup || message.token || !(message.clientContent || message.realtimeInput || message.toolResponse)) {
          return stop(1008, "Unexpected frame");
        }
        upstream.send(data);
        return;
      }
      if (state !== "auth" || message.type !== "auth") return stop(1008, "Authentication required");
      state = "connecting";
      if (!await isOperator("Bearer " + message.token, env)) return stop(1008, "Sign in as operator");
      if (state === "closed") return;
      const endpoint = "https://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
      // An AbortSignal remains attached to the upgraded socket in workerd.
      // Limit the handshake only. The existing setup timer covers setupComplete.
      const controller = new AbortController();
      const handshakeTimer = setTimeout(() => controller.abort(), 10000);
      let res;
      try {
        res = await fetch(endpoint, {
          headers: { Upgrade: "websocket", "x-goog-api-key": env.GEMINI_API_KEY },
          redirect: "manual", signal: controller.signal,
        });
      } finally {
        clearTimeout(handshakeTimer);
      }
      if (res.status !== 101) return stop(1011, "Gemini Live unavailable");
      upstream = res.webSocket;
      if (!upstream) return stop(1011, "Gemini Live unavailable");
      upstream.accept();
      if (state === "closed") return upstream.close(1000, "Client left");
      upstream.binaryType = "arraybuffer";
      upstream.addEventListener("message", (event) => {
        try {
          const frame = typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data);
          if (JSON.parse(frame).setupComplete) {
            clearTimeout(timeout);
            state = "ready";
          }
          if (socket.readyState === 1) socket.send(frame);
        } catch { stop(1011, "Invalid upstream frame"); }
      });
      upstream.addEventListener("error", () => stop(1011, "Gemini Live failed"));
      upstream.addEventListener("close", event => {
        // Report the class of failure without forwarding upstream error text or secrets.
        const code = [1000, 1001, 1008, 1009, 1012, 1013].includes(event.code) ? event.code : 1011;
        stop(code, "Gemini Live closed");
      });
      upstream.send(JSON.stringify({ setup: {
        model: "models/" + (env.GEMINI_LIVE_MODEL || "gemini-4-live"),
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } } },
        inputAudioTranscription: {}, outputAudioTranscription: {},
        systemInstruction: { parts: [{ text: currentDateInstruction() + "\nYou are MIKI. Respond in the user's language. Only call tools for explicit user requests. Never report a PC action as completed without a successful tool result. For topic videos use agent app, action create_video, prompt the exact user words including the topic. Send every subsequent answer, correction or cancellation to the same action. Ask the user the returned question exactly. Never invent missing format, length or style. Report started separately from saved." }] },
        tools: [{ functionDeclarations: [{
          name: "run_agent", description: "Request an action from the MIKI dashboard.",
          parameters: { type: "OBJECT", required: ["agent", "action", "prompt"], properties: {
            agent: { type: "STRING", enum: ["coding","research","browser","task","memory","system","app"] },
            action: { type: "STRING", description: "For system use open_app, list_files, list_windows, focus_window, pc_control or telemetry." },
            prompt: { type: "STRING", description: "Action target, e.g. notepad, downloads or volume_up." },
            url: { type: "STRING" },
          } },
        }] }],
      } }));
    } catch { stop(1011, "Live connection failed"); }
  });
  return new Response(null, { status: 101, webSocket: client });
}

async function callGeminiInteraction(apiKey, body) {
  const res = await fetch(GEMINI_BASE, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({ store: false, ...body }),
    signal: AbortSignal.timeout(body.model === "gemini-omni-1.2-flash" ? 420000 : 120000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: data?.error?.message || `Gemini API HTTP ${res.status}`,
    };
  }
  return { ok: true, status: 200, data };
}

function pickAspectRatio(width, height) {
  const w = Number(width) || 1280;
  const h = Number(height) || 720;
  if (h > w * 1.15) return "9:16";
  if (w > h * 1.15) return "16:9";
  return "1:1";
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    // Lightweight health / PC discovery routes
    if (path === "/health") {
      return jsonResponse({
        ok: true,
        service: "miki-cloud-fallback",
        hasApiKey: Boolean(env.GEMINI_API_KEY),
        operatorConfigured: Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.MIKI_OPERATOR_ID),
        liveProtocol: 1,
        videoModel: "gemini-omni-1.2-flash",
      });
    }

    if (path === "/news" && request.method === "GET") {
      return fetchNews(url.searchParams);
    }
    if (path === "/live") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return jsonResponse({ error: "WebSocket required" }, 426);
      if (!env.GEMINI_API_KEY) return jsonResponse({ error: "Live unavailable" }, 503);
      return openLiveSession(url, env);
    }
    if (path === "/register-pc" && request.method === "POST") {
      if (!env.MIKI_BRIDGE_TOKEN || request.headers.get("Authorization") !== "Bearer " + env.MIKI_BRIDGE_TOKEN) {
        return jsonResponse({ ok: false, error: "Registration denied." }, 403);
      }
      if (!env.MIKI_KV) return jsonResponse({ ok: false, error: "Missing MIKI_KV binding." }, 503);
      const body = await request.json().catch(() => null);
      if (!["home", "office"].includes(body?.device) || typeof body.url !== "string" ||
          !/^wss:\/\/[a-z0-9-]+\.trycloudflare\.com\/?$/.test(body.url)) {
        return jsonResponse({ ok: false, error: "Invalid device or tunnel URL." }, 400);
      }
      await env.MIKI_KV.put("pc:" + body.device, body.url, { expirationTtl: 86400 });
      return jsonResponse({ ok: true });
    }
    if (path === "/operator" && request.method === "GET") {
      return await isOperator(request.headers.get("Authorization"), env)
        ? jsonResponse({ id: env.MIKI_OPERATOR_ID })
        : jsonResponse({ error: "Operator sign-in required" }, 401);
    }
    const registry = path === "/pc-urls" && request.method === "GET";
    if (!registry && request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
    if (!registry && !["/", "/script", "/media", "/tts", "/video"].includes(path)) return jsonResponse({ error: "Not found." }, 404);
    if (!await isOperator(request.headers.get("Authorization"), env)) {
      return jsonResponse({ ok: false, error: "Operator login required." }, 401);
    }
    if (registry) {
      if (!env.MIKI_KV) return jsonResponse({ ok: true });
      const [home, office] = await Promise.all(["home", "office"].map(device => env.MIKI_KV.get("pc:" + device)));
      return jsonResponse({ ok: true, home, office });
    }

    const apiKey = env.GEMINI_API_KEY;
    if (!apiKey) {
      return jsonResponse(
        { ok: false, error: "GEMINI_API_KEY secret is not configured in Cloudflare Worker." },
        500
      );
    }

    let payload = {};
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: "Invalid JSON body." }, 400);
    }

    // Only the operator may submit a billable shot. Never upload cloned audio.
    if (path === "/video") {
      const seconds = Number(payload?.seconds);
      const image = payload?.imageBase64;
      const prompt = String(payload?.prompt || "").trim();
      const line = String(payload?.dialogue || "").trim();
      if (payload?.approved !== true || !Number.isInteger(seconds) || seconds < 3 || seconds > 15 ||
          !prompt || prompt.length > 2400 || line.length > 700 ||
          typeof image !== "string" || !image.length || image.length > 10000000 ||
          !["image/jpeg","image/png","image/webp"].includes(payload?.mimeType)) {
        return jsonResponse({error:"Invalid or unapproved clip."}, 400);
      }
      const instruction = [
        "Make one continuous cinematic shot with original fictional adult subjects. No celebrities, copyrighted characters, nudity or graphic content. Preserve identity from the reference. No watermarks, text, score, music or singing.",
        prompt,
        line ? "Frame the adult speaker's face clearly. Keep mouth, jaw, breath, gestures and expression in natural sync with this exact spoken line in " +
          (payload.language === "bn" ? "Bengali" : "English") + ". Dialogue only, no other audio. Say exactly " + JSON.stringify(line)
          : "Silent shot. No speaking or soundtrack. Use lifelike motion, purposeful acting and physically natural camera movement."
      ].join(" ");
      const model = "gemini-omni-1.2-flash";
      try {
        const result = await callGeminiInteraction(apiKey, {
          model, input: [
            {type:"image",mime_type:payload.mimeType,data:image},
            {type:"text",text:instruction}
          ],
          response_format:{type:"video",duration:seconds + "s",resolution:"720p",
            aspect_ratio:payload.portrait === true ? "9:16" : "16:9"},
        });
        if (!result.ok) return jsonResponse({error:result.error},result.status);
        const part = result.data?.steps?.filter(s => s.type === "model_output")
          .flatMap(s => s.content || []).find(p => p.type === "video" && p.data);
        if (!part || (part.mime_type && part.mime_type !== "video/mp4")) {
          return jsonResponse({error:"No playable clip returned. Review the prompt and model access."},422);
        }
        return jsonResponse({ok:true,videoBase64:part.data,engine:model});
      } catch {
        return jsonResponse({error:"Video request failed or timed out. Check generation history before retrying."},504);
      }
    }

    // 1) POST /tts -> Google Cloud Gemini TTS (gemini-3.8-flash-lite-tts)
    if (path === "/tts") {
      const text = String(payload?.text || "").trim();
      if (text.length > 4000) return jsonResponse({error: "Send narration in smaller segments."}, 413);
      if (!text) return jsonResponse({ ok: false, error: "Missing text." }, 400);

      const language = String(payload?.language || "bn").toLowerCase();
      const langCode = language === "bn" ? "bn-BD" : "en-US";
      const model = String(payload?.model || "gemini-3.8-flash-lite-tts");

      const result = await callGeminiInteraction(apiKey, {
        model,
        input: [{ type: "user_input", content: [{
          type: "text", text,
          annotations: [{ type: "speech_metadata", style: "Natural, warm and clear narration in " + langCode }],
        }] }],
        response_format: { type: "audio" },
        generation_config: { speech_config: [{ voice: "Kore" }] },
      });

      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.error }, result.status);
      }
      const audio = extractBinaryOutput(result.data, "audio");
      if (!audio) {
        return jsonResponse({ ok: false, error: "Gemini TTS returned no audio." }, 502);
      }
      return jsonResponse({
        ok: true,
        audioBase64: audio.data,
        mimeType: audio.mimeType,
        engine: model,
      });
    }

    // 2) POST /media -> Image (gemini-3.1-flash-lite-image)
    if (path === "/media") {
      const kind = String(payload?.kind || "image").toLowerCase();
      const prompt = String(payload?.prompt || "").trim().slice(0, 1200);
      if (!prompt) return jsonResponse({ ok: false, error: "Missing prompt." }, 400);

      if (kind !== "image") return jsonResponse({ ok: false, error: "Expected an image request." }, 400);
      const imageModel = String(payload?.model || "gemini-3.1-flash-lite-image");
      const result = await callGeminiInteraction(apiKey, {
        model: imageModel,
        input: prompt,
        response_format: {
          type: "image",
          aspect_ratio: pickAspectRatio(payload?.width, payload?.height),
        },
      });
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.error }, result.status);
      }
      const img = extractBinaryOutput(result.data, "image");
      if (!img) {
        return jsonResponse({ ok: false, error: "Image model returned no image." }, 502);
      }
      return jsonResponse({
        ok: true,
        imageBase64: img.data,
        mimeType: img.mimeType,
        engine: imageModel,
      });
    }

    // 3) POST /script & POST / -> Script, Coding & Chat fallback
    if (payload?.preferredProvider && payload.preferredProvider !== "gemini") {
      return jsonResponse({ ok: false, error: "This Worker serves Google models. Select a proxy for the requested provider." }, 400);
    }
    const prompt = String(payload?.prompt || payload?.message || "").trim();
    const history = payload?.history;
    const allowedSteps = ["user_input", "thought", "model_output", "function_call", "function_result",
      "google_search_call", "google_search_result", "url_context_call", "url_context_result"];
    if (history != null && (path !== "/" || !Array.isArray(history) || !history.length || history.length > 64 ||
        JSON.stringify(history).length > 180000 || history.some(step => !allowedSteps.includes(step?.type)))) {
      return jsonResponse({ ok: false, error: "Invalid tool continuation history." }, 400);
    }
    if ((!prompt && !history) || prompt.length > 180000) {
      return jsonResponse({ ok: false, error: "Missing or oversized prompt." }, 400);
    }
    const functions = payload?.tools;
    if (functions != null && (path !== "/" || !Array.isArray(functions) || functions.length > 24 ||
        JSON.stringify(functions).length > 48000 || functions.some(tool => tool?.type !== "function" ||
          typeof tool.name !== "string" || !/^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/.test(tool.name)))) {
      return jsonResponse({ ok: false, error: "Invalid client tool declarations." }, 400);
    }
    const useSearch = path === "/" && !payload?.json && (payload?.useSearch ?? payload?.grounding) !== false;
    const useUrlContext = path === "/" && !payload?.json && payload?.useUrlContext === true;

    const preferred = typeof payload?.preferredModel === "string" &&
        (/^gemini-[a-z0-9.-]+$/.test(payload.preferredModel) || ["gemma-4-26b", GEMMA_CHAT_MODEL].includes(payload.preferredModel))
      ? payload.preferredModel : null;
    const model = String(
      payload?.model || preferred || (path === "/script" ? "gemini-3.5-flash-lite" : "gemini-helium")
    );
    const body = {
      model: model === "gemma-4-26b" ? GEMMA_CHAT_MODEL : model,
      input: history ? [...history, ...(prompt ? [{ type: "user_input", content: [{ type: "text", text: prompt }] }] : [])] : prompt,
    };
    const tools = [
      ...(useSearch ? [{ type: "google_search" }] : []),
      ...(useUrlContext ? [{ type: "url_context" }] : []),
      ...(functions || []),
    ];
    if (tools.length) body.tools = tools;
    body.system_instruction = [
      currentDateInstruction(),
      useSearch ? "Use Google Search for changing facts and live information. Cite the sources returned by the search." : "",
      useUrlContext ? "Use URL Context to read relevant public pages when URLs are available. Cite the pages used." : "",
      String(payload?.system || "").slice(0, 24000),
    ].filter(Boolean).join("\n");
    if (payload?.json) {
      body.response_format = { type: "text", mime_type: "application/json" };
    }

    let result = await callGeminiInteraction(apiKey, body);
    if (!result.ok && !history && body.model === GEMMA_CHAT_MODEL &&
        ([404, 429].includes(result.status) || result.status >= 500)) {
      body.model = "gemini-3.1-flash-lite";
      result = await callGeminiInteraction(apiKey, body);
    }
    if (!result.ok) {
      return jsonResponse({ ok: false, error: result.error }, result.status);
    }
    const steps = Array.isArray(result.data?.steps) ? result.data.steps : [];
    const usedModel = result.data?.model || body.model;
    const toolCalls = steps.filter(step => step.type === "function_call");
    if (toolCalls.length) {
      return jsonResponse({ ok: true, status: "requires_action", toolCalls, steps, model: usedModel });
    }
    const text = extractText(result.data);
    if (!text) return jsonResponse({ ok: false, error: 'Empty model response.' }, 502);
    return jsonResponse({
      ok: true,
      text,
      reply: text,
      output_text: text,
      providerUsed: usedModel,
      model: usedModel,
      ...(useSearch || useUrlContext || functions || history ? { steps } : {}),
    });
  },
};
