const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_GEMINI_MODEL, DEFAULT_OLLAMA_MODEL } = require('./agentModels.cjs');

const APPROVAL_CATEGORIES = ['read', 'edit', 'commands', 'web', 'mcp'];
const DEFAULTS = {
  enabled: false,
  geminiApiKey: '',
  geminiModel: DEFAULT_GEMINI_MODEL,
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: DEFAULT_OLLAMA_MODEL,
  workspace: '',
  autoApprove: {},
  mcpAutoApprove: undefined,
};

function createAgentSettings(userData, safeStorage) {
  const filename = path.join(userData, 'agent_settings.json');
  let current = DEFAULTS;
  let loadError = '';
  try {
    const { encryptedKey, ...stored } = JSON.parse(fs.readFileSync(filename, 'utf8'));
    current = {
      ...DEFAULTS,
      ...stored,
      geminiApiKey: encryptedKey ? safeStorage.decryptString(Buffer.from(encryptedKey, 'base64')) : '',
    };
  } catch (err) {
    if (err?.code !== 'ENOENT') loadError = 'Saved desktop settings could not be read.';
  }

  function publicSettings() {
    const { geminiApiKey, ...settings } = current;
    return { ...settings, hasGeminiKey: Boolean(geminiApiKey || process.env.GEMINI_API_KEY), loadError };
  }

  function persist(next) {
    const { geminiApiKey, ...stored } = next;
    if (geminiApiKey) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('System secret storage is unavailable.');
      stored.encryptedKey = safeStorage.encryptString(geminiApiKey).toString('base64');
    }
    const temporary = filename + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(stored, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, filename);
    current = next;
    loadError = '';
    return publicSettings();
  }

  function save(input) {
    if (!input || typeof input !== 'object') throw new Error('Invalid desktop settings.');
    const geminiModel = String(input.geminiModel ?? current.geminiModel).trim();
    const ollamaModel = String(input.ollamaModel ?? current.ollamaModel).trim();
    if (!/^[\w.-]{1,100}$/.test(geminiModel) || !ollamaModel || ollamaModel.length > 200) {
      throw new Error('Enter valid Gemini and Ollama model IDs.');
    }
    const url = new URL(input.ollamaBaseUrl ?? current.ollamaBaseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) {
      throw new Error('The Ollama address must be an HTTP(S) origin, such as http://127.0.0.1:11434.');
    }
    const geminiApiKey = input.geminiApiKey === undefined ? current.geminiApiKey : String(input.geminiApiKey).trim();
    if (geminiApiKey.length > 512 || /\s/.test(geminiApiKey)) throw new Error('Invalid Gemini API key.');
    return persist({
      ...current,
      enabled: input.enabled === undefined ? current.enabled : input.enabled === true,
      geminiApiKey,
      geminiModel,
      ollamaBaseUrl: url.origin,
      ollamaModel,
      mcpAutoApprove: input.mcpAutoApprove ? {
        low: input.mcpAutoApprove.low === true,
        medium: input.mcpAutoApprove.medium === true,
      } : current.mcpAutoApprove,
      autoApprove: Object.fromEntries(APPROVAL_CATEGORIES.map((category) => [
        category,
        (input.autoApprove ?? current.autoApprove)[category] === true,
      ])),
    });
  }

  return {
    get: () => current,
    publicSettings,
    save,
    setWorkspace: (workspace) => persist({ ...current, workspace }),
  };
}

module.exports = { createAgentSettings };
