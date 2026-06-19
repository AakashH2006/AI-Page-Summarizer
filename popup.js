const DEFAULT_MODELS = {
  anthropic: "claude-haiku-4-5-20251001",
  openai: "gpt-5.4-mini",
  gemini: "gemini-2.0-flash",
};

const MAX_CHARS = 14000;

// ---------- DOM refs ----------
const settingsToggle = document.getElementById("settingsToggle");
const settingsPanel = document.getElementById("settingsPanel");
const providerSelect = document.getElementById("provider");
const apiKeyInput = document.getElementById("apiKey");
const modelInput = document.getElementById("model");
const saveSettingsBtn = document.getElementById("saveSettings");
const saveStatus = document.getElementById("saveStatus");

const summarizeBtn = document.getElementById("summarizeBtn");
const logEl = document.getElementById("log");
const resultEl = document.getElementById("result");
const pageTitleEl = document.getElementById("pageTitle");
const statLineEl = document.getElementById("statLine");
const summaryBodyEl = document.getElementById("summaryBody");
const copyBtn = document.getElementById("copyBtn");
const errorBoxEl = document.getElementById("errorBox");

// ---------- Settings ----------
async function getStorage() {
  return new Promise((resolve) => {
    chrome.storage.local.get(
      ["provider", "anthropic_key", "anthropic_model", "openai_key", "openai_model", "gemini_key", "gemini_model"],
      resolve
    );
  });
}

function fillFieldsForProvider(provider, store) {
  providerSelect.value = provider;
  apiKeyInput.value = store[`${provider}_key`] || "";
  modelInput.value = store[`${provider}_model`] || DEFAULT_MODELS[provider];
}

async function loadSettings() {
  const store = await getStorage();
  const provider = store.provider || "anthropic";
  fillFieldsForProvider(provider, store);
}

async function persistCurrentFields() {
  const provider = providerSelect.value;
  const update = { provider };
  update[`${provider}_key`] = apiKeyInput.value.trim();
  update[`${provider}_model`] = modelInput.value.trim() || DEFAULT_MODELS[provider];
  return new Promise((resolve) => chrome.storage.local.set(update, resolve));
}

providerSelect.addEventListener("change", async () => {
  const store = await getStorage();
  fillFieldsForProvider(providerSelect.value, store);
});

settingsToggle.addEventListener("click", () => {
  settingsPanel.classList.toggle("hidden");
});

saveSettingsBtn.addEventListener("click", async () => {
  await persistCurrentFields();
  saveStatus.textContent = "Saved";
  saveStatus.classList.add("show");
  setTimeout(() => saveStatus.classList.remove("show"), 1500);
});

// ---------- Content extraction (runs inside the page) ----------
function extractMainContent() {
  const skipTags = new Set([
    "SCRIPT", "STYLE", "NAV", "HEADER", "FOOTER", "ASIDE",
    "FORM", "IFRAME", "NOSCRIPT", "BUTTON", "SVG",
  ]);

  function isHidden(el) {
    const style = window.getComputedStyle(el);
    return style.display === "none" || style.visibility === "hidden";
  }

  function textAndScore(el) {
    let text = "";
    let linkText = "";
    el.querySelectorAll("p, li, h1, h2, h3, h4").forEach((node) => {
      if (skipTags.has(node.tagName)) return;
      if (node.closest("nav, header, footer, aside, form")) return;
      text += node.innerText + " ";
    });
    el.querySelectorAll("a").forEach((a) => {
      linkText += a.innerText + " ";
    });
    const len = text.trim().length;
    const linkLen = linkText.trim().length;
    const density = len > 0 ? linkLen / len : 1;
    return { text: text.trim(), score: len * (1 - Math.min(density, 0.9)) };
  }

  const selectors = [
    "article", "main", '[role="main"]',
    ".post-content", ".article-content", ".entry-content", "#content",
  ];
  const candidates = [];
  selectors.forEach((sel) => {
    document.querySelectorAll(sel).forEach((el) => candidates.push(el));
  });

  let best = null;
  for (const el of candidates) {
    if (isHidden(el)) continue;
    const { text, score } = textAndScore(el);
    if (text.length < 200) continue;
    if (!best || score > best.score) best = { text, score };
  }

  if (!best) {
    const containers = document.querySelectorAll("body div, body section, body main");
    for (const el of containers) {
      if (isHidden(el)) continue;
      if (el.querySelectorAll("p").length < 2) continue;
      const { text, score } = textAndScore(el);
      if (text.length < 200) continue;
      if (!best || score > best.score) best = { text, score };
    }
  }

  if (!best) {
    best = textAndScore(document.body);
  }

  return {
    title: document.title || "",
    text: best.text.replace(/\s+/g, " ").trim(),
  };
}

// ---------- API calls ----------
function buildPrompt(title, content) {
  return (
    `Summarize the following webpage content in 4-6 concise bullet points. ` +
    `Use plain "- " bullet prefixes only, no preamble, no markdown headers. ` +
    `Focus on the key facts and takeaways a reader needs.\n\n` +
    `Title: ${title}\n\nContent:\n${content}`
  );
}

