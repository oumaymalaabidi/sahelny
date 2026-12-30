import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

export const config = {
  root,
  publicDir: path.join(root, 'public'),
  sharedDir: path.join(root, 'shared'),
  uploadsDir: path.join(root, 'uploads'),
  samplesDir: path.join(root, 'samples'),
  port: Number(process.env.PORT) || 3000,
  databaseUrl:
    process.env.DATABASE_URL || 'postgresql://sahelny:sahelny_dev@127.0.0.1:5432/sahelny',
  sessionSecret: process.env.SESSION_SECRET || 'sahelny-dev-only-session-secret',
  env: process.env.NODE_ENV || 'development',
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB) || 5,
  rag: {
    provider: process.env.RAG_PROVIDER || 'ollama',
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
    chatModel: process.env.OLLAMA_CHAT_MODEL || 'qwen2.5:1.5b',
    embedModel: process.env.OLLAMA_EMBED_MODEL || 'nomic-embed-text',
    embeddingDim: Number(process.env.RAG_EMBEDDING_DIM) || 768,
    timeoutMs: Number(process.env.RAG_LLM_TIMEOUT_MS) || 180000,
    batchSize: Number(process.env.RAG_LLM_BATCH_SIZE) || 5,
    workerIntervalMs: Number(process.env.RAG_WORKER_INTERVAL_MS) || 1500,
  },
};
