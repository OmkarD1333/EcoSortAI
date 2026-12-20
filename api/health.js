const { getGeminiConfig, sendJson } = require('./_lib/gemini');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  }

  const { configured, model } = getGeminiConfig();
  return sendJson(res, 200, {
    ok: true,
    geminiConfigured: configured,
    model
  });
};
