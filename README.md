# AI Page Summarizer

A Brave/Chrome extension that summarizes the main content of any webpage in one click, using your own Claude or GPT API key.

## What it does

- Click the extension icon, hit **Summarize this page**.
- It extracts the main article/content of the page (skipping nav, ads, footers, comments) using a simple heuristic — no third-party libraries.
- Sends that text to Claude or GPT (your choice, your API key) and shows a 4-6 bullet summary.
- Shows a compression stat (e.g. "compressed 4,213 words -> 180 words (96% shorter)").
- "Copy summary" button to grab the text.

Your API key is stored only in this browser's local extension storage (`chrome.storage.local`). It is sent directly to Anthropic's or OpenAI's API and nowhere else. Nothing about the pages you visit is sent to any server other than the AI provider you choose, and only when you click the button.

## Install it (load unpacked, Brave/Chrome)

1. Open `brave://extensions` (or `chrome://extensions`).
2. Turn on **Developer mode** (toggle, top right).
3. Click **Load unpacked**.
4. Select this `ai-page-summarizer` folder.
5. Pin the extension to your toolbar (puzzle-piece icon -> pin) for easy access.

## Get an API key

Pick one provider — you only need one key.

- **Claude (Anthropic):** console.anthropic.com -> API Keys -> Create Key. Pay-as-you-go; summarizing a page with Haiku costs a small fraction of a cent.
- **GPT (OpenAI):** platform.openai.com -> API Keys -> Create new secret key.

Paste the key into the extension's settings panel (gear icon) and hit **Save**.

## Files

```
manifest.json    - extension manifest (Manifest V3)
popup.html       - popup UI structure
popup.css        - styling
popup.js         - all logic: content extraction, API calls, rendering, settings
icons/           - toolbar icons
```

## How it works under the hood

- **Permissions used:** `activeTab` (only grants access to the tab you're on, only when you click the icon), `scripting` (to run the content-extraction function), `storage` (to save your settings locally). No always-on access to your browsing — nothing runs until you click Summarize.
- **Content extraction** (`extractMainContent` in `popup.js`): scores candidate containers (`<article>`, `<main>`, common content classes, or a fallback scan of `<div>`/`<section>` elements) by text length minus link density, and picks the best one. This is a simplified version of the algorithm browser "reader modes" use.
- **API calls:** Manifest V3 extensions with declared `host_permissions` bypass normal CORS restrictions for those domains, so the popup can call `api.anthropic.com` or `api.openai.com` directly — no background server needed.
- **Default models:** `claude-haiku-4-5-20251001` (Anthropic) and `gpt-5.4-mini` (OpenAI) — fast and cheap, good for summarization. You can override either in Settings -> Advanced.

## Ideas to extend it

- Add a word/sentence-count slider to control summary length.
- Cache summaries per-URL in `chrome.storage.local` so re-opening the popup on the same page doesn't re-call the API.
- Add a keyboard shortcut (`chrome.commands`) to trigger summarization without opening the popup.
- Highlight the extracted text on the page (content script + CSS) so you can see exactly what got fed to the model — handy for debugging the extraction heuristic on weird sites.
