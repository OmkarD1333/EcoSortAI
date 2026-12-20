// AI waste classification client, LocalStorage persistence, and results renderer
// Note: No API keys are stored here; requests are routed securely to the backend (/api/analyze).

(function (global) {
  const LAST_SCAN_KEY = 'ecosort_last_scan';
  const HISTORY_KEY = 'ecosort_scan_history';
  const MAX_HISTORY_ITEMS = 30;

  const CATEGORY_META = {
    Biodegradable: {
      badgeText: 'Biodegradable · Green Bin',
      badgeClass: 'category-biodegradable',
      summaryLabel: 'Organic / Compostable Stream',
      recyclingTips: [
        'Keep biodegradable waste free of plastic bags, foil, and synthetic stickers so compost stays clean.',
        'Balance wet food scraps with dry yard waste or shredded unbleached paper if home composting.',
        'Drain excess liquids before placing food waste into a green compost bin to reduce odors.'
      ]
    },
    Recyclable: {
      badgeText: 'Recyclable · Blue Bin',
      badgeClass: 'category-recyclable',
      summaryLabel: 'Recovery & Recycling Stream',
      recyclingTips: [
        'Empty and lightly rinse containers—food or liquid residue can contaminate an entire recycling batch.',
        'Keep recyclables dry and loose; never bag recyclables inside plastic trash bags unless local rules require it.',
        'Flatten cardboard boxes to save bin space and keep caps attached to clean plastic bottles if accepted locally.'
      ]
    },
    'Non-recyclable': {
      badgeText: 'Non-recyclable · General Bin',
      badgeClass: 'category-non-recyclable',
      summaryLabel: 'General Disposal Stream',
      recyclingTips: [
        'Do not "wish-cycle" mixed-material wrappers or soiled items into the recycling bin—it lowers recovery quality.',
        'Consider reusable alternatives (steel bottles, cloth bags, washable containers) to reduce single-use waste.',
        'Check whether specialty drop-off programs exist nearby for tricky items like multi-layer packaging or foam.'
      ]
    },
    Uncertain: {
      badgeText: 'Uncertain · Verification Needed',
      badgeClass: 'category-uncertain',
      summaryLabel: 'Unclear Classification',
      recyclingTips: [
        'Retake the photo in bright, even lighting against a plain background with any material label visible.',
        'Look for resin codes (#1–#7), recycling symbols, or manufacturer disposal marks on the packaging.',
        'When still unsure after checking local rules, keep the item out of the recycling bin to prevent contamination.'
      ]
    }
  };

  const HAZARDOUS_TIPS = [
    'Never crush, puncture, or place batteries, electronics, bulbs, or chemicals in curbside bins.',
    'Store damaged lithium batteries in a cool, dry container away from flammable materials until drop-off.',
    'Use an authorized municipal household hazardous waste (HHW) or e-waste collection center.'
  ];

  const EXAMPLE_RESULT = {
    id: 'illustrative-example',
    isExample: true,
    wasteItem: 'Aluminium beverage can',
    material: 'Aluminium metal',
    category: 'Recyclable',
    isHazardous: false,
    isUnclear: false,
    confidence: 97,
    explanation: 'Clean aluminium beverage cans are high-value recyclables that can be melted down and remanufactured repeatedly with minimal quality loss.',
    disposalInstructions: [
      'Empty the container.',
      'Rinse if necessary.',
      'Keep it separate from wet waste.',
      'Send it to an appropriate recycling collection point.'
    ],
    localRuleNote: 'Illustrative result. Check whether your local program accepts crushed or uncrushed cans.',
    fileName: 'example-aluminium-can.jpg',
    model: 'Illustrative Example',
    analyzedAt: null
  };

  function createScanId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  /**
   * Produces a resized JPEG thumbnail data URL so LocalStorage stays lightweight.
   */
  function createThumbnailDataUrl(imageEl, maxDimension = 560) {
    try {
      const width = imageEl.naturalWidth || imageEl.width || 400;
      const height = imageEl.naturalHeight || imageEl.height || 300;
      const scale = Math.min(1, maxDimension / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return imageEl.src;

      ctx.drawImage(imageEl, 0, 0, targetW, targetH);
      return canvas.toDataURL('image/jpeg', 0.78);
    } catch {
      return '';
    }
  }

  function extractImagePayload(imageEl, mimeType) {
    const MAX_BASE64_CHARS = 2800000; // ~2.1 MB binary, stays well within Vercel's 4.5 MB limit
    const src = imageEl.src || '';
    const match = src.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match && match[2].length <= MAX_BASE64_CHARS) {
      return {
        mimeType: mimeType || match[1],
        imageBase64: match[2]
      };
    }

    const width = imageEl.naturalWidth || imageEl.width || 800;
    const height = imageEl.naturalHeight || imageEl.height || 600;
    const maxDimension = 1600;
    const scale = Math.min(1, maxDimension / Math.max(width, height));

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(imageEl, 0, 0, canvas.width, canvas.height);

    const compressedUrl = canvas.toDataURL('image/jpeg', 0.85);
    return {
      mimeType: 'image/jpeg',
      imageBase64: compressedUrl.split(',')[1]
    };
  }

  function getHistory() {
    try {
      const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function setHistory(list) {
    const trimmed = list.slice(0, MAX_HISTORY_ITEMS);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
      return true;
    } catch {
      // Strip image previews from older entries first if storage quota is tight
      const compacted = trimmed.map((entry, idx) =>
        idx === 0 ? entry : { ...entry, imagePreview: '' }
      );
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(compacted));
        return true;
      } catch {
        const metadataOnly = trimmed.map((entry) => ({ ...entry, imagePreview: '' }));
        try {
          localStorage.setItem(HISTORY_KEY, JSON.stringify(metadataOnly));
          return true;
        } catch {
          return false;
        }
      }
    }
  }

  function saveScanRecord(record) {
    try {
      sessionStorage.setItem(LAST_SCAN_KEY, JSON.stringify(record));
    } catch {
      try {
        sessionStorage.setItem(LAST_SCAN_KEY, JSON.stringify({ ...record, imagePreview: '' }));
      } catch {
        // Ignore storage unavailability
      }
    }

    const existing = getHistory().filter((item) => item?.id !== record.id);
    setHistory([record, ...existing]);
  }

  function getScanById(id) {
    if (!id) return null;
    return getHistory().find((item) => item?.id === id) || null;
  }

  function getLastScan() {
    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get('id');
    if (requestedId) {
      const found = getScanById(requestedId);
      if (found) return found;
    }

    try {
      const raw = sessionStorage.getItem(LAST_SCAN_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // Fall through to localStorage
    }

    const history = getHistory();
    return history.length > 0 ? history[0] : null;
  }

  async function analyzeImage(imageEl, fileMeta, onStage) {
    if (window.location.protocol === 'file:') {
      throw new Error(
        'Please run the EcoSort AI backend server (`npm start`) and open http://localhost:3000/scanner.html instead of opening the HTML file directly.'
      );
    }

    if (onStage) onStage(0);
    const { mimeType, imageBase64 } = extractImagePayload(imageEl, fileMeta?.type);

    const stageTimer1 = setTimeout(() => onStage && onStage(1), 700);
    const stageTimer2 = setTimeout(() => onStage && onStage(2), 1600);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          imageBase64,
          mimeType,
          fileName: fileMeta?.name || 'uploaded-image'
        })
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.ok) {
        if (response.status === 404 && !payload?.error) {
          throw new Error(
            'API endpoint /api/analyze not found (HTTP 404). Locally, run `npm start` and open http://localhost:3000/scanner.html (not Live Server). On Vercel, set Framework Preset to "Other" in Project Settings and redeploy.'
          );
        }
        throw new Error(payload?.error || `Analysis failed (HTTP ${response.status}).`);
      }

      const record = {
        id: createScanId(),
        ...payload.result,
        model: payload.model || 'gemini-2.5-flash',
        imagePreview: createThumbnailDataUrl(imageEl)
      };

      saveScanRecord(record);
      return record;
    } catch (err) {
      if (err instanceof TypeError) {
        throw new Error(
          'Unable to reach the EcoSort AI backend. Make sure `node server.js` is running on http://localhost:3000.'
        );
      }
      throw err;
    } finally {
      clearTimeout(stageTimer1);
      clearTimeout(stageTimer2);
    }
  }

  function renderRecordOnResultsPage(record) {
    const emptyState = document.getElementById('results-empty');
    const contentState = document.getElementById('results-content');
    if (!emptyState || !contentState) return;

    if (!record) {
      emptyState.hidden = false;
      contentState.hidden = true;
      return;
    }

    emptyState.hidden = true;
    contentState.hidden = false;

    const meta = CATEGORY_META[record.category] || CATEGORY_META.Uncertain;

    const resultImage = document.getElementById('result-image');
    const resultImagePlaceholder = document.getElementById('result-image-placeholder');
    if (record.imagePreview) {
      resultImage.src = record.imagePreview;
      resultImage.alt = `Scanned waste item: ${record.wasteItem}`;
      resultImage.hidden = false;
      if (resultImagePlaceholder) resultImagePlaceholder.hidden = true;
    } else {
      resultImage.hidden = true;
      if (resultImagePlaceholder) resultImagePlaceholder.hidden = false;
    }

    const fileNameEl = document.getElementById('result-file-name');
    const timestampEl = document.getElementById('result-timestamp');
    const modelEl = document.getElementById('result-model');
    if (fileNameEl) fileNameEl.textContent = record.fileName || 'Uploaded image';
    if (timestampEl) {
      if (record.isExample) {
        timestampEl.textContent = 'Illustrative classification example';
      } else {
        const dt = record.analyzedAt ? new Date(record.analyzedAt) : new Date();
        timestampEl.textContent = Number.isNaN(dt.getTime()) ? '' : dt.toLocaleString();
      }
    }
    if (modelEl) modelEl.textContent = record.model || 'gemini-2.5-flash';

    const exampleBanner = document.getElementById('example-banner');
    if (exampleBanner) {
      exampleBanner.hidden = !record.isExample;
    }

    const badgeEl = document.getElementById('result-category-badge');
    if (badgeEl) {
      badgeEl.textContent = meta.badgeText;
      badgeEl.className = `result-category-badge ${meta.badgeClass}`;
    }

    const confidenceEl = document.getElementById('result-confidence-badge');
    if (confidenceEl) {
      confidenceEl.textContent = record.isExample
        ? 'Illustrative Example'
        : `${record.confidence ?? 0}% Confidence`;
    }

    const itemEl = document.getElementById('result-waste-item');
    const materialEl = document.getElementById('result-material');
    const categoryTextEl = document.getElementById('result-category-text');
    const explanationEl = document.getElementById('result-explanation');
    const localRuleEl = document.getElementById('result-local-rule');

    if (itemEl) itemEl.textContent = record.wasteItem || 'Unclear item';
    if (materialEl) materialEl.textContent = record.material || 'Not identifiable';
    if (categoryTextEl) categoryTextEl.textContent = `${record.category} (${meta.summaryLabel})`;
    if (explanationEl) explanationEl.textContent = record.explanation || '';
    if (localRuleEl) localRuleEl.textContent = record.localRuleNote || '';

    const hazardBanner = document.getElementById('hazard-warning');
    if (hazardBanner) {
      hazardBanner.hidden = !record.isHazardous;
    }

    const unclearBanner = document.getElementById('unclear-warning');
    if (unclearBanner) {
      unclearBanner.hidden = !(record.isUnclear || record.category === 'Uncertain');
    }

    const instructionsList = document.getElementById('result-instructions-list');
    if (instructionsList) {
      instructionsList.innerHTML = '';
      const steps = Array.isArray(record.disposalInstructions)
        ? record.disposalInstructions
        : [];
      steps.forEach((step) => {
        const li = document.createElement('li');
        li.textContent = step;
        instructionsList.appendChild(li);
      });
    }

    const tipsList = document.getElementById('result-recycling-tips');
    if (tipsList) {
      tipsList.innerHTML = '';
      const tips = record.isHazardous ? HAZARDOUS_TIPS : meta.recyclingTips;
      tips.forEach((tip) => {
        const li = document.createElement('li');
        li.textContent = tip;
        tipsList.appendChild(li);
      });
    }
  }

  function initResultsPage() {
    const emptyState = document.getElementById('results-empty');
    const contentState = document.getElementById('results-content');
    if (!emptyState || !contentState) return;

    const previewExampleBtn = document.getElementById('preview-example-btn');
    if (previewExampleBtn) {
      previewExampleBtn.addEventListener('click', () => {
        renderRecordOnResultsPage(EXAMPLE_RESULT);
      });
    }

    renderRecordOnResultsPage(getLastScan());
  }

  document.addEventListener('DOMContentLoaded', () => {
    initResultsPage();
  });

  global.EcoSortAI = {
    HISTORY_KEY,
    LAST_SCAN_KEY,
    CATEGORY_META,
    EXAMPLE_RESULT,
    analyzeImage,
    getHistory,
    setHistory,
    getLastScan,
    getScanById,
    renderResultsPage: initResultsPage
  };
})(window);
