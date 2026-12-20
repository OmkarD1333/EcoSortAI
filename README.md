# EcoSortAI

**EcoSort AI** is a responsive, AI-powered waste classification and recycling assistant built with HTML, CSS, Vanilla JavaScript, and a zero-dependency Node.js backend powered by **Google Gemini (`gemini-2.5-flash`)**. It helps users identify everyday waste items from photographs, sort them accurately, follow practical disposal instructions, track scan history, and ask recycling questions in real time—supporting **UN Sustainable Development Goal 12 (Responsible Consumption and Production)**.

---

## Key Features

### 1. Responsive Homepage (`index.html`)
- Sticky navigation bar with custom **EcoSort AI** SVG branding, mobile drawer menu, and persistent **Light / Dark theme** toggle (`localStorage` key `ecosort_theme`).
- Hero overview with direct **Scan Waste** call-to-action and sample scan preview card.
- Visual breakdown of core waste categories (**Recyclable**, **Compost**, **Landfill**) plus hazardous/e-waste guidance.
- Project explanation (*Why EcoSort AI Exists*) and a dedicated **UN SDG 12** section highlighting Targets **12.5**, **12.3**, and **12.8**.

### 2. Multi-Mode Waste Scanner (`scanner.html`)
- **Drag-and-Drop & File Upload**: Upload `JPG`, `PNG`, or `WebP` photographs up to `5 MB` with client-side MIME, file size, and image-decode validation.
- **Desktop & Mobile Camera Capture**:
  - **Live Camera Viewfinder** (`getUserMedia`): Defaults to the rear camera (`facingMode: 'environment'`), supports front/rear camera switching (**Flip Camera**), and captures frames directly to JPEG.
  - **Native Mobile Camera App** (`capture="environment"`): One-tap fallback that opens the phone's native camera app directly and automatically scales oversized high-megapixel photos for smooth scanning.
- **Image Preview & Scan Animation**: Shows filename, file size, and pixel dimensions alongside an animated scan beam and staged progress indicators during AI analysis.

### 3. Gemini AI Vision Classification & Results (`results.html`)
- Sends uploaded/captured images securely through `POST /api/analyze` using a structured Gemini prompt and JSON schema.
- Displays:
  - **Identified Waste Item** and **Material** (never inventing unidentifiable materials)
  - **Waste Category**: `Biodegradable`, `Recyclable`, `Non-recyclable`, or `Uncertain`
  - **Confidence Score** and classification reasoning
  - **Hazardous / E-Waste Warning Banner** when batteries, electronics, chemicals, or similar hazards are detected
  - **Uncertain / Unclear Image Notice** prompting for a clearer photograph when needed
  - **Step-by-Step Disposal Instructions**, **Recycling & Eco Tips**, and **Local Recycling Rules** reminders
  - **Illustrative Example Preview** (`Aluminium beverage can`) available from the empty state before running a live scan

### 4. Scan History (`history.html`)
- Automatically saves classified scans in browser `localStorage` (`ecosort_scan_history`, up to 30 entries) with lightweight JPEG thumbnails and quota-safe compaction.
- Displays summary counters (**Total Scans**, **Recyclable**, **Biodegradable**, **Non-recyclable / Other**).
- Filter scans by category (`All`, `Recyclable`, `Biodegradable`, `Non-recyclable`, `Uncertain`), reopen any past scan in `results.html?id=<scanId>`, remove individual items, or clear all saved history via an inline confirmation bar.

### 5. AI Recycling Assistant Chatbot (`js/chatbot.js`)
- Floating **Eco Assistant** widget available across every page (`index.html`, `scanner.html`, `results.html`, `history.html`).
- Connected to Gemini via `POST /api/chat` with multi-turn session history (`sessionStorage` key `ecosort_chat_history`).
- Includes clickable **Suggested Questions**:
  - *"How do I recycle plastic bottles?"*
  - *"Are fruit peels biodegradable?"*
  - *"How should I dispose of cardboard?"*
  - *"Why is waste segregation important?"*

---

## Project Structure

```text
EcoSortAI/
├── api/
│   ├── _lib/
│   │   └── gemini.js                    # Shared Gemini Vision, Chat & validation helpers
│   ├── analyze.js                       # Vercel Serverless Function: POST /api/analyze
│   ├── chat.js                          # Vercel Serverless Function: POST /api/chat
│   └── health.js                        # Vercel Serverless Function: GET /api/health
├── index.html                           # Responsive homepage (hero, categories, about, SDG 12, footer)
├── scanner.html                         # Image upload, drag-and-drop, camera capture & scan workflow
├── results.html                         # Structured Gemini classification, disposal steps & eco tips
├── history.html                         # Saved scan history, impact stats, filters & clear controls
├── ai_waste_assistant_color_palette.html # Botanical-mineral color system reference (light & dark)
├── server.js                            # Zero-dependency Node.js local server (reuses api/*.js)
├── vercel.json                          # Vercel configuration (static site + api/ serverless routes)
├── .vercelignore                        # Excludes local-only server.js and .env files from Vercel deploys
├── package.json                         # Project metadata and npm start script
├── .env.example                         # Environment variable template (GEMINI_API_KEY, PORT, GEMINI_MODEL)
├── .gitignore                           # Ignores .env, .vercel, node_modules, logs, and OS artifacts
├── README.md                            # Project documentation
├── css/
│   └── style.css                        # Botanical-mineral design tokens and responsive styles
├── js/
│   ├── app.js                           # Shared navigation drawer, theme persistence & footer year
│   ├── scanner.js                       # File validation, drag-and-drop, live/mobile camera & scan flow
│   ├── ai.js                            # Frontend /api/analyze client, LocalStorage persistence & results UI
│   ├── history.js                       # History page rendering, category filtering & clear confirmation
│   └── chatbot.js                       # Floating AI recycling assistant UI & /api/chat integration
└── images/                              # Static image assets directory
```