async function safeErrText(res) {
  try {
    const j = await res.json();
    return j.error?.message || JSON.stringify(j);
  } catch {
    return res.statusText;
  }
}

async function callAnthropic(apiKey, model, title, content) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model,
      max_tokens: 600,
      messages: [{ role: "user", content: buildPrompt(title, content) }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API error (${res.status}): ${await safeErrText(res)}`);
  const data = await res.json();
  const block = (data.content || []).find((b) => b.type === "text");
  return block ? block.text : "";
}

async function callOpenAI(apiKey, model, title, content) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      max_tokens: 600,
      messages: [{ role: "user", content: buildPrompt(title, content) }],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI API error (${res.status}): ${await safeErrText(res)}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content || "";
}

async function callGemini(apiKey, model, title, content) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: buildPrompt(title, content) }] }],
      generationConfig: { maxOutputTokens: 600 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini API error (${res.status}): ${await safeErrText(res)}`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
}

// ---------- Rendering helpers ----------
function escapeHtml(s) {
  const div = document.createElement("div");
  div.textContent = s;
  return div.innerHTML;
}

function appendLog(text) {
  const line = document.createElement("div");
  line.className = "log-line";
  line.textContent = text;
  logEl.appendChild(line);
}

function clearOutput() {
  logEl.innerHTML = "";
  resultEl.classList.add("hidden");
  errorBoxEl.classList.add("hidden");
  errorBoxEl.innerHTML = "";
}

function showError(message) {
  errorBoxEl.textContent = message;
  errorBoxEl.classList.remove("hidden");
}

function renderSummary(rawText, title, originalWordCount) {
  const lines = rawText.split("\n").map((l) => l.trim()).filter(Boolean);
  const bulletLines = lines.filter((l) => l.startsWith("-") || l.startsWith("•"));

  let html;
  if (bulletLines.length >= 2) {
    html = "<ul>" + bulletLines.map((l) => `<li>${escapeHtml(l.replace(/^[-•]\s*/, ""))}</li>`).join("") + "</ul>";
  } else {
    html = lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("");
  }

  pageTitleEl.textContent = title;
  summaryBodyEl.innerHTML = html;

  const summaryWordCount = rawText.split(/\s+/).filter(Boolean).length;
  const reduction = originalWordCount > 0
    ? Math.round((1 - summaryWordCount / originalWordCount) * 100)
    : 0;
  statLineEl.textContent =
    `compressed ${originalWordCount.toLocaleString()} words -> ${summaryWordCount.toLocaleString()} words (${Math.max(reduction, 0)}% shorter)`;

  resultEl.classList.remove("hidden");
}

// ---------- Main action ----------
summarizeBtn.addEventListener("click", async () => {
  clearOutput();
  summarizeBtn.disabled = true;

  try {
    await persistCurrentFields();
    const provider = providerSelect.value;
    const apiKey = apiKeyInput.value.trim();
    const model = modelInput.value.trim() || DEFAULT_MODELS[provider];

    if (!apiKey) {
      showError("Add your API key in Settings (gear icon, top right) before summarizing.");
      settingsPanel.classList.remove("hidden");
      return;
    }

    appendLog("reading page content...");
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error("Could not find the active tab.");
    if (!/^https?:/.test(tab.url || "")) {
      throw new Error("This page can't be summarized (not a regular web page).");
    }

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractMainContent,
    });

    if (!result || !result.text || result.text.length < 100) {
      throw new Error("Couldn't find enough readable text on this page to summarize.");
    }

    let content = result.text;
    const originalWordCount = content.split(/\s+/).filter(Boolean).length;

    if (content.length > MAX_CHARS) {
      content = content.slice(0, MAX_CHARS);
      appendLog(`extracted ${originalWordCount.toLocaleString()} words (truncated to first ${MAX_CHARS.toLocaleString()} characters)`);
    } else {
      appendLog(`extracted ${originalWordCount.toLocaleString()} words from "${result.title}"`);
    }

    appendLog(`summarizing with ${provider === "anthropic" ? "Claude" : provider === "gemini" ? "Gemini" : "GPT"} (${model})...`);

    const summaryText =
      provider === "anthropic"
        ? await callAnthropic(apiKey, model, result.title, content)
        : provider === "gemini"
        ? await callGemini(apiKey, model, result.title, content)
        : await callOpenAI(apiKey, model, result.title, content);

    if (!summaryText.trim()) throw new Error("The API returned an empty response.");

    appendLog("done.");
    renderSummary(summaryText, result.title, originalWordCount);
  } catch (err) {
    showError(err.message || String(err));
  } finally {
    summarizeBtn.disabled = false;
  }
});

copyBtn.addEventListener("click", async () => {
  const text = summaryBodyEl.innerText;
  try {
    await navigator.clipboard.writeText(text);
    const original = copyBtn.textContent;
    copyBtn.textContent = "Copied";
    setTimeout(() => (copyBtn.textContent = original), 1200);
  } catch {
    showError("Couldn't copy to clipboard.");
  }
});

loadSettings();
