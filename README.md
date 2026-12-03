# AI ni Ralph

Personal AI chat site. No login. Chat history (including attached images) is stored in your browser (IndexedDB). API keys stay on the server in `.env.local`.

## Run locally
1. Node.js 18.18 or newer.
2. `npm install`
3. Fill in `.env.local` (see `.env.example`). The text key is already set.
4. `npm run dev`, open http://localhost:3000. On a phone on the same Wi-Fi, open `http://<your-PC-IP>:3000`.

## Images
Paste (Ctrl+V), drag and drop, or use the paperclip. PNG, JPG, JPEG, WEBP, up to 4 per message.
The text AI only accepts text, so images work in one of two ways:
- **Vision API (recommended):** set VISION_API_KEY, VISION_BASE_URL and VISION_MODEL in `.env.local` to any OpenAI-compatible vision provider. Use a model ID from that provider's own docs. The site then describes and answers questions about pictures.
- **Free fallback (default):** Tesseract.js reads the text in the image in your browser (English), and that text goes to the AI. It cannot describe pictures. The first use downloads OCR data, so it needs internet and takes a few seconds.

## Deploy (Vercel)
Push to a PRIVATE repo (`.env.local` is git-ignored), import into Vercel, add the variables from `.env.example`. The rate limiter is in-memory, so on serverless hosts it is approximate.

## Not built yet
PPTX creation, web search, code download. PDF, DOCX and XLSX export buttons are available on assistant replies; PDF, DOCX, XLSX, XLS and TXT files can be analyzed. Image understanding uses Kunavo Claude Haiku 5.5 when no separate vision provider is configured.


## Added Kunavo routing and tools
- Simple chat continues to use the existing iProg API key.
- Complex prompts are routed to Kunavo (`KUNAVO_COMPLEX_MODEL`) when configured; iProg remains the fallback if Kunavo chat fails.
- Image generation uses `KUNAVO_IMAGE_MODEL` (default `nano-banana`).
- Video generation uses `KUNAVO_VIDEO_MODEL` (configured to `grok-imagine-video-1.5`).
- PDF, DOCX and TXT uploads are extracted server-side and analyzed by Kunavo. Scanned/image-only PDFs are not OCR'd by this document route.
- Image understanding uses the existing VISION_* configuration when present, otherwise Kunavo.

Run `npm install` after extracting the updated project. The new document dependencies are `pdf-parse` and `mammoth`.
Keep `.env.local` private and never commit it. Rotate any API key that has been shared publicly.
