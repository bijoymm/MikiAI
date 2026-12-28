const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
const DEFAULT_OLLAMA_MODEL = 'qwen2.5:14b';

async function postJson(url, body, headers = {}, timeout = 30000) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
    redirect: 'error',
  });
  if (!response.ok) throw new Error('Model API returned HTTP ' + response.status);
  return response.json();
}

async function gemini(settings, content, options, timeout) {
  const key = settings.geminiApiKey || process.env.GEMINI_API_KEY;
  if (!key) throw new Error('Gemini API key is not configured.');
  const model = settings.geminiModel || DEFAULT_GEMINI_MODEL;
  const data = await postJson(
    'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
    { contents: [{ role: 'user', parts: [{ text: content }] }], ...options },
    { 'x-goog-api-key': key },
    timeout,
  );
  return { candidate: data.candidates?.[0], model };
}

async function groundSearch(settings, query) {
  const { candidate } = await gemini(settings,
    'Find current primary sources for the following search query. Respect any explicit location and date. Query:\n' + query,
    { tools: [{ googleSearch: {} }] }, 12000);
  const grounding = candidate?.groundingMetadata;
  return (grounding?.groundingChunks ?? []).flatMap(({ web }, index) => {
    if (!web?.title || !web.uri || !/^https:\/\//i.test(web.uri)) return [];
    const snippet = (grounding.groundingSupports ?? [])
      .find((support) => support.groundingChunkIndices?.includes(index))?.segment?.text ?? '';
    return [{ title: web.title, url: web.uri, snippet, source: 'Google Search' }];
  });
}

async function generateAgentText(settings, prompt, json = false, preferred = 'gemini') {
  const geminiCall = async () => {
    const result = await gemini(settings, prompt, json ? { generationConfig: { responseMimeType: 'application/json' } } : {});
    const text = (result.candidate?.content?.parts || []).filter((part) => !part.thought).map((part) => part.text || '').join('').trim();
    if (!text) throw new Error('Gemini returned no answer.');
    return { text, model: result.model, provider: 'gemini' };
  };
  const ollamaCall = async () => {
    const model = settings.ollamaModel || DEFAULT_OLLAMA_MODEL;
    const data = await postJson(new URL('/api/chat', settings.ollamaBaseUrl || 'http://127.0.0.1:11434'), {
      model, stream: false, messages: [{ role: 'user', content: prompt }], ...(json ? { format: 'json' } : {}),
    }, {}, 90000);
    const text = data.message?.content?.trim();
    if (!text) throw new Error('Ollama returned no answer.');
    return { text, model, provider: 'ollama' };
  };
  const calls = preferred === 'ollama' ? [ollamaCall, geminiCall] : [geminiCall, ollamaCall];
  const errors = [];
  for (const call of calls) {
    try {
      return await call();
    } catch (error) {
      errors.push(error.message);
    }
  }
  throw new Error(errors.join(' '));
}

module.exports = { DEFAULT_GEMINI_MODEL, DEFAULT_OLLAMA_MODEL, groundSearch, generateAgentText };
