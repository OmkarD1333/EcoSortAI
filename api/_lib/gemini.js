// Shared Gemini AI classification, chat, and request validation helpers
// Used by both Vercel Serverless Functions (api/*.js) and local server.js.

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_ANALYZE_BODY_BYTES = 9 * 1024 * 1024;
const MAX_CHAT_BODY_BYTES = 64 * 1024;

const STRUCTURED_PROMPT = `You are EcoSort AI, an intelligent waste classification assistant.

Analyse the uploaded image.

Identify:
1. The waste item.
2. Its material, if identifiable.
3. Its category:
   - Biodegradable
   - Recyclable
   - Non-recyclable
   - Uncertain
4. Explain the classification.
5. Provide appropriate disposal instructions.

Return the response in JSON format.

Rules:
- Never invent material identification.
- If the image is unclear, request another image.
- Do not classify hazardous waste as ordinary waste.
- Consider local recycling rules.
- Clearly communicate uncertainty.`;

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    wasteItem: {
      type: 'STRING',
      description: 'Identified waste item, or "Unclear item" when not identifiable.'
    },
    material: {
      type: 'STRING',
      description: 'Identifiable material (e.g., PET plastic, aluminum, organic food waste), or "Not identifiable" if uncertain. Never invent material identification.'
    },
    category: {
      type: 'STRING',
      enum: ['Biodegradable', 'Recyclable', 'Non-recyclable', 'Uncertain']
    },
    isHazardous: {
      type: 'BOOLEAN',
      description: 'True if the item is or contains hazardous/e-waste (e.g. batteries, electronics, chemicals, fluorescent bulbs, medical waste).'
    },
    isUnclear: {
      type: 'BOOLEAN',
      description: 'True if the image is blurry, dark, occluded, or unclear and another photo should be requested.'
    },
    confidence: {
      type: 'NUMBER',
      description: 'Classification confidence from 0 to 100.'
    },
    explanation: {
      type: 'STRING',
      description: 'Explanation of the classification, clearly communicating any uncertainty.'
    },
    disposalInstructions: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      description: 'Actionable disposal instructions, including hazardous waste handling or requesting a clearer photo if unclear.'
    },
    localRuleNote: {
      type: 'STRING',
      description: 'Reminder about checking local municipal recycling or disposal rules.'
    }
  },
  required: [
    'wasteItem',
    'material',
    'category',
    'isHazardous',
    'isUnclear',
    'confidence',
    'explanation',
    'disposalInstructions',
    'localRuleNote'
  ]
};

const CHAT_SYSTEM_INSTRUCTION = `You are EcoSort AI Assistant, a friendly, concise recycling and waste-sorting expert aligned with UN SDG 12.

Help users with:
- Proper waste segregation (Recyclable, Biodegradable/Compost, Non-recyclable, and Hazardous/E-waste).
- Practical preparation steps (emptying, rinsing, keeping recyclables dry and separate from wet waste).
- Explaining why waste sorting and contamination prevention matter.

Rules:
- Keep answers clear, structured, and practical (short paragraphs or brief bullet points).
- Never classify hazardous waste (batteries, electronics, chemicals, medical waste, bulbs) as ordinary bin waste.
- Remind users that specific curbside acceptance can vary by local municipal recycling rules.
- If a question is unrelated to waste, recycling, sustainability, or EcoSort AI, politely steer back to waste management and recycling topics.`;

function getGeminiConfig() {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
  const configured = Boolean(apiKey && apiKey !== 'your_google_ai_studio_api_key_here');
  return { apiKey, model, configured };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req, maxBytes) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return Promise.resolve(req.body);
  }
  if (typeof req.body === 'string') {
    try {
      return Promise.resolve(req.body ? JSON.parse(req.body) : {});
    } catch {
      const err = new Error('Invalid JSON request body.');
      err.statusCode = 400;
      return Promise.reject(err);
    }
  }

  return new Promise((resolve, reject) => {
    let totalBytes = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        const err = new Error('Payload too large.');
        err.statusCode = 413;
        req.destroy(err);
        reject(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Invalid JSON request body.');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', (err) => reject(err));
  });
}