---

## Tech Stack

- **Frontend**: HTML5, CSS3 (custom properties, Flexbox, CSS Grid), Vanilla JavaScript (ES6+)
- **Typography**: `Plus Jakarta Sans` & `JetBrains Mono` (Google Fonts)
- **Backend**: Node.js (`node:http`, `node:fs`, `node:path`, built-in `fetch`) — no third-party npm packages required
- **AI Model**: Google Gemini REST API (`gemini-2.5-flash` by default, configurable via `GEMINI_MODEL`)
- **Client Storage**: `localStorage` (theme preference & scan history) and `sessionStorage` (latest scan & active chat session)

---

## Getting Started

### Prerequisites
- **Node.js 18+** (uses built-in `fetch` and `AbortSignal.timeout`)
- A **Google AI Studio** API key

### 1. Obtain a Gemini API Key
1. Open [Google AI Studio](https://aistudio.google.com/apikey).
2. Sign in and click **Create API key**.
3. Copy the generated key.
Create a `.env` file in the project root based on [`.env.example`](.env.example):
GEMINI_API_KEY=your_google_ai_studio_api_key_here
PORT=3000
GEMINI_MODEL=gemini-2.5-flash
```

### 3. Run the Application
Start the Node.js server:

```bash
npm start
```
Or directly:

```bash
node server.js
```

Open your browser and visit:

```text
http://localhost:3000
```

> **Important:** Always access the app through the running server (`http://localhost:3000`) rather than opening `.html` files directly via `file://`, because the `/api/analyze` and `/api/chat` endpoints require the backend.

---

## Deploying to Vercel

This repository is ready for Vercel out of the box using static root hosting plus Serverless Functions in `api/`.

1. Push the repository to GitHub/GitLab/Bitbucket and import it into **Vercel**.
2. Under **Framework Settings**, keep **Framework Preset** as **Other** (configured automatically by `vercel.json`), with **Build Command**, **Output Directory**, and **Install Command** left empty.
3. Under **Project Settings → Environment Variables**, add:
   - `GEMINI_API_KEY` = your Google AI Studio API key
   - `GEMINI_MODEL` = `gemini-2.5-flash` *(optional)*
4. Deploy. Vercel will serve all HTML/CSS/JS pages statically over HTTPS (enabling live mobile camera access) and run `/api/health`, `/api/analyze`, and `/api/chat` via `api/*.js`.

---

## Backend API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Returns server status, configured model name, and whether `GEMINI_API_KEY` is set (`geminiConfigured`). |
| `POST` | `/api/analyze` | Accepts `{ imageBase64, mimeType, fileName }`, validates `image/jpeg`, `image/png`, or `image/webp`, and returns structured waste classification JSON from Gemini. |
| `POST` | `/api/chat` | Accepts `{ message, history }` (up to 1500 chars per message and last 10 turns) and returns a recycling guidance reply from Gemini. |

---

## Security & Privacy Notes

- **API Key Protection**: `GEMINI_API_KEY` is read exclusively by `server.js` from `process.env` / `.env` and sent in the `x-goog-api-key` header to Google's API. It is never exposed in `js/ai.js`, `js/chatbot.js`, or any client-side script.
- **Blocked Sensitive Files**: `server.js` explicitly returns `403 Forbidden` for `.env`, `.env.example`, `.gitignore`, `server.js`, `package.json`, `package-lock.json`, and dotfiles, while enforcing root-directory path normalization.
- **Local History Storage**: Scan history and chat conversations are stored locally in your browser (`localStorage` / `sessionStorage`) and can be cleared anytime from the **History** page or chatbot header.

---

## Mobile Camera Notes

- **Live In-Page Camera (`getUserMedia`)**: Modern mobile browsers require a secure context (`HTTPS` or `localhost`) to access the live camera stream.
- **Direct Phone Camera App (`capture="environment"`)**: If testing over a local Wi-Fi IP (`http://192.168.x.x:3000`), use the **"Or open phone camera app directly"** link inside the scanner—it works over standard HTTP and opens the rear camera app on Android and iOS devices.
