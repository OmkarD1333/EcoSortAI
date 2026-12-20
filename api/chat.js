const {
  MAX_CHAT_BODY_BYTES,
  readJsonBody,
  sendJson,
  chatWithAssistant
} = require('./_lib/gemini');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  }

  try {
    const body = await readJsonBody(req, MAX_CHAT_BODY_BYTES);
    const data = await chatWithAssistant(body);
    return sendJson(res, 200, data);
  } catch (err) {
    const status = err.statusCode || 500;
    return sendJson(res, status, {
      ok: false,
      error: err.message || 'Failed to get a response from EcoSort Assistant.'
    });
  }
};