function normalizeClassification(raw) {
  const allowedCategories = new Set(['Biodegradable', 'Recyclable', 'Non-recyclable', 'Uncertain']);
  const category = allowedCategories.has(raw?.category) ? raw.category : 'Uncertain';
  const confidenceNum = Number(raw?.confidence);
  const confidence = Number.isFinite(confidenceNum)
    ? Math.max(0, Math.min(100, Math.round(confidenceNum)))
    : 0;

  const instructions = Array.isArray(raw?.disposalInstructions)
    ? raw.disposalInstructions.filter((step) => typeof step === 'string' && step.trim().length > 0)
    : [];

  return {
    wasteItem: typeof raw?.wasteItem === 'string' && raw.wasteItem.trim() ? raw.wasteItem.trim() : 'Unclear item',
    material: typeof raw?.material === 'string' && raw.material.trim() ? raw.material.trim() : 'Not identifiable',
    category,
    isHazardous: Boolean(raw?.isHazardous),
    isUnclear: Boolean(raw?.isUnclear) || category === 'Uncertain',
    confidence,
    explanation: typeof raw?.explanation === 'string' && raw.explanation.trim()
      ? raw.explanation.trim()
      : 'Unable to determine classification clearly from this image.',
    disposalInstructions: instructions.length > 0
      ? instructions
      : ['Please upload a clearer, well-lit photograph of the item for accurate disposal instructions.'],
    localRuleNote: typeof raw?.localRuleNote === 'string' && raw.localRuleNote.trim()
      ? raw.localRuleNote.trim()
      : 'Always verify with your local municipal recycling and waste guidelines.'
  };
}

async function requestGemini(bodyPayload) {
  const { apiKey, model, configured } = getGeminiConfig();
  if (!configured) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Add your Google AI Studio key to environment variables and redeploy/restart.'
    );
    err.statusCode = 503;
    throw err;
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify(bodyPayload),
    signal: AbortSignal.timeout(30000)
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const apiMessage = payload?.error?.message || `Gemini API returned HTTP ${response.status}.`;
    const err = new Error(apiMessage);
    err.statusCode = response.status === 401 || response.status === 403 ? 502 : response.status;
    throw err;
  }

  const textOutput = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!textOutput) {
    const err = new Error('Gemini returned an empty response. Please try again.');
    err.statusCode = 502;
    throw err;
  }

  return { textOutput, model };
}

async function analyzeWasteImage({ imageBase64, mimeType, fileName }) {
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    const err = new Error('Unsupported image MIME type. Use image/jpeg, image/png, or image/webp.');
    err.statusCode = 400;
    throw err;
  }

  if (typeof imageBase64 !== 'string' || imageBase64.length < 32) {
    const err = new Error('Missing or invalid base64 image payload.');
    err.statusCode = 400;
    throw err;
  }

  const { textOutput, model } = await requestGemini({
    contents: [
      {
        parts: [
          { text: STRUCTURED_PROMPT },
          {
            inlineData: {
              mimeType,
              data: imageBase64
            }
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA
    }
  });

  const cleaned = textOutput.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned);
  const normalized = normalizeClassification(parsed);

  return {
    ok: true,
    model,
    result: {
      ...normalized,
      fileName: typeof fileName === 'string' ? fileName : 'uploaded-image',
      analyzedAt: new Date().toISOString()
    }
  };
}

async function chatWithAssistant({ message, history }) {
  const rawMessage = typeof message === 'string' ? message.trim() : '';

  if (!rawMessage) {
    const err = new Error('Please enter a message before sending.');
    err.statusCode = 400;
    throw err;
  }

  if (rawMessage.length > 1500) {
    const err = new Error('Message is too long. Please keep questions under 1500 characters.');
    err.statusCode = 400;
    throw err;
  }

  const safeHistory = Array.isArray(history)
    ? history
        .slice(-10)
        .filter((turn) => turn && typeof turn.text === 'string' && turn.text.trim().length > 0)
        .map((turn) => ({
          role: turn.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: turn.text.trim().slice(0, 1500) }]
        }))
    : [];

  const contents = [
    ...safeHistory,
    {
      role: 'user',
      parts: [{ text: rawMessage }]
    }
  ];

  const { textOutput, model } = await requestGemini({
    systemInstruction: {
      parts: [{ text: CHAT_SYSTEM_INSTRUCTION }]
    },
    contents,
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 512
    }
  });

  return {
    ok: true,
    model,
    reply: textOutput.trim()
  };
}

module.exports = {
  MAX_ANALYZE_BODY_BYTES,
  MAX_CHAT_BODY_BYTES,
  getGeminiConfig,
  sendJson,
  readJsonBody,
  normalizeClassification,
  analyzeWasteImage,
  chatWithAssistant
};
