import { createHash } from 'node:crypto';
import { config } from '../../config.js';

function stripDiacritics(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function tokenize(text) {
  return stripDiacritics(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

export function fallbackEmbedding(text, dimensions = config.rag.embeddingDim) {
  const vector = new Array(dimensions).fill(0);
  const tokens = tokenize(text);
  const source = tokens.length ? tokens : ['empty'];
  const add = (value, weight) => {
    const hash = createHash('sha1').update(value).digest();
    const index = hash.readUInt32BE(0) % dimensions;
    const sign = hash[4] % 2 === 0 ? 1 : -1;
    vector[index] += sign * weight;
  };

  for (const token of source) {
    add(`tok:${token}`, 1);
    if (token.length >= 4) {
      add(`pre:${token.slice(0, 4)}`, 0.45);
    }
    const padded = `^${token}$`;
    for (let i = 0; i < padded.length - 2; i += 1) {
      add(`tri:${padded.slice(i, i + 3)}`, 0.15);
    }
  }
  for (let i = 0; i < source.length - 1; i += 1) {
    add(`bi:${source[i]}_${source[i + 1]}`, 0.35);
  }

  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return norm ? vector.map((value) => value / norm) : vector;
}

function fallbackResult(texts) {
  return {
    model: `fallback-hash-${config.rag.embeddingDim}`,
    embeddings: texts.map((text) => fallbackEmbedding(text)),
    fallback: true,
  };
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function ollamaStatus() {
  if (config.rag.provider === 'fallback') {
    return { available: false, reason: 'fallback-forced' };
  }
  try {
    const response = await fetchWithTimeout(`${config.rag.ollamaBaseUrl}/api/tags`, {}, 2500);
    if (!response.ok) return { available: false, reason: `http-${response.status}` };
    const data = await response.json();
    const names = (data.models ?? []).map((model) => model.name);
    return {
      available: true,
      models: names,
      chatModelLoaded: names.some((name) => name === config.rag.chatModel || name.startsWith(`${config.rag.chatModel}:`)),
      embedModelLoaded: names.some((name) => name === config.rag.embedModel || name.startsWith(`${config.rag.embedModel}:`)),
    };
  } catch (error) {
    return { available: false, reason: error.message };
  }
}

export async function embedTexts(texts) {
  const inputs = (Array.isArray(texts) ? texts : [texts]).map((text) => String(text ?? ''));
  if (!inputs.length) return { model: config.rag.embedModel, embeddings: [], fallback: false };
  if (config.rag.provider === 'fallback') {
    return fallbackResult(inputs);
  }

  try {
    const response = await fetchWithTimeout(
      `${config.rag.ollamaBaseUrl}/api/embed`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: config.rag.embedModel, input: inputs, truncate: true }),
      },
      Math.min(60000, config.rag.timeoutMs),
    );
    if (!response.ok) throw new Error(`Ollama embed HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data.embeddings) || data.embeddings.length !== inputs.length) {
      throw new Error('Ollama returned an unexpected embedding payload.');
    }
    const embeddings = data.embeddings.map((embedding) => embedding.map(Number));
    if (embeddings.some((embedding) => embedding.length !== config.rag.embeddingDim)) {
      throw new Error(`Embedding dimension mismatch (expected ${config.rag.embeddingDim}).`);
    }
    return { model: config.rag.embedModel, embeddings, fallback: false };
  } catch (error) {
    console.warn('RAG embeddings fallback:', error.message);
    return fallbackResult(inputs);
  }
}

export async function chatJson({ system, user, timeoutMs = config.rag.timeoutMs }) {
  if (config.rag.provider === 'fallback') {
    throw new Error('LLM disabled by RAG_PROVIDER=fallback');
  }
  const response = await fetchWithTimeout(
    `${config.rag.ollamaBaseUrl}/api/chat`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.rag.chatModel,
        stream: false,
        format: 'json',
        keep_alive: '15m',
        options: {
          temperature: 0.1,
          top_p: 0.9,
          num_ctx: 8192,
          num_predict: 1400,
        },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    },
    timeoutMs,
  );
  if (!response.ok) {
    throw new Error(`Ollama chat HTTP ${response.status}`);
  }
  const data = await response.json();
  return {
    content: data.message?.content ?? '',
    model: data.model || config.rag.chatModel,
  };
}

export function parseJsonResponse(content) {
  const text = String(content ?? '').trim();
  if (!text) throw new Error('Empty LLM response.');
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('LLM response did not contain JSON.');
    return JSON.parse(text.slice(start, end + 1));
  }
}
