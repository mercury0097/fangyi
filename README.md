# DOCX Preserve Translator Web

Browser-based DOCX resume translator that converts Chinese resumes into concise English while preserving layout by modifying only `word/document.xml` text-node content.

## Why Render

This project is better suited to Render than Vercel, Netlify, or Cloudflare:

- It needs a stateful Node backend to process uploaded DOCX files in memory.
- Real preview rendering depends on `LibreOffice` and `pdftoppm`, which are OS-level packages.
- Render can run the service with Docker and install those dependencies directly.

## Features

- Upload a single `.docx` file in the browser
- Translate Chinese -> English via DashScope/Qwen
- Edit translated rows before export
- Generate real rendered preview pages when `soffice` and `pdftoppm` are available
- Export a new translated `.docx` file without rewriting styles, images, or layout structure

## Local Development

```bash
npm install
cp .env.example .env
# edit .env and set DASHSCOPE_API_KEY
npm start
```

The app runs at [http://localhost:3000](http://localhost:3000).

## Tests

```bash
npm test
```

## Deploy To Render

This repo includes:

- `Dockerfile`
- `render.yaml`

Deploy steps:

1. Push this project to GitHub.
2. In Render, create a new Blueprint or Web Service from the repo.
3. Render will pick up `render.yaml`.
4. Set `DASHSCOPE_API_KEY` in the Render dashboard.
5. Deploy.

Health check endpoint:

- `/healthz`

## Environment Variables

- `DASHSCOPE_API_KEY`: required
- `DASHSCOPE_MODEL`: optional, defaults to `qwen-plus`
- `PORT`: optional, defaults to `3000`

## Notes

- If preview dependencies are unavailable, the UI falls back to simulated preview.
- Uploaded documents and generated previews are kept in server memory / temp directories for the current runtime only.
- The old Electron packaging flow is no longer the primary deployment target for this repo.
