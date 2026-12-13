// Reads settings from environment variables. Nothing secret is ever sent to the browser.
// Values are trimmed, because a pasted key often carries a stray space or line break.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const env = Object.fromEntries(Object.entries(process.env).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
const num = (value, fallback) => (value !== undefined && value !== '' && !Number.isNaN(Number(value)) ? Number(value) : fallback);
const list = (value, fallback) => (value ? value.split(',').map((s) => s.trim()).filter(Boolean) : fallback);

// Models that the providers have shut down. If one is still set in the environment, it is skipped.
export const RETIRED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-2.0-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
]);
const models = (value, fallback) => list(value, fallback).filter((m) => !RETIRED_MODELS.has(m));

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const config = {
  root,
  port: num(env.PORT, 8787),
  isVercel: Boolean(env.VERCEL),
  // local runs commands on this computer; sandbox runs them in a Vercel Sandbox.
  executionRunner: ['local', 'sandbox'].includes(env.EXECUTION_RUNNER) ? env.EXECUTION_RUNNER : '',
  // The address people reach this app at. Deployed sites send contact messages back to it.
  publicUrl: (env.PUBLIC_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, ''),
  // One owner password protects deploying, deleting and the inbox. Visitors can still build and preview.
  adminPassword: env.ADMIN_PASSWORD || '',

  supabase: {
    url: env.SUPABASE_URL || '',
    secretKey: env.SUPABASE_SECRET_KEY || '',
  },

  ai: {
    geminiKey: env.GEMINI_API_KEY || '',
    groqKey: env.GROQ_API_KEY || '',
    groqModel: env.GROQ_MODEL && !RETIRED_MODELS.has(env.GROQ_MODEL) ? env.GROQ_MODEL : 'openai/gpt-oss-120b',
    // Each agent gets a list of Gemini models, strongest first. If one is busy or not offered
    // on the account, the next one is tried, and Groq is the last fallback.
    models: {
      orchestrator: models(env.ORCHESTRATOR_MODELS, ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']),
      design: models(env.DESIGN_MODELS, ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']),
      backend: models(env.BACKEND_MODELS, ['gemini-3.6-flash', 'gemini-3.5-flash-lite']),
      asset: models(env.ASSET_MODELS, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']),
    },
  },

  images: {
    pexelsKey: env.PEXELS_API_KEY || '',
    unsplashKey: env.UNSPLASH_ACCESS_KEY || '',
  },

  deploy: {
    // Vercel keeps names that start with VERCEL_ for itself, so the token is DEPLOY_TOKEN online.
    vercelToken: env.DEPLOY_TOKEN || env.VERCEL_TOKEN || '',
    vercelScope: env.DEPLOY_SCOPE || '',
  },

  // Only needed to use a Vercel Sandbox from outside Vercel.
  sandbox: { teamId: env.SANDBOX_TEAM_ID || '', projectId: env.SANDBOX_PROJECT_ID || '', token: env.SANDBOX_TOKEN || '' },

  workspaceDir: path.resolve(root, env.WORKSPACE_DIR || (env.VERCEL ? '/tmp/wb-workspace' : 'workspace')),
  // A serverless function can only write to /tmp. Online, Supabase keeps the data.
  dataDir: path.resolve(root, env.DATA_DIR || (env.VERCEL ? '/tmp/wb-data' : 'data')),

  limits: {
    sitesPerVisitorPerDay: num(env.DAILY_SITES_PER_VISITOR, 5),
    sitesPerDay: num(env.DAILY_SITES_TOTAL, 40),
    reviewRounds: num(env.MAX_REVIEW_ROUNDS, 2),
    commandTimeoutSeconds: num(env.COMMAND_TIMEOUT_SECONDS, 420),
  },
};

export function connectionStatus() {
  return {
    database: Boolean(config.supabase.url && config.supabase.secretKey),
    gemini: Boolean(config.ai.geminiKey),
    groq: Boolean(config.ai.groqKey),
    pexels: Boolean(config.images.pexelsKey),
    unsplash: Boolean(config.images.unsplashKey),
    vercel: Boolean(config.deploy.vercelToken),
    ownerPassword: Boolean(config.adminPassword),
  };
}

export default config;
