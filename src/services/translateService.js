const { hasChinese, protectEntities, restoreEntities } = require('./entityGuard');

const DEFAULT_MODEL = process.env.DASHSCOPE_MODEL || 'qwen-plus';
const API_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
const REQUEST_TIMEOUT_MS = Number(process.env.DASHSCOPE_TIMEOUT_MS || 180000);
const MAX_RETRIES = Number(process.env.DASHSCOPE_MAX_RETRIES || 3);

class CancellationError extends Error {
  constructor(message = 'Translation cancelled') {
    super(message);
    this.name = 'CancellationError';
  }
}

function buildSystemPrompt() {
  return [
    'You are a professional Chinese-to-English resume translator.',
    'Translate to concise, professional English suitable for hardware/embedded engineer resumes.',
    'Keep placeholders like __ENTITY_0__ unchanged.',
    'Do not add explanations or markdown.',
    'Output only translated text.'
  ].join(' ');
}

async function translateWithDashScope(text, model, signal) {
  const apiKey = process.env.DASHSCOPE_API_KEY;
  if (!apiKey) {
    throw new Error('Missing DASHSCOPE_API_KEY in environment');
  }

  const response = await fetch(API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: buildSystemPrompt() },
        { role: 'user', content: text }
      ]
    }),
    signal
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`DashScope API error (${response.status}): ${detail}`);
  }

  const payload = await response.json();
  const output = payload?.choices?.[0]?.message?.content;

  if (!output || typeof output !== 'string') {
    throw new Error('DashScope API returned invalid content');
  }

  return output.trim();
}

function splitLongText(input, maxLen = 600) {
  if (input.length <= maxLen) {
    return [input];
  }

  const parts = input
    .split(/([。！？；.!?;\\n]+)/)
    .reduce((acc, chunk, idx, arr) => {
      if (idx % 2 === 0) {
        const punctuation = arr[idx + 1] || '';
        if (chunk || punctuation) {
          acc.push(`${chunk}${punctuation}`);
        }
      }
      return acc;
    }, []);

  if (parts.length === 0) {
    return [input];
  }

  const grouped = [];
  let current = '';

  for (const part of parts) {
    if (!part) {
      continue;
    }
    if ((current + part).length <= maxLen) {
      current += part;
      continue;
    }
    if (current) {
      grouped.push(current);
    }
    if (part.length > maxLen) {
      for (let i = 0; i < part.length; i += maxLen) {
        grouped.push(part.slice(i, i + maxLen));
      }
      current = '';
    } else {
      current = part;
    }
  }

  if (current) {
    grouped.push(current);
  }

  return grouped;
}

async function translateWithRetry(text, model, options = {}) {
  let attempt = 0;
  let lastError;

  while (attempt < MAX_RETRIES) {
    attempt += 1;
    if (options.isCancelled && options.isCancelled()) {
      throw new CancellationError();
    }
    const controller = new AbortController();
    if (typeof options.registerAbortController === 'function') {
      options.registerAbortController(controller);
    }
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      return await translateWithDashScope(text, model, controller.signal);
    } catch (error) {
      if (options.isCancelled && options.isCancelled()) {
        throw new CancellationError();
      }
      lastError = error;
      const isAbort = error && error.name === 'AbortError';
      if (attempt >= MAX_RETRIES) {
        break;
      }
      const backoff = isAbort ? attempt * 1500 : attempt * 700;
      await new Promise((resolve) => setTimeout(resolve, backoff));
    } finally {
      clearTimeout(timeoutId);
      if (typeof options.registerAbortController === 'function') {
        options.registerAbortController(null);
      }
    }
  }

  if (lastError && lastError.name === 'AbortError') {
    throw new Error(
      `DashScope request timed out after ${REQUEST_TIMEOUT_MS}ms (retries: ${MAX_RETRIES})`
    );
  }
  throw lastError;
}

async function translateSegments(segments, options = {}) {
  const model = options.model || DEFAULT_MODEL;
  const results = [];
  const progress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const total = segments.length;

  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (!segment || typeof segment.source !== 'string') {
      throw new Error('Invalid segment payload for translation');
    }
    if (options.isCancelled && options.isCancelled()) {
      throw new CancellationError();
    }

    if (progress) {
      progress({
        stage: 'segment_start',
        current: index,
        total,
        percent: total === 0 ? 0 : Math.round((index / total) * 100),
        sourcePreview: segment.source.slice(0, 80)
      });
    }

    if (!hasChinese(segment.source)) {
      results.push({ ...segment, translated: segment.source });
      if (progress) {
        progress({
          stage: 'segment_done',
          current: index + 1,
          total,
          percent: Math.round(((index + 1) / total) * 100),
          sourcePreview: segment.source.slice(0, 80)
        });
      }
      continue;
    }

    const { output: protectedText, tokens } = protectEntities(segment.source);
    const parts = splitLongText(protectedText);
    const translatedParts = [];

    for (let partIndex = 0; partIndex < parts.length; partIndex += 1) {
      const part = parts[partIndex];
      if (progress) {
        progress({
          stage: 'part_start',
          current: index,
          total,
          percent: total === 0 ? 0 : Math.round((index / total) * 100),
          part: partIndex + 1,
          partTotal: parts.length,
          sourcePreview: segment.source.slice(0, 80)
        });
      }
      // Sequential calls avoid provider-side throttling for free-tier keys.
      const translatedPart = await translateWithRetry(part, model, {
        isCancelled: options.isCancelled,
        registerAbortController: options.registerAbortController
      });
      translatedParts.push(translatedPart);
    }

    const restored = restoreEntities(translatedParts.join(' '), tokens);
    results.push({ ...segment, translated: restored });

    if (progress) {
      progress({
        stage: 'segment_done',
        current: index + 1,
        total,
        percent: Math.round(((index + 1) / total) * 100),
        sourcePreview: segment.source.slice(0, 80)
      });
    }
  }

  return results;
}

module.exports = {
  CancellationError,
  translateSegments
};
