// EcoSort AI Backend Server
// Protects GEMINI_API_KEY on the server side and proxies image analysis to Gemini Vision.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = __dirname;

/**
 * Loads key=value pairs from a local .env file without overwriting existing process.env variables.
 */
function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnvFile();

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const MAX_JSON_BODY_BYTES = 9 * 1024 * 1024; // ~9 MB to accommodate base64 of a 5 MB image
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

// Relative paths that must never be exposed via static file serving
const BLOCKED_STATIC_PATHS = new Set([
  'server.js',
  'package.json',
  'package-lock.json',
  '.env',
  '.env.example',
  '.gitignore'
]);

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

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req, maxBytes) {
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

async function requestGemini(bodyPayload) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'your_google_ai_studio_api_key_here') {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Add your Google AI Studio key to the .env file and restart the server.'
    );
    err.statusCode = 503;
    throw err;
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;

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

  return textOutput;
}

async function callGeminiVision({ imageBase64, mimeType }) {
  const textOutput = await requestGemini({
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
  return normalizeClassification(parsed);
}

async function callGeminiChat({ message, history }) {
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
      parts: [{ text: message }]
    }
  ];

  const textOutput = await requestGemini({
    systemInstruction: {
      parts: [{ text: CHAT_SYSTEM_INSTRUCTION }]
    },
    contents,
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 512
    }
  });

  return textOutput.trim();
}

async function handleAnalyze(req, res) {
  try {
    const body = await readJsonBody(req, MAX_JSON_BODY_BYTES);
    const { imageBase64, mimeType, fileName } = body;

    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return sendJson(res, 400, {
        ok: false,
        error: 'Unsupported image MIME type. Use image/jpeg, image/png, or image/webp.'
      });
    }

    if (typeof imageBase64 !== 'string' || imageBase64.length < 32) {
      return sendJson(res, 400, {
        ok: false,
        error: 'Missing or invalid base64 image payload.'
      });
    }

    const result = await callGeminiVision({ imageBase64, mimeType });

    return sendJson(res, 200, {
      ok: true,
      model: GEMINI_MODEL,
      result: {
        ...result,
        fileName: typeof fileName === 'string' ? fileName : 'uploaded-image',
        analyzedAt: new Date().toISOString()
      }
    });
  } catch (err) {
    const status = err.statusCode || 500;
    return sendJson(res, status, {
      ok: false,
      error: err.message || 'Failed to analyze image.'
    });
  }
}

async function handleChat(req, res) {
  try {
    const body = await readJsonBody(req, 64 * 1024);
    const rawMessage = typeof body?.message === 'string' ? body.message.trim() : '';

    if (!rawMessage) {
      return sendJson(res, 400, {
        ok: false,
        error: 'Please enter a message before sending.'
      });
    }

    if (rawMessage.length > 1500) {
      return sendJson(res, 400, {
        ok: false,
        error: 'Message is too long. Please keep questions under 1500 characters.'
      });
    }

    const reply = await callGeminiChat({
      message: rawMessage,
      history: body?.history
    });

    return sendJson(res, 200, {
      ok: true,
      model: GEMINI_MODEL,
      reply
    });
  } catch (err) {
    const status = err.statusCode || 500;
    return sendJson(res, status, {
      ok: false,
      error: err.message || 'Failed to get a response from EcoSort Assistant.'
    });
  }
}

function serveStaticFile(req, res, pathname) {
  const cleanPath = pathname === '/' ? '/index.html' : pathname;
  const resolvedPath = path.resolve(ROOT_DIR, `.${cleanPath}`);
  const relativePath = path.relative(ROOT_DIR, resolvedPath).replace(/\\/g, '/').toLowerCase();

  if (
    !resolvedPath.startsWith(ROOT_DIR + path.sep) ||
    BLOCKED_STATIC_PATHS.has(relativePath) ||
    relativePath.startsWith('.')
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(resolvedPath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(resolvedPath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'GET' && url.pathname === '/api/health') {
    const key = process.env.GEMINI_API_KEY?.trim();
    const configured = Boolean(key && key !== 'your_google_ai_studio_api_key_here');
    return sendJson(res, 200, {
      ok: true,
      geminiConfigured: configured,
      model: GEMINI_MODEL
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/analyze') {
    return handleAnalyze(req, res);
  }

  if (req.method === 'POST' && url.pathname === '/api/chat') {
    return handleChat(req, res);
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    return serveStaticFile(req, res, decodeURIComponent(url.pathname));
  }

  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Method Not Allowed');
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`EcoSort AI server running at http://localhost:${PORT}`);
  });
}

module.exports = { server, normalizeClassification };
