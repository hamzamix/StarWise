require('dotenv').config();
const express = require('express');
const passport = require('passport');
const GitHubStrategy = require('passport-github2').Strategy;
const axios = require('axios');
const cors = require('cors');
const { GoogleGenAI, Type } = require('@google/genai');
const OpenAI = require('openai');
const Anthropic = require('@anthropic-ai/sdk');
const fs = require('fs').promises;
const path = require('path');
const archiver = require('archiver');
const { createWriteStream, existsSync, mkdirSync } = require('fs');
const { spawn } = require('child_process');
const os = require('os');
const DatabaseMigrations = require('./migrations');
const { SqliteStore, SCHEMA_VERSION: SQL_SCHEMA_VERSION, inspectBackup } = require('./db-sqlite');
const { buildInterestProfile, scoreCandidates, fallbackReason, buildCuratePrompt, parseCurateResponse } = require('./discover');


// --- Environment Variable Check ---
const requiredEnv = ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'API_KEY', 'SESSION_SECRET'];
const missingEnv = requiredEnv.filter(v => !process.env[v]);
if (missingEnv.length > 0) {
  console.error(`\n🔴 ERROR: Missing required environment variables: ${missingEnv.join(', ')}.`);
  console.error('Please create a .env file in the /backend directory and add these variables.');
  console.error('Refer to the README.md for setup instructions.\n');
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 4000;

// --- Database Setup ---
const dbPath = process.env.NODE_ENV === 'production' || process.env.USE_DATA_DIR
  ? '/data/db.json'
  : path.join(__dirname, 'db.json');
// SQLite database (schema v1.5.0+). Lives next to the legacy JSON file,
// which is kept as the one-time import source and rollback copy.
const sqlPath = path.join(path.dirname(dbPath), 'starwise.db');

// Defence in depth: refuse to look the other way if a build baked a .env or a
// database into the image (the pre-1.8.0 incident). Runs only in a deployed
// image - a source checkout legitimately has db.json/starwise.db next to code.
require('./image-audit').auditImageForBakedSecrets({ roots: ['/app'] });
let store = null;
let db = { 
  starredRepos: [], 
  lists: [], 
  settings: { 
    aiProvider: 'gemini', 
    aiModel: null, 
    enableRateLimitRetry: true, 
    lastSyncedAt: null,
    autoUnstarEnabled: false,
    autoUnstarYears: 5,
    accentColor: '#58a6ff',
    tagColors: {}
  }, 
  unstarHistory: [] 
};

// Original working version - no sync progress tracking

async function loadDb() {
  store = new SqliteStore(sqlPath).open();

  try {
    if (!store.isEmpty()) {
      // Normal boot: state comes from SQLite
      db = store.loadAll();
      console.log(`Database loaded from ${sqlPath}. Found ${db.starredRepos.length} repos and ${db.lists.length} lists.`);
    } else if (existsSync(dbPath)) {
      // One-time import of the legacy JSON database
      const data = await fs.readFile(dbPath, 'utf8');
      db = JSON.parse(data);
      console.log(`Legacy JSON database found (${db.starredRepos.length} repos). Importing into SQLite...`);

      // Old JSON stores may predate 1.4.0 - run the JSON upgrade chain first
      await runDatabaseMigrations();

      const counts = { repos: db.starredRepos.length, lists: db.lists.length };
      store.importAll(db);
      const verify = store.loadAll();
      if (verify.starredRepos.length !== counts.repos || verify.lists.length !== counts.lists) {
        throw new Error(`Import verification failed (${verify.starredRepos.length}/${counts.repos} repos) - JSON file left untouched`);
      }
      db = verify;

      // Keep the JSON file as the rollback copy - nothing is deleted
      const rollbackPath = `${dbPath}.backup-pre-sqlite-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      await fs.rename(dbPath, rollbackPath);
      console.log(`✅ Import complete: ${counts.repos} repos, ${counts.lists} lists. Rollback copy kept at ${rollbackPath}`);
    } else {
      // Fresh install
      db = {
        starredRepos: [],
        lists: [],
        settings: {
          aiProvider: 'gemini',
          aiModel: null,
          autoUnstarEnabled: false,
          autoUnstarYears: 5,
          accentColor: '#58a6ff',
          tagColors: {}
        },
        dbVersion: SQL_SCHEMA_VERSION,
        unstarHistory: []
      };
      store.importAll(db);
      console.log(`New SQLite database created at ${sqlPath}`);
    }

    // Initialize backup structures for all repositories
    const backupStructuresAdded = initializeBackupStructures();

    // Save database if backup structures were added
    if (backupStructuresAdded > 0) {
      console.log('Saving database with initialized backup structures...');
      await saveDb();
    }

    // Restart scheduled backups
    restartScheduledBackups();
  } catch (error) {
    console.error('Failed to load database:', error);
    // Preserve any unreadable source file before anything can overwrite it
    try {
      if (existsSync(dbPath)) {
        const corruptPath = `${dbPath}.corrupt.${Date.now()}`;
        await fs.copyFile(dbPath, corruptPath);
        console.error(`Corrupt database preserved at: ${corruptPath}`);
      }
    } catch (copyError) {
      console.error('Could not preserve corrupt database file:', copyError.message);
    }
    // Never boot with empty data over a real database - fail loudly instead
    throw error;
  }
}


async function saveDb() {
  try {
    // Write-through (see db-sqlite.js): only entities that changed since the
    // last load/save are persisted, inside one transaction. No more rewriting
    // the whole database on every change, and no crash can truncate it.
    store.save(db);
  } catch (error) {
    console.error('Failed to save database:', error);
  }
}

// Run pending schema migrations (see migrations.js and MIGRATION_GUIDE.md).
// A pre-migration backup is always written first, the migration runs against a
// deep clone so a mid-run failure leaves memory identical to disk, and a failed
// migration never takes the server down - it logs loudly and boots anyway.
async function runDatabaseMigrations() {
  try {
    const migrations = new DatabaseMigrations(db, dbPath);

    if (!migrations.needsMigration()) {
      console.log(`✅ Database schema up to date (v${migrations.getCurrentVersion()})`);
      return;
    }

    const fromVersion = migrations.getCurrentVersion();
    console.log(`🔄 Database migration required: v${fromVersion} → v${migrations.getTargetVersion()}`);

    const backupPath = await migrations.backupDatabase();
    if (!backupPath) {
      throw new Error('pre-migration backup could not be created - aborting migration');
    }

    const snapshot = JSON.parse(JSON.stringify(db));
    const migrator = new DatabaseMigrations(snapshot, dbPath);
    await migrator.runMigrations();

    db = snapshot;
    console.log(`✅ Database migrated successfully: v${fromVersion} → v${db.dbVersion}`);
  } catch (error) {
    console.error('❌ DATABASE MIGRATION FAILED - continuing with the current schema');
    console.error('   ', error.message);
    console.error('     A pre-migration backup was written next to db.json.');
    console.error('     See MIGRATION_GUIDE.md for the recovery procedure.');
  }
}

// Initialize backup structure for all repositories
function initializeBackupStructures() {
  console.log('Initializing backup structures for existing repositories...');
  let initializedCount = 0;

  db.starredRepos.forEach(repo => {
    if (!repo.backup) {
      repo.backup = {
        status: 'none',
        lastBackup: null,
        backupCount: 0,
        latestBackupPath: null,
        latestVersionId: null,
        fileSize: null,
        lastError: null,
        versions: [],
        scheduledUpdates: false,
        updateInterval: 24
      };
      initializedCount++;
    }
  });

  if (initializedCount > 0) {
    console.log(`Initialized backup structures for ${initializedCount} repositories`);
  } else {
    console.log('All repositories already have backup structures');
  }

  return initializedCount;

}

// Helper to generate a unique slug for local lists
const generateSlug = (name) => {
  let slug = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
  // Ensure slug is unique in the local DB
  let originalSlug = slug;
  let counter = 1;
  while (db.lists.some(l => l.id === slug)) {
    slug = `${originalSlug}-${counter}`;
    counter++;
  }
  return slug;
};

// Helper to add a delay between API calls
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// --- AI Provider System ---

// Base class for AI providers
class AIProvider {
  constructor(name, apiKey) {
    this.name = name;
    this.apiKey = apiKey;
    this.model = null;
  }

  // Send a raw prompt to the model and return its text response.
  //   opts.json    -> ask for a JSON answer (provider-specific mechanism)
  //   opts.schema  -> strict response schema (Gemini only)
  //   opts.maxTokens -> cap on response size
  async complete(prompt, opts = {}) {
    throw new Error('complete must be implemented by subclass');
  }

  // Shared tagging entry point: prompt + complete() + tolerant JSON parse
  async generateTags(repo) {
    try {
      const rawText = await this.complete(buildTagPrompt(repo), {
        json: true,
        schema: TAGS_RESPONSE_SCHEMA,
        maxTokens: 1000
      });
      return { tags: parseTagsResponse(rawText), error: null };
    } catch (error) {
      console.error(`Error with ${this.name} provider for repo:`, repo.full_name, error.message || error);
      return { tags: [repo.language || "tagging-error"], error: error };
    }
  }
}

// The prompt every provider receives for per-repo tagging
function buildTagPrompt(repo) {
  return `Analyze the following GitHub repository information and generate up to 8 relevant, concise, technical keywords as tags.
      - Repository Name: ${repo.full_name}
      - Primary Language: ${repo.language}
      - Description: ${repo.description}

      Return only a JSON object with a "tags" array of strings. Example: {"tags": ["react", "state-management", "frontend", "library", "redux", "flux", "javascript", "ui"]}`;
}

// Strict schema for Gemini tagging responses
const TAGS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: { tags: { type: Type.ARRAY, items: { type: Type.STRING } } }
};

// Tolerant parser: strips markdown fences and any prose around the JSON
function parseTagsResponse(rawText) {
  let jsonText = (rawText || '').trim();
  if (!jsonText) throw new Error('Model returned an empty response');
  if (jsonText.includes('```')) {
    jsonText = jsonText.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
  }
  const match = jsonText.match(/\{[\s\S]*\}/);
  const result = JSON.parse(match ? match[0] : jsonText);
  if (!Array.isArray(result.tags)) throw new Error('Response JSON has no "tags" array');
  return result.tags;
}

// Google Gemini Provider
class GeminiProvider extends AIProvider {
  constructor(apiKey, model) {
    super('gemini', apiKey);
    // apiVersion: @google/genai 3.x defaults to the v1 API, where the model
    // names this app ships (gemini-flash-latest, ...) are not resolvable and
    // the key was validated against v1beta. Pin it so upgrades stay inert.
    this.ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
    this.model = model || 'gemini-flash-latest';
  }

  async complete(prompt, opts = {}) {
    const config = {};
    if (opts.json) config.responseMimeType = 'application/json';
    if (opts.schema) config.responseSchema = opts.schema;
    if (opts.maxTokens) config.maxOutputTokens = opts.maxTokens;

    const response = await this.ai.models.generateContent({
      model: this.model,
      contents: prompt,
      config
    });
    return (response.text || '').trim();
  }
}

// OpenAI Provider
class OpenAIProvider extends AIProvider {
  constructor(apiKey, model) {
    super('openai', apiKey);
    this.client = new OpenAI({ apiKey });
    this.model = model || 'gpt-4';
  }

  async complete(prompt, opts = {}) {
    const params = {
      model: this.model,
      messages: [{ role: "user", content: prompt }]
    };
    if (opts.json) params.response_format = { type: 'json_object' };
    if (opts.maxTokens) params.max_tokens = opts.maxTokens;

    const response = await this.client.chat.completions.create(params);
    return (response.choices[0].message.content || '').trim();
  }
}

// Anthropic Claude Provider
class AnthropicProvider extends AIProvider {
  constructor(apiKey, model) {
    super('anthropic', apiKey);
    this.client = new Anthropic({ apiKey });
    this.model = model || 'claude-3-5-sonnet-20241022';
  }

  async complete(prompt, opts = {}) {
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: opts.maxTokens || 8000,
      messages: [{ role: "user", content: prompt }]
    });
    const textBlock = (response.content || []).find(b => b.type === 'text');
    return (textBlock ? textBlock.text : '').trim();
  }
}

// OpenRouter Provider
class OpenRouterProvider extends AIProvider {
  constructor(apiKey, model) {
    super('openrouter', apiKey);
    this.model = model || 'google/gemini-2.0-flash-lite-preview-02-05:free';
  }

  async complete(prompt, opts = {}) {
    const response = await axios.post(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        model: this.model,
        messages: [{ role: "user", content: prompt }]
      },
      {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'HTTP-Referer': 'https://starwise.app', // Required by OpenRouter
          'X-Title': 'StarWise'
        },
        timeout: 120000
      }
    );

    const content = response.data?.choices?.[0]?.message?.content;
    if (content == null) {
      throw new Error('OpenRouter API returned an empty response. The model may have blocked the request or failed.');
    }
    return content.trim();
  }
}

// NVIDIA Build API Provider (OpenAI-compatible)
class NvidiaProvider extends AIProvider {
  constructor(apiKey, model) {
    super('nvidia', apiKey);
    this.model = model || 'meta/llama-3.1-70b-instruct';
    this.client = new OpenAI({
      apiKey,
      baseURL: 'https://integrate.api.nvidia.com/v1'
    });
  }

  async complete(prompt, opts = {}) {
    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.2,
      max_tokens: opts.maxTokens || 512
    });
    return (response.choices[0].message.content || '').trim();
  }
}

// DeepSeek Provider (OpenAI-compatible)
class DeepseekProvider extends AIProvider {
  constructor(apiKey, model) {
    super('deepseek', apiKey);
    this.model = model || 'deepseek-flash';
    this.client = new OpenAI({
      apiKey,
      baseURL: 'https://api.deepseek.com'
    });
  }

  async complete(prompt, opts = {}) {
    const params = {
      model: this.model,
      messages: [{ role: "user", content: prompt }],
      // Thinking mode OFF: reasoning tokens consume the output budget first
      // and leave the answer empty. The documented body form
      // `thinking: {type: "disabled"}` is silently ignored by the API -
      // `reasoning_effort: "none"` is the form that actually works.
      reasoning_effort: 'none'
    };
    if (opts.json) params.response_format = { type: 'json_object' };
    if (opts.maxTokens) params.max_tokens = opts.maxTokens;

    const response = await this.client.chat.completions.create(params);
    const message = response.choices[0].message;
    const content = (message.content || '').trim();
    if (!content) {
      throw new Error(message.reasoning_content
        ? 'model returned only reasoning and no answer (output budget spent on thinking)'
        : 'model returned an empty response');
    }
    return content;
  }
}

// Xiaomi MiMo Provider (OpenAI-compatible)
// Works with both billing modes: pay-as-you-go (sk- key, default base URL)
// and Token Plan (tp-/ttp- key + regional base URL via XIAOMI_API_URL,
// e.g. https://token-plan-ams.xiaomimimo.com/v1).
class XiaomiProvider extends AIProvider {
  constructor(apiKey, model) {
    super('xiaomi', apiKey);
    this.model = model || 'mimo-v2.6-flash';
    this.client = new OpenAI({
      apiKey,
      baseURL: process.env.XIAOMI_API_URL || 'https://api.xiaomimimo.com/v1'
    });
  }

  async complete(prompt, opts = {}) {
    const params = {
      model: this.model,
      messages: [{ role: "user", content: prompt }],
      // MiMo counts thinking tokens against the output budget, which can
      // truncate JSON answers - keep thinking off for structured prompts.
      extra_body: { thinking: { type: 'disabled' } }
    };
    if (opts.json) params.response_format = { type: 'json_object' };
    if (opts.maxTokens) params.max_completion_tokens = opts.maxTokens;

    const response = await this.client.chat.completions.create(params);
    const message = response.choices[0].message;
    const content = (message.content || '').trim();
    if (!content) {
      throw new Error(message.reasoning_content
        ? 'model returned only reasoning and no answer (output budget spent on thinking)'
        : 'model returned an empty response');
    }
    return content;
  }
}

// LM Studio Provider (local OpenAI-compatible server)
// LM Studio serves local models at http://localhost:1234/v1 by default and
// needs no API key. LMSTUDIO_BASE_URL / LMSTUDIO_API_KEY override for custom
// setups (in Docker use http://host.docker.internal:1234/v1).
function lmstudioBaseURL() {
  return process.env.LMSTUDIO_BASE_URL || 'http://localhost:1234/v1';
}

class LmstudioProvider extends AIProvider {
  constructor(model) {
    super('lmstudio', process.env.LMSTUDIO_API_KEY || 'lm-studio');
    this.model = model || null;
    this.client = new OpenAI({
      apiKey: this.apiKey,
      baseURL: lmstudioBaseURL(),
      timeout: 240000 // local inference can be slow, but must never hang the tag loop
    });
  }

  async complete(prompt, opts = {}) {
    if (!this.model) {
      // No model picked: prefer an instruction-tuned model - some loaded
      // checkpoints (draft/MTP models, niche finetunes) don't follow the
      // tagging prompt and return empty or unusable answers.
      const list = await this.client.models.list();
      const ids = (list.data || []).map(m => m.id).filter(Boolean);
      if (!ids.length) throw new Error('LM Studio has no models loaded');
      this.model = ids.find(id => /instruct|chat/i.test(id)) || ids[0];
    }

    const params = {
      model: this.model,
      messages: [{ role: "user", content: prompt }]
    };
    // response_format is deliberately not sent: local models vary in JSON
    // mode support, and the prompt + tolerant parser already handle JSON.
    // max_tokens is also deliberately not sent: thinking models (gpt-oss,
    // qwen3...) spend the output budget on their reasoning first, which
    // truncates or empties the actual JSON answer. Output size is bounded
    // by the model's own default instead.

    const response = await this.client.chat.completions.create(params);
    return (response.choices[0].message.content || '').trim();
  }
}

// Is the LM Studio local server up? (drives the provider's status chip)
let lmstudioProbeCache = { at: 0, ok: false };
async function probeLmstudio({ ttlMs = 30000 } = {}) {
  if (Date.now() - lmstudioProbeCache.at < ttlMs) return lmstudioProbeCache.ok;
  let ok = false;
  try {
    await axios.get(`${lmstudioBaseURL()}/models`, { timeout: 2500 });
    ok = true;
  } catch (e) { /* not running */ }
  lmstudioProbeCache = { at: Date.now(), ok };
  return ok;
}

// ---------------------------------------------------------------------------
// OpenCode CLI Provider
// Uses the locally installed `opencode` binary instead of an API key: it
// authenticates with whatever providers the user configured in opencode
// itself (`opencode providers` / auth.json).
// ---------------------------------------------------------------------------

// Env vars injected by wrappers (e.g. OpenChamber's managed config) break the
// standalone CLI ("Unrecognized key: plugins"), so strip them and let
// opencode load the user's own config from ~/.config/opencode.
const OPENCODE_INJECTED_ENV = [
  'OPENCODE', 'OPENCODE_CONFIG', 'OPENCODE_SESSION_ID',
  'OPENCODE_TERMINAL', 'OPENCHAMBER_OPENCODE_CWD'
];

function opencodeCleanEnv() {
  const env = { ...process.env };
  OPENCODE_INJECTED_ENV.forEach(k => delete env[k]);
  return env;
}

// Resolve how to launch opencode. Prefers spawning the real .exe directly:
// no cmd.exe involved means no 8191-char command limit (AI-Organize prompts
// reach ~13 KB) and no shell interpretation of repo descriptions embedded in
// prompts. Falls back to the npm shim through cmd.exe if needed.
let opencodeInvocationCache = null; // { file, shell } | 'not-found' | null
function resolveOpencodeInvocation() {
  if (opencodeInvocationCache !== null) {
    return opencodeInvocationCache === 'not-found' ? null : opencodeInvocationCache;
  }

  const isWin = process.platform === 'win32';
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);

  for (const dir of pathDirs) {
    // Direct binary (winget/scoop/manual installs, or a bare .exe on PATH)
    const exe = path.join(dir, isWin ? 'opencode.exe' : 'opencode');
    if (existsSync(exe)) {
      opencodeInvocationCache = { file: exe, shell: false };
      return opencodeInvocationCache;
    }
    // npm global shim layout: <npm-root>/opencode.cmd wraps
    // <npm-root>/node_modules/opencode-ai/bin/opencode.exe
    if (isWin) {
      const shim = ['opencode.cmd', 'opencode.ps1']
        .map(name => path.join(dir, name))
        .find(existsSync);
      if (shim) {
        const npmExe = path.join(dir, 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
        if (existsSync(npmExe)) {
          opencodeInvocationCache = { file: npmExe, shell: false };
          return opencodeInvocationCache;
        }
        opencodeInvocationCache = { file: shim, shell: true };
        return opencodeInvocationCache;
      }
    }
  }
  opencodeInvocationCache = 'not-found';
  return null;
}

let opencodeVersionCache = null; // { checkedAt, installed, version } | null

// Reset cached detection (used after installs and by tests)
function resetOpencodeDetection() {
  opencodeInvocationCache = null;
  opencodeVersionCache = null;
}

// Is the opencode CLI installed and runnable? Cached for a few minutes so the
// settings dialog does not spawn a process on every open.
async function detectOpencode({ ttlMs = 5 * 60 * 1000 } = {}) {
  if (opencodeVersionCache && Date.now() - opencodeVersionCache.checkedAt < ttlMs) {
    return opencodeVersionCache;
  }
  const invocation = resolveOpencodeInvocation();
  if (!invocation) {
    opencodeVersionCache = { checkedAt: Date.now(), installed: false, version: null };
    return opencodeVersionCache;
  }
  try {
    const { stdout } = await runOpencodeProcess(invocation, ['--version'], { timeoutMs: 8000 });
    const version = (stdout || '').trim().split(/\r?\n/)[0] || null;
    opencodeVersionCache = { checkedAt: Date.now(), installed: true, version };
  } catch (error) {
    opencodeVersionCache = { checkedAt: Date.now(), installed: false, version: null, error: error.message };
  }
  return opencodeVersionCache;
}

// Spawn opencode with args. stdin is explicitly closed so the CLI can never
// block waiting for input; injected wrapper env vars are stripped.
function runOpencodeProcess(invocation, args, { timeoutMs = 90000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(invocation.file, args, {
      shell: invocation.shell,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: opencodeCleanEnv()
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch (e) { /* already gone */ }
      reject(new Error(`opencode timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('error', err => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        const detail = (stderr || stdout).trim().slice(0, 400) || 'no output';
        reject(new Error(`opencode exited with code ${code}: ${detail}`));
      }
    });
  });
}

// Extract the assistant's final text from `opencode run --format json`.
// Handles NDJSON event streams, a single JSON document, or plain text.
function extractOpencodeText(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';

  let collected = '';
  let opencodeError = null;
  const absorb = (text) => {
    if (!text) return;
    // Streams may resend the accumulated text or send deltas: when what we
    // hold is a prefix of the incoming text, the incoming text is complete.
    if (collected && text.startsWith(collected)) { collected = text; return; }
    collected += text;
  };

  const walk = (node) => {
    if (node == null) return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (typeof node !== 'object') return;
    if (node.type === 'error' && node.error) {
      opencodeError = node.error.data?.message || node.error.message || JSON.stringify(node.error);
    }
    if (typeof node.text === 'string' &&
        (node.type === 'text' || node.type === 'text_delta' || node.part?.type === 'text' || !node.type)) {
      absorb(node.text);
    }
    if (typeof node.content === 'string' && node.role === 'assistant') absorb(node.content);
    for (const value of Object.values(node)) walk(value);
  };

  // NDJSON event stream?
  const lines = trimmed.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  let jsonLines = 0;
  for (const line of lines) {
    try {
      walk(JSON.parse(line));
      jsonLines++;
    } catch (e) { /* not a JSON line */ }
  }
  if (jsonLines > 0) {
    if (collected) return collected.trim();
    if (opencodeError) throw new Error(`opencode error: ${opencodeError}`);
    const sample = lines.slice(-3).join(' | ').slice(0, 400);
    throw new Error(`opencode produced no assistant text. Last events: ${sample}`);
  }

  // Single pretty-printed JSON document?
  try {
    walk(JSON.parse(trimmed));
    if (collected) return collected.trim();
  } catch (e) { /* plain text */ }

  // Plain text (default format): strip markdown fences
  return trimmed.replace(/^```(?:json)?\n?/i, '').replace(/\n?```$/i, '').trim();
}

// OpenCode CLI Provider - no API key required
class OpencodeProvider extends AIProvider {
  constructor(model) {
    super('opencode', null);
    this.model = model || null; // null -> opencode's own configured default model
  }

  async complete(prompt, opts = {}) {
    const invocation = resolveOpencodeInvocation();
    if (!invocation) {
      throw new Error('opencode CLI not found on PATH. Install it with: npm install -g opencode-ai');
    }

    const args = ['run', '--format', 'json'];
    if (this.model) args.push('-m', this.model);

    // Isolated working directory so the CLI never touches the StarWise project
    const workDir = path.join(os.tmpdir(), 'starwise-opencode');
    mkdirSync(workDir, { recursive: true });
    args.push('--dir', workDir);

    // Prompt as a single argv entry; newlines flattened so it stays one line
    args.push(prompt.replace(/\s*\n\s*/g, ' '));

    // Slow providers can exceed 90s (cold starts, queues) - tunable via
    // OPENCODE_TIMEOUT_MS, but always bounded so a dead model cannot hang
    // a bulk tagging run forever.
    const timeoutMs = parseInt(process.env.OPENCODE_TIMEOUT_MS || '150000', 10) || 150000;
    const { stdout, stderr } = await runOpencodeProcess(invocation, args, { timeoutMs });
    const text = extractOpencodeText(stdout);
    if (!text) {
      throw new Error(`opencode returned no text${stderr ? `: ${stderr.trim().slice(0, 300)}` : ''}`);
    }
    return text;
  }
}

function createAIProvider(providerName, model) {
  // OpenCode needs no API key - it drives the locally installed CLI
  if (providerName === 'opencode') {
    return new OpencodeProvider(model);
  }

  // LM Studio serves local models without an API key
  if (providerName === 'lmstudio') {
    return new LmstudioProvider(model);
  }

  const apiKeys = {
    gemini: process.env.API_KEY,
    openai: process.env.OPENAI_API_KEY,
    anthropic: process.env.ANTHROPIC_API_KEY,
    openrouter: process.env.OPENROUTER_API_KEY,
    nvidia: process.env.NVIDIA_API_KEY,
    deepseek: process.env.DEEPSEEK_API_KEY,
    xiaomi: process.env.XIAOMI_API_KEY
  };

  const apiKey = apiKeys[providerName];
  if (!apiKey) {
    throw new Error(`API key for ${providerName} not found`);
  }

  switch (providerName) {
    case 'gemini':
      return new GeminiProvider(apiKey, model);
    case 'openai':
      return new OpenAIProvider(apiKey, model);
    case 'anthropic':
      return new AnthropicProvider(apiKey, model);
    case 'openrouter':
      return new OpenRouterProvider(apiKey, model);
    case 'nvidia':
      return new NvidiaProvider(apiKey, model);
    case 'deepseek':
      return new DeepseekProvider(apiKey, model);
    case 'xiaomi':
      return new XiaomiProvider(apiKey, model);
    default:
      throw new Error(`Unknown provider: ${providerName}`);
  }
}

// Default model per provider (used when the user has not picked one)
const PROVIDER_DEFAULTS = {
  gemini: 'gemini-flash-latest',
  openai: 'gpt-4',
  anthropic: 'claude-3-5-sonnet-20241022',
  openrouter: 'google/gemini-2.0-flash-lite-preview-02-05:free',
  nvidia: 'meta/llama-3.1-70b-instruct',
  deepseek: 'deepseek-flash',
  xiaomi: 'mimo-v2.6-flash',
  lmstudio: null, // null -> use the first model LM Studio serves
  opencode: null // null -> opencode's own configured default model
};

// Resolve the model for a provider from the per-provider map
// (settings.aiModels). The legacy single settings.aiModel is intentionally
// NOT used as a fallback: it can hold a different provider's model id.
function resolveModel(providerName) {
  const settings = db.settings || {};
  const fromMap = settings.aiModels ? settings.aiModels[providerName] : undefined;
  if (fromMap !== undefined && fromMap !== null && fromMap !== '') return fromMap;
  if (providerName === 'openrouter' && process.env.OPENROUTER_MODEL) {
    return process.env.OPENROUTER_MODEL;
  }
  return PROVIDER_DEFAULTS[providerName] ?? null;
}

// Scheduling system for automatic backup updates
let scheduledTasks = new Map(); // Track scheduled tasks per repo

async function scheduleBackupUpdate(repo, token, intervalHours = 24) {
  const repoId = repo.id;
  const repoName = repo.full_name;

  // Clear existing schedule for this repo
  if (scheduledTasks.has(repoId)) {
    clearTimeout(scheduledTasks.get(repoId));
  }

  const scheduleNextUpdate = async () => {
    try {
      console.log(`Checking for updates for ${repoName}...`);

      // Check if repo has been updated on GitHub
      const githubApi = axios.create({
        baseURL: 'https://api.github.com',
        headers: {
          'Authorization': 'token ' + token,
          'X-GitHub-Api-Version': '2022-11-28'
        }
      });

      const response = await githubApi.get(`/repos/${repoName}`);
      const latestUpdate = new Date(response.data.pushed_at);

      // Check if we need to create a new backup
      const lastBackupTime = repo.backup.lastBackup ? new Date(repo.backup.lastBackup) : new Date(0);

      if (latestUpdate > lastBackupTime) {
        console.log(`New version detected for ${repoName}, creating backup...`);

        // Update backup status to in_progress
        repo.backup.status = 'in_progress';
        await saveDb();

        // Create new backup
        const backupInfo = await createRepoBackup(repo, token);

        // Clean up old backups (keep only last 3)
        await cleanupOldBackups(repoName.replace('/', '-'));

        // Update repository backup metadata
        const newVersion = {
          versionId: backupInfo.timestamp,
          filename: backupInfo.filename,
          path: backupInfo.path,
          size: backupInfo.size,
          createdAt: backupInfo.timestamp,
          metadataPath: backupInfo.metadataPath,
          fileSize: `${(backupInfo.size / 1024 / 1024).toFixed(1)} MB`
        };

        // Add to versions array (keep only last 3)
        if (!repo.backup.versions) {
          repo.backup.versions = [];
        }
        repo.backup.versions.unshift(newVersion);

        // Keep only last 3 versions
        if (repo.backup.versions.length > 3) {
          repo.backup.versions = repo.backup.versions.slice(0, 3);
        }

        repo.backup = {
          status: 'success',
          lastBackup: backupInfo.timestamp,
          backupCount: (repo.backup.backupCount || 0) + 1,
          latestBackupPath: backupInfo.path,
          latestVersionId: backupInfo.timestamp,
          versions: repo.backup.versions,
          fileSize: `${(backupInfo.size / 1024 / 1024).toFixed(1)} MB`
        };

        await saveDb();
        console.log(`Auto-backup completed for ${repoName}`);
      } else {
        console.log(`No updates found for ${repoName}`);
      }

    } catch (error) {
      console.error(`Error in scheduled backup for ${repoName}:`, error);
    }

    // Schedule next check
    const nextUpdate = setTimeout(scheduleNextUpdate, intervalHours * 60 * 60 * 1000);
    scheduledTasks.set(repoId, nextUpdate);
  };

  // Start the first scheduled update
  const firstUpdate = setTimeout(scheduleNextUpdate, 5000); // Start after 5 seconds
  scheduledTasks.set(repoId, firstUpdate);

  console.log(`Scheduled automatic backup updates for ${repoName} every ${intervalHours} hours`);
}

function restartScheduledBackups(token) {
  if (!token) return;

  let count = 0;
  db.starredRepos.forEach(repo => {
    if (repo.backup && repo.backup.scheduledUpdates) {
      // Only start if not already running
      if (!scheduledTasks.has(repo.id)) {
        scheduleBackupUpdate(repo, token, repo.backup.updateInterval || 24);
        count++;
      }
    }
  });
  if (count > 0) {
    console.log(`Restarted ${count} scheduled backup tasks.`);
  }
}

function stopScheduledBackup(repoId) {
  if (scheduledTasks.has(repoId)) {
    clearTimeout(scheduledTasks.get(repoId));
    scheduledTasks.delete(repoId);
    console.log(`Stopped scheduled backup for repo ${repoId}`);
  }
}

// Backup utility functions
// The legacy path is only usable when it is writable: with a read-only root
// filesystem and no backup mount, creating it fails and the app cannot boot.
// See backend/backup-dir.js for the fallback rules.
const backupDir = require('./backup-dir').resolveBackupDir(
  path.join(__dirname, '../backup'),
  path.dirname(dbPath)
);
const dbBackupDir = path.join(backupDir, '_db_backups');

// Ensure base directories exist
if (!existsSync(dbBackupDir)) mkdirSync(dbBackupDir, { recursive: true });
console.log(`[backup] directory: ${backupDir}`);

// --- System (DB) Backup Automation ---
async function runAutoDbBackup() {
  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `db-auto-${timestamp}.db`;
    const destPath = path.join(dbBackupDir, filename);
    
    // Save current DB (consistent online snapshot via VACUUM INTO)
    store.backupTo(destPath);
    console.log(`[System] Automatic DB backup created: ${filename}`);
    
    // Cleanup old auto-backups (Keep only last 3)
    const files = await fs.readdir(dbBackupDir);
    const autoBackups = files
      .filter(f => f.startsWith('db-auto-'))
      .sort()
      .reverse();
      
    if (autoBackups.length > 3) {
      const toDelete = autoBackups.slice(3);
      for (const file of toDelete) {
        await fs.unlink(path.join(dbBackupDir, file));
        console.log(`[System] Deleted old auto-backup: ${file}`);
      }
    }
  } catch (error) {
    console.error('[System] Failed to run auto DB backup:', error);
  }
}

// Start the daily backup loop
function startAutoDbBackupTimer() {
  const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
  
  // Run once on startup (optional, let's wait 1 minute to not slow down boot)
  setTimeout(runAutoDbBackup, 60000);
  
  // Then run every 24 hours
  setInterval(runAutoDbBackup, TWENTY_FOUR_HOURS);
  console.log('[System] Daily automatic DB backups enabled.');
}

async function ensureBackupDir(repoName) {
  const repoBackupDir = path.join(backupDir, repoName);
  if (!existsSync(repoBackupDir)) {
    mkdirSync(repoBackupDir, { recursive: true });
  }
  return repoBackupDir;
}

async function cleanupOldBackups(repoName) {
  const repoBackupDir = path.join(backupDir, repoName);
  if (!existsSync(repoBackupDir)) return;

  try {
    const files = await fs.readdir(repoBackupDir);
    const zipFiles = files.filter(file => file.endsWith('.zip')).sort().reverse(); // Most recent first

    // Keep only the last 3 backups
    if (zipFiles.length > 3) {
      const filesToDelete = zipFiles.slice(3); // Delete everything after the first 3 (most recent)
      for (const file of filesToDelete) {
        const filePath = path.join(repoBackupDir, file);
        await fs.unlink(filePath);
        console.log(`Deleted old backup: ${file}`);

        // Also delete corresponding metadata file
        const metadataFile = file.replace('.zip', '.json').replace('backup-', 'metadata-');
        const metadataPath = path.join(repoBackupDir, metadataFile);
        if (existsSync(metadataPath)) {
          await fs.unlink(metadataPath);
          console.log(`Deleted old metadata: ${metadataFile}`);
        }
      }
    }
  } catch (error) {
    console.error('Error cleaning up old backups:', error);
  }
}

async function getRepoBackups(repoName) {
  const repoBackupDir = path.join(backupDir, repoName);
  if (!existsSync(repoBackupDir)) return [];

  try {
    const files = await fs.readdir(repoBackupDir);
    const zipFiles = files.filter(file => file.endsWith('.zip')).sort().reverse(); // Most recent first

    const backups = [];
    for (const zipFile of zipFiles) {
      const zipPath = path.join(repoBackupDir, zipFile);
      const stats = await fs.stat(zipPath);

      // Find corresponding metadata file
      const metadataFile = zipFile.replace('.zip', '.json').replace('backup-', 'metadata-');
      const metadataPath = path.join(repoBackupDir, metadataFile);

      let metadata = null;
      if (existsSync(metadataPath)) {
        try {
          const metadataContent = await fs.readFile(metadataPath, 'utf8');
          metadata = JSON.parse(metadataContent);
        } catch (e) {
          console.warn(`Could not read metadata file ${metadataFile}`);
        }
      }

      backups.push({
        filename: zipFile,
        path: zipPath,
        size: stats.size,
        createdAt: stats.birthtime,
        metadata: metadata
      });
    }

    return backups;
  } catch (error) {
    console.error('Error getting repo backups:', error);
    return [];
  }
}

async function createRepoBackup(repo, token) {
  const repoName = repo.full_name.replace('/', '-');
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

  // GitHub API client for JSON responses
  const headers = {
    'X-GitHub-Api-Version': '2022-11-28',
    'Accept': 'application/vnd.github.v3+json'
  };
  if (token) {
    headers['Authorization'] = 'token ' + token;
  }

  const githubApi = axios.create({
    baseURL: 'https://api.github.com',
    headers: headers
  });

  // --- Fetch latest release tag from GitHub ---
  let releaseTag = null;
  try {
    const releaseResponse = await githubApi.get(`/repos/${repo.full_name}/releases/latest`);
    if (releaseResponse.data && releaseResponse.data.tag_name) {
      releaseTag = releaseResponse.data.tag_name.replace(/[^a-zA-Z0-9.-]/g, '_'); // Sanitize tag
      console.log(`Found latest release tag for ${repo.full_name}: ${releaseTag}`);
    }
  } catch (error) {
    // A 404 is common for repos without releases, so we don't log it as a scary error
    if (error.response && error.response.status === 404) {
      console.log(`No GitHub release found for ${repo.full_name}. Falling back to version count.`);
    } else {
      console.warn(`Could not fetch latest release for ${repo.full_name}. Will use backup count. Error: ${error.message}`);
    }
  }

  // --- Duplicate Check: Prevent redownloading same tag OR same content if no tag ---
  if (repo.backup && Array.isArray(repo.backup.versions)) {
    // 1. Tag-based check (Existing Logic)
    if (releaseTag) {
      const isDuplicateTag = repo.backup.versions.some(v =>
        (v.metadata && v.metadata.releaseTag === releaseTag) ||
        (v.filename && v.filename.includes(`tag-${releaseTag}-`))
      );

      if (isDuplicateTag) {
        console.log(`Skipping backup for ${repo.full_name}: Backup for tag ${releaseTag} already exists.`);
        return { skipped: true, reason: 'duplicate', backup: repo.backup };
      }
    }
    // 2. Date-based check (For repos without tags or fallback logic)
    else if (repo.updated_at && repo.backup.lastBackup) {
      const lastBackupTime = new Date(repo.backup.lastBackup).getTime();
      const lastPushTime = new Date(repo.updated_at).getTime();

      // If repo hasn't been pushed to since the last backup was created, skip.
      // We add a small buffer (e.g. 1 min) to account for clock skew/processing time.
      if (lastPushTime < lastBackupTime) {
        console.log(`Skipping backup for ${repo.full_name}: No new commits since last backup (${repo.updated_at}).`);
        return { skipped: true, reason: 'no_changes', backup: repo.backup };
      }
    }
  }
  // --- End Duplicate Check ---
  // --- End fetch ---

  const versionIdentifier = releaseTag ? `tag-${releaseTag}` : `v${(repo.backup.backupCount || 0) + 1}`;
  const backupFileName = `backup-${versionIdentifier}-${timestamp}.zip`;
  const repoBackupDir = await ensureBackupDir(repoName);
  const backupPath = path.join(repoBackupDir, backupFileName);

  console.log(`Creating backup for ${repo.full_name} at ${backupPath}`);

  return new Promise(async (resolve, reject) => {
    try {
      // Download repository as zip from GitHub
      console.log(`Downloading repository archive for ${repo.full_name}...`);
      let archiveResponse;
      try {
        // Use the same githubApi instance but override responseType for this specific call
        archiveResponse = await githubApi.get(`/repos/${repo.full_name}/zipball`, {
          responseType: 'arraybuffer'
        });
      } catch (apiError) {
        console.error(`GitHub API error for ${repo.full_name}:`, apiError.response?.status, apiError.response?.data?.message || apiError.message);

        // Handle specific GitHub API errors
        if (apiError.response?.status === 404) {
          throw new Error(`Repository '${repo.full_name}' not found or not accessible. It might be private or deleted.`);
        } else if (apiError.response?.status === 403) {
          throw new Error(`Access denied to repository '${repo.full_name}' (403). Check if it's private and your token works, or if you hit GitHub Rate Limits.`);
        } else if (apiError.response?.status === 422) {
          throw new Error(`Repository '${repo.full_name}' cannot be downloaded. It might be empty or have download restrictions.`);
        } else {
          throw new Error(`Failed to download repository: ${apiError.response?.data?.message || apiError.message}`);
        }
      }

      // Create write stream for the downloaded zip file
      const output = createWriteStream(backupPath);

      output.on('error', (err) => {
        console.error('Output stream error:', err);
        reject(err);
      });

      output.on('close', async () => {
        try {
          const stats = await fs.stat(backupPath);
          console.log(`Backup created: ${backupFileName} (${stats.size} bytes)`);

          // Create metadata file alongside the zip
          const metadata = {
            repoName: repo.full_name,
            repoId: repo.id,
            description: repo.description,
            language: repo.language,
            stars: repo.stargazers_count,
            forks: repo.forks_count,
            url: repo.html_url,
            owner: repo.owner.login,
            backupDate: new Date().toISOString(),
            backupVersion: '2.0',
            releaseTag: releaseTag, // Add the release tag to metadata
            fileSize: stats.size,
            originalZipName: backupFileName,
            downloadUrl: `https://api.github.com/repos/${repo.full_name}/zipball`
          };

          const metadataPath = path.join(repoBackupDir, `metadata-${timestamp}.json`);
          await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf8');

          resolve({
            path: backupPath,
            filename: backupFileName,
            size: stats.size,
            timestamp: new Date().toISOString(),
            metadataPath: metadataPath
          });

        } catch (statError) {
          console.error('Error getting file stats:', statError);
          reject(statError);
        }
      });

      // Write the downloaded zip data to file
      output.write(archiveResponse.data);
      output.end();

    } catch (error) {
      console.error('Error creating backup:', error);

      // Ensure backup status is reset to error state
      try {
        repo.backup.status = 'error';
        repo.backup.lastError = error.message;
        await saveDb();
      } catch (dbError) {
        console.error('Error updating backup status:', dbError);
      }

      reject(error);
    }
  });
}


// Middleware

// Behind a reverse proxy (nginx / Cloudflare) set TRUST_PROXY=1 so Express
// trusts X-Forwarded-* headers - without it `secure: 'auto'` can never see an
// HTTPS request and the cookie would stay insecure.
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

// Security headers. The CSP is spelled out instead of taking helmet's defaults
// for two reasons: the SPA loads GitHub avatars and Google Fonts (which the
// defaults block), and helmet's default `upgrade-insecure-requests` would turn
// every request into HTTPS and break a plain-HTTP LAN deployment like
// http://192.168.1.30:4053.
app.use(require('helmet')({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      'default-src': ["'self'"],
      'base-uri': ["'self'"],
      'object-src': ["'none'"],
      'script-src': ["'self'"],
      // 'unsafe-inline' is required by MUI/Emotion, which injects <style> tags.
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:', 'https://avatars.githubusercontent.com',
        'https://github.com', 'https://raw.githubusercontent.com', 'https://*.githubusercontent.com'],
      'connect-src': ["'self'", 'https://api.github.com'],
      'frame-ancestors': ["'none'"],
      'form-action': ["'self'"],
    },
  },
  // COEP would force every cross-origin image through CORS/CORP and break
  // avatar rendering for no benefit here.
  crossOriginEmbedderPolicy: false,
}));

// CORS: only the origins that actually run the UI get CORS headers. Anything
// else receives none, so a hostile page cannot read API responses even when
// the victim's session cookie is attached (cookies alone are not enough -
// but this removes the last leg of that attack).
const corsOrigins = new Set(
  [
    'http://localhost:5173',   // Vite dev server
    'http://127.0.0.1:5173',
    process.env.FRONTEND_URL,  // explicit override, if configured
  ].filter(Boolean)
);
app.use(cors({
  origin(origin, callback) {
    // No Origin header: same-origin fetch, curl, or a top-level navigation
    // (including the GitHub OAuth callback).
    if (!origin) return callback(null, true);
    callback(null, corsOrigins.has(origin));
  },
  credentials: true,
}));
app.use(express.json());

// Rate limit /api - 300 requests per minute per IP by default. Counted before
// the session middleware, so a flood cannot make us allocate sessions either.
// RATE_LIMIT_MAX overrides the ceiling; RATE_LIMIT_ENABLED=0 disables it.
const { rateLimit } = require('express-rate-limit');
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: () => Number(process.env.RATE_LIMIT_MAX || 300),
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.RATE_LIMIT_ENABLED === '0',
  handler: (req, res, next, options) =>
    res.status(options.statusCode).json({ error: 'Too many requests, slow down.' }),
});
app.use('/api', apiLimiter);

// Sessions persist in <data dir>/sessions.db instead of express-session's
// default MemoryStore (its own warning: sessions are lost on every restart and
// the map grows forever - i.e. "log out on every deploy").
//
// The store is handed over through a getter: the test suite swaps
// express-session for a shim that ignores its options, so an eagerly built
// store would open a database file on every test run and load the real Store
// class that the shim replaced.
let sessionStore = null;
function getSessionStore() {
  if (!sessionStore) {
    const { SqliteSessionStore } = require('./session-store');
    sessionStore = new SqliteSessionStore({
      path: path.join(path.dirname(dbPath), 'sessions.db'),
    });
  }
  return sessionStore;
}

const sessionOptions = {
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    // Not readable from JS, so an XSS payload cannot exfiltrate it.
    httpOnly: true,
    // Blocks cross-site state changes (CSRF) while still allowing the GitHub
    // OAuth callback, which arrives as a top-level GET navigation.
    sameSite: 'lax',
    // Becomes Secure automatically once the request is HTTPS.
    secure: 'auto',
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
  },
};
Object.defineProperty(sessionOptions, 'store', { enumerable: true, get: getSessionStore });
app.use(require('express-session')(sessionOptions));
app.use(passport.initialize());
app.use(passport.session());

// --- Global Request Logger (debug) ---
app.use((req, res, next) => {
  if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'DELETE') {
    console.log(`[REQ] ${req.method} ${req.path}`);
  }
  next();
});

// --- Axios outgoing GitHub call interceptor (debug) ---
axios.interceptors.request.use((config) => {
  if (config.url && config.url.includes('gists')) {
    const fileKeys = config.data && config.data.files ? Object.keys(config.data.files) : [];
    console.log(`[GITHUB] ${config.method?.toUpperCase()} ${config.url} | files: [${fileKeys.join(', ')}]`);
    // Log full stack trace to find the caller
    console.trace('[GITHUB CALLER]');
  }
  return config;
});

// Passport GitHub OAuth Setup
passport.use(new GitHubStrategy({
  clientID: process.env.GITHUB_CLIENT_ID,
  clientSecret: process.env.GITHUB_CLIENT_SECRET,
  callbackURL: process.env.GITHUB_CALLBACK_URL || `http://localhost:${PORT}/auth/github/callback`
},
  function (accessToken, refreshToken, profile, done) {
    profile.accessToken = accessToken;
    return done(null, profile);
  }));

passport.serializeUser(function (user, done) {
  done(null, user);
});

// Report running app version for the frontend indicator
app.get('/api/app-version', (req, res) => {
  const version = process.env.APP_VERSION           // set by some deploy platforms
    || process.env.VITE_APP_VERSION                 // Dockerfile build arg
    || process.env.NPM_PACKAGE_VERSION              // npm lifecycle env
    || require('./package.json').version;           // package.json (always present)
  res.json({ version });
});
passport.deserializeUser(function (obj, done) {
  done(null, obj);
});

// Routes for OAuth
app.get('/auth/github', passport.authenticate('github', { scope: ['user:email', 'read:user', 'repo', 'write:repo', 'gist'] }));

app.get('/auth/github/callback', function (req, res, next) {
  passport.authenticate('github', function (err, user, info) {
    if (err) { return next(err); }

    const protocol = req.get('x-forwarded-proto') || req.protocol;
    const host = req.get('host');
    // Determine the correct frontend URL to redirect to after login
    // 1) Use explicit FRONTEND_URL if provided
    // 2) If backend is running on :4000 (dev), default to Vite dev server :5173
    // 3) Otherwise, use the same host (production / deployed)
    let frontendUrl = process.env.FRONTEND_URL;
    if (!frontendUrl) {
      if (host && host.includes(':4000')) {
        frontendUrl = 'http://localhost:5173';
      } else {
        frontendUrl = `${protocol}://${host}`;
      }
    }

    if (!user) {
      // Authentication failed - redirect to current host with error
      return res.redirect(`${frontendUrl}/?login=failed`);
    }

    // Session fixation defence: the pre-login session id (potentially chosen
    // by an attacker before the victim logged in) is discarded, and the
    // authenticated state is established on a brand new session.
    req.session.regenerate(function (regenErr) {
      if (regenErr) { return next(regenErr); }

      req.logIn(user, function (err) {
        if (err) { return next(err); }
        // Success - redirect to frontend
        return res.redirect(`${frontendUrl}/`);
      });
    });
  })(req, res, next);
});

app.get('/auth/logout', (req, res, next) => {
  req.logout(function (err) {
    if (err) { return next(err); }
    req.session.destroy(() => {
      res.clearCookie('connect.sid');
      res.json({ message: 'Logged out' });
    });
  });
});

// Middleware to ensure logged in
function ensureAuth(req, res, next) {
  if (req.isAuthenticated()) return next();
  res.status(401).json({ error: 'Unauthorized' });
}

// --- Scheduled Backups ---
const scheduledBackupTasks = new Map(); // repoId -> Interval
let initialBackupCheckComplete = false;

function startScheduledBackup(repoId, intervalHours, accessToken, runNow = false) {
  stopScheduledBackup(repoId);
  if (!intervalHours || intervalHours < 1) intervalHours = 24;
  console.log(`Scheduling backup for repo ${repoId} every ${intervalHours} hours.`);



  const intervalMs = intervalHours * 60 * 60 * 1000;

  const runBackupTask = async () => {
    console.log(`Running scheduled backup check for repo ${repoId}`);
    // Re-fetch repo from DB to get latest state
    const repo = db.starredRepos.find(r => r.id === repoId);

    if (!repo || !repo.backup || !repo.backup.scheduledUpdates) {
      console.log(`Scheduled backup for ${repoId} aborted: Repo not found or disabled.`);
      stopScheduledBackup(repoId);
      return;
    }

    // Prevent overlapping backups
    if (repo.backup.status === 'in_progress') {
      console.log(`Skipping backup for ${repoId}: Backup already in progress.`);
      return;
    }

    try {
      // Use the token passed during scheduling (from user session)
      const result = await createRepoBackup(repo, accessToken);

      // If skipped, we might want to log it but not treat as error
      if (result && result.skipped) {
        console.log(`Backup skipped for ${repo.full_name}: ${result.reason}`);
        // ensure status is reset to success so it doesn't get stuck in in_progress or error
        repo.backup.status = 'success';
        repo.backup.lastError = null;
        await saveDb();
      } else if (result) {
        // Success! Update DB
        const backupInfo = result;
        await cleanupOldBackups(repo.full_name.replace('/', '-'));

        const newVersion = {
          versionId: backupInfo.timestamp,
          filename: backupInfo.filename,
          path: backupInfo.path,
          size: backupInfo.size,
          createdAt: backupInfo.timestamp,
          metadataPath: backupInfo.metadataPath,
          fileSize: `${(backupInfo.size / 1024 / 1024).toFixed(1)} MB`
        };

        if (!repo.backup.versions) repo.backup.versions = [];
        repo.backup.versions.unshift(newVersion);
        if (repo.backup.versions.length > 3) repo.backup.versions = repo.backup.versions.slice(0, 3);

        repo.backup.status = 'success';
        repo.backup.lastBackup = backupInfo.timestamp;
        repo.backup.backupCount = (repo.backup.backupCount || 0) + 1;
        repo.backup.latestBackupPath = backupInfo.path;
        repo.backup.latestVersionId = backupInfo.timestamp;
        repo.backup.fileSize = `${(backupInfo.size / 1024 / 1024).toFixed(1)} MB`;
        repo.backup.lastError = null;

        await saveDb();
        console.log(`Scheduled backup completed for ${repo.full_name}`);
      }


    } catch (e) {
      console.error(`Scheduled backup failed for ${repoId}:`, e.message);
      if (repo && repo.backup) {
        repo.backup.status = 'error';
        repo.backup.lastError = 'Background backup failed: ' + e.message;
        await saveDb();
      }
    }
  };

  // Run immediately if requested (e.g. on server startup)
  if (runNow) {
    // Add a random small delay (0-10s) to avoid thundering herd if multiple start at once
    const jitter = Math.floor(Math.random() * 10000);
    setTimeout(() => {
      console.log(`executing immediate startup backup for ${repoId} with delay ${jitter}ms`);
      runBackupTask();
    }, jitter);
  }

  // Then schedule interval
  const task = setInterval(runBackupTask, intervalMs);

  scheduledBackupTasks.set(repoId, task);
}


function stopScheduledBackup(repoId) {
  const task = scheduledBackupTasks.get(repoId);
  if (task) {
    clearInterval(task);
    scheduledBackupTasks.delete(repoId);
    console.log(`Stopped scheduled backup for repo ${repoId}`);
  }
}

let historyUpdateTask = null;
let historyCheckIndex = 0;
let historyCheckCount = 0;

function startHistoryUpdateChecker(accessToken) {
  if (historyUpdateTask) clearInterval(historyUpdateTask);
  
  // Check one history item every 15 seconds
  historyUpdateTask = setInterval(async () => {
    if (!db.unstarHistory || db.unstarHistory.length === 0) return;
    
    if (historyCheckIndex >= db.unstarHistory.length) {
      historyCheckIndex = 0;
    }
    
    const item = db.unstarHistory[historyCheckIndex];
    historyCheckIndex++;
    historyCheckCount++;
    
    try {
      const githubApi = require('axios').create({
        baseURL: 'https://api.github.com',
        headers: { 'Authorization': 'token ' + accessToken }
      });
      const ghRes = await githubApi.get(`/repos/${item.full_name}`);
      const unstarDate = new Date(item.unstarred_at || item.unstarredAt);
      const ghUpdateDate = new Date(ghRes.data.pushed_at || ghRes.data.updated_at);
      
      item.current_gh = {
        updated_at: ghRes.data.pushed_at || ghRes.data.updated_at,
        stargazers_count: ghRes.data.stargazers_count,
        has_updates: ghUpdateDate.getTime() > (unstarDate.getTime() + 10000)
      };
      
      // Save to disk every 4 checks (approx 1 minute) to avoid hammering the disk
      if (historyCheckCount >= 4) {
        historyCheckCount = 0;
        await saveDb();
      }
    } catch (e) {
      // Silently fail, repo might be deleted or rate limit hit
    }
  }, 15000);
}

function restartScheduledBackups(accessToken) {
  console.log('Restarting scheduled backups...');
  
  // Also start background history checker
  startHistoryUpdateChecker(accessToken);

  // We do NOT clear existing tasks if strictly restarting, but here we want to ensure everything is using the fresh token.
  scheduledBackupTasks.forEach(task => clearInterval(task));
  scheduledBackupTasks.clear();

  if (!db.starredRepos) return;

  const shouldRunImmediate = !initialBackupCheckComplete;
  if (shouldRunImmediate) {
    console.log("Triggering ONE-TIME immediate backup check for all enabled repos...");
  }

  db.starredRepos.forEach((repo, index) => {
    // 1. Reset stuck "in_progress" states (server restart implies interruption)
    if (repo.backup && repo.backup.status === 'in_progress') {
      console.log(`Resetting stuck 'in_progress' status for ${repo.full_name}`);
      repo.backup.status = 'error';
      repo.backup.lastError = 'Backup interrupted by server restart';
    }

    // 2. Schedule
    if (repo.backup && repo.backup.scheduledUpdates) {
      // If immediate run is needed, we stagger it further here (though startScheduledBackup has jitter).
      // We pass runNow = shouldRunImmediate
      startScheduledBackup(repo.id, repo.backup.updateInterval || 24, accessToken, shouldRunImmediate);
    }
  });

  // Save DB if we reset any statuses (optimization: only save if needed, but safe to save once here)
  if (shouldRunImmediate) {
    saveDb().catch(e => console.error("Failed to save DB after status reset:", e));
  }

  initialBackupCheckComplete = true;
}

// --- Background AI Tag Generation ---

let tagGenerationState = {
  isRunning: false,
  progress: 0,
  total: 0,
  status: 'idle', // 'idle', 'running', 'paused', 'paused_rate_limit', 'complete', 'error'
  message: '',
  lastError: null
};

// The state object of the loop that currently owns tagGenerationState.
// Cancelling only flips flags; the old loop may still be awaiting an AI call.
// Before such a stale loop touches the database or progress it checks that it
// is still the active run. Without this, cancel + restart left two loops
// writing into the same counter ("202 of 187") and tagging repos twice.
let activeTagRun = null;

async function runTagGeneration() {
  const reposToProcess = db.starredRepos.filter(r => !r.aiTagsGenerated || (r.aiTags && r.aiTags.length <= 4));

  if (reposToProcess.length === 0) {
    tagGenerationState = { isRunning: false, progress: 0, total: 0, status: 'complete', message: 'All repositories are already tagged.' };
    activeTagRun = null;
    console.log('AI Tag Generation: All repositories are already tagged.');
    return;
  }

  const state = {
    isRunning: true,
    progress: 0,
    total: reposToProcess.length,
    status: 'running',
    message: `Processing ${reposToProcess.length} repositories...`
  };
  activeTagRun = state;
  tagGenerationState = state;
  const isActive = () => activeTagRun === state;

  console.log(`Starting background AI tag generation. Found ${reposToProcess.length} repos to process (untagged or thin tag sets).`);

  for (let i = 0; i < reposToProcess.length; i++) {
    if (!isActive()) return; // cancelled or superseded by a newer run
    const repo = reposToProcess[i];
    console.log(`Generating tags for ${repo.full_name}... (${state.progress + 1} of ${state.total})`);

    // Check pause/cancel state
    while (state.status === 'paused' && isActive()) {
      await delay(5000);
      if (!isActive()) return; // Exit if stopped or superseded
    }
    if (!isActive()) return;

    // Check for cancellation
    if (state.status === 'cancelled') {
      console.log('AI Tag Generation: Cancelled by user.');
      state.isRunning = false;
      state.message = 'Generation cancelled.';
      return;
    }

    const result = await getTagsFromAI(repo);

    // Cancel or a newer run happened while the AI call was in flight. Stop
    // here so this stale loop never touches the new run's state or marks a
    // repo after it was cancelled.
    if (!isActive()) return;

    if (result.error) {
      const errorMessage = result.error.toString().toLowerCase();
      const isRateLimit = errorMessage.includes('429') ||
        errorMessage.includes('rate limit') ||
        errorMessage.includes('too many requests') ||
        errorMessage.includes('exhausted') || // Gemini: "Resource has been exhausted"
        errorMessage.includes('insufficient_quota') || // OpenAI
        errorMessage.includes('overloaded') || // Anthropic
        errorMessage.includes('quota') || // General quota errors
        errorMessage.includes('402'); // Payment required

      // Check if auto-retry is enabled in settings
      const enableRetry = db.settings?.enableRateLimitRetry !== false;

      if (isRateLimit) {
        if (enableRetry) {
          // Auto-retry mode: wait 60 seconds and resume automatically
          console.warn(`Rate limit hit for ${repo.full_name}. Pausing background process for 60 seconds...`);
          state.status = 'paused_rate_limit';
          state.message = `Rate limit reached. Waiting 60s to resume...`;
          await saveDb();

          await delay(60000); // Wait 60 seconds
          if (!isActive()) return;

          state.status = 'running';
          state.message = `Resuming generation...`;
          // Decrement i to retry this repo
          i--;
          continue;
        } else {
          // Manual resume mode: pause and wait for user to click resume
          console.warn(`Rate limit hit for ${repo.full_name}. Pausing - waiting for user to resume.`);
          state.status = 'paused_rate_limit';
          state.message = `Rate limit reached. Click resume to continue.`;
          state.lastError = result.error.toString();
          await saveDb();

          // Wait in loop until user resumes (status changes to 'running')
          while (state.status === 'paused_rate_limit' && isActive()) {
            await delay(2000);
            if (!isActive()) return; // Exit if stopped or superseded
          }
          if (!isActive()) return;

          // User resumed - retry this repo
          i--;
          continue;
        }
      }

      // For other errors, just log and continue (repo will be marked as failed or fallback)
      repo.aiTags = [repo.language || "tagging-error"];
      repo.aiTagsGenerated = true; // Mark as done to prevent infinite loops on hard errors
    } else {
      repo.aiTags = result.tags;
      repo.aiTagsGenerated = true; // !result.error;
    }

    state.progress++;
    await saveDb();
    await delay(7000); // Standard delay
  }

  if (!isActive()) return;
  console.log('Background AI tag generation complete.');
  state.status = 'complete';
  state.isRunning = false;
  state.message = `Successfully tagged all ${state.total} repositories.`;
  activeTagRun = null;
  await saveDb();
}

// AI function using multiple providers
async function getTagsFromAI(repo) {
  // Use DB settings or fallback to env/default
  const settings = db.settings || {};
  const providerName = settings.aiProvider || process.env.DEFAULT_AI_PROVIDER || 'gemini';

  // Per-provider model selection (settings.aiModels), falling back to defaults
  const model = resolveModel(providerName);

  try {
    const provider = createAIProvider(providerName, model);
    const result = await provider.generateTags(repo);
    if (!result.error) return result;
    // The provider call failed (timeout, API error, unparseable answer...):
    // try the Gemini fallback before degrading to a single language tag.
    if (providerName !== 'gemini' && process.env.API_KEY) {
      try {
        console.log(`Falling back to gemini for ${repo.full_name} after ${providerName} error`);
        return await createAIProvider('gemini').generateTags(repo);
      } catch (fallbackError) {
        console.error("Fallback to Gemini also failed:", fallbackError);
      }
    }
    return result;
  } catch (error) {
    console.error(`Error with ${providerName} provider for repo:`, repo.full_name, error);
    // Fallback to Gemini if available
    if (providerName !== 'gemini' && process.env.API_KEY) {
      try {
        const fallbackProvider = createAIProvider('gemini');
        return await fallbackProvider.generateTags(repo);
      } catch (fallbackError) {
        console.error("Fallback to Gemini also failed:", fallbackError);
      }
    }
    return { tags: [repo.language || "tagging-error"], error: error };
  }
}

// API Routes
app.get('/api/user', (req, res) => {
  if (req.isAuthenticated()) {
    // Restart scheduled backups if we have the token
    if (req.user.accessToken) {
      restartScheduledBackups(req.user.accessToken);
    }
    res.json({ user: req.user });
  } else {
    res.status(401).json({ user: null });
  }
});

app.get('/api/fetch-stars', ensureAuth, async (req, res) => {
  try {
    // Start sync process (no progress tracking needed)

    const token = req.user.accessToken;
    const githubApi = axios.create({
      baseURL: 'https://api.github.com',
      headers: {
        'Authorization': 'token ' + token,
        'X-GitHub-Api-Version': '2022-11-28'
      }
    });

    console.log('Starting sync with GitHub...');

    // --- 1. FETCH STARRED REPOS FROM GITHUB ---
    console.log('Fetching all starred repositories from GitHub...');
    let allGithubRepos = [];
    let page = 1;
    let totalPages = 0;

    // First, get the total count
    const firstPageResponse = await githubApi.get(`/user/starred?sort=created&direction=desc&per_page=100&page=1`, {
      headers: { 'Accept': 'application/vnd.github.star+json' }
    });

    // Extract total pages from Link header if available
    if (firstPageResponse.headers.link) {
      const linkHeader = firstPageResponse.headers.link;
      const lastPageMatch = linkHeader.match(/page=(\d+)>; rel="last"/);
      if (lastPageMatch) {
        totalPages = parseInt(lastPageMatch[1]);
      }
    }

    // If we couldn't determine total pages, estimate based on first page
    if (totalPages === 0) {
      totalPages = Math.ceil(firstPageResponse.data.length / 100);
    }


    // Add first page data
    const firstPageStarredItems = firstPageResponse.data;
    const firstPageRepos = firstPageStarredItems.map(item => ({
      ...item.repo,
      starred_at: item.starred_at
    }));
    allGithubRepos = allGithubRepos.concat(firstPageRepos);

    // Fetch remaining pages
    for (let currentPage = 2; currentPage <= totalPages; currentPage++) {
      const response = await githubApi.get(`/user/starred?sort=created&direction=desc&per_page=100&page=${currentPage}`, {
        headers: { 'Accept': 'application/vnd.github.star+json' }
      });
      const starredItems = response.data;
      const reposFromPage = starredItems.map(item => ({
        ...item.repo,
        starred_at: item.starred_at
      }));
      allGithubRepos = allGithubRepos.concat(reposFromPage);

      // Continue fetching...

      // Log progress
      console.log(`Fetched page ${currentPage} of ${totalPages} (${allGithubRepos.length} repos so far)`);
    }

    console.log(`Found ${allGithubRepos.length} total starred repos on GitHub.`);


    // --- 2. PROCESS REPOS (TAG NEW, UPDATE EXISTING) ---
    const existingRepoMap = new Map(db.starredRepos.map(r => [r.id, r]));
    let newReposCount = 0;

    const processedRepos = [];
    for (let i = 0; i < allGithubRepos.length; i++) {
      const ghRepo = allGithubRepos[i];
      const existingRepo = existingRepoMap.get(ghRepo.id);
      let aiTags;
      let aiTagsGenerated;

      if (existingRepo) {
        aiTags = existingRepo.aiTags;
        aiTagsGenerated = existingRepo.aiTagsGenerated === true;
      } else {
        newReposCount++;
        console.log(`New repo found: ${ghRepo.full_name}. It will be tagged later.`);
        aiTags = [];
        aiTagsGenerated = false;
      }

      let listIds = [];
      if (existingRepo) {
        if (Array.isArray(existingRepo.listIds)) {
          listIds = existingRepo.listIds;
        } else if (existingRepo.listId) {
          listIds = [existingRepo.listId];
        }
      }

      processedRepos.push({
        id: ghRepo.id,
        full_name: ghRepo.full_name,
        html_url: ghRepo.html_url,
        description: ghRepo.description,
        stargazers_count: ghRepo.stargazers_count,
        forks_count: ghRepo.forks_count,
        language: ghRepo.language,
        fork: ghRepo.fork,
        owner: { login: ghRepo.owner.login, avatar_url: ghRepo.owner.avatar_url },
        starred_at: ghRepo.starred_at,
        updated_at: ghRepo.pushed_at,
        aiTags: aiTags,
        aiTagsGenerated: aiTagsGenerated,
        userTags: existingRepo ? existingRepo.userTags : [],
        listIds: listIds,
        private: ghRepo.private,
        is_template: ghRepo.is_template,
        mirror_url: ghRepo.mirror_url,
        mirror_url: ghRepo.mirror_url,
        latestReleaseTag: existingRepo ? existingRepo.latestReleaseTag : undefined,
        latestReleaseCheckedAt: existingRepo ? existingRepo.latestReleaseCheckedAt : undefined,
        default_branch: ghRepo.default_branch, // Store default branch for readme image resolution
        // Backup metadata - track multiple versions
        backup: existingRepo && existingRepo.backup ? existingRepo.backup : {
          status: 'none', // 'none', 'success', 'error', 'in_progress'
          lastBackup: null,
          backupCount: 0,
          latestBackupPath: null,
          latestVersionId: null,
          fileSize: null,
          lastError: null,
          versions: [], // Array of backup versions with metadata
          scheduledUpdates: false,
          updateInterval: 24
        }
      });

    }

    db.starredRepos = processedRepos;
    if (!db.settings) db.settings = {};
    db.settings.lastSyncedAt = new Date().toISOString();

    await saveDb();
    console.log(`Sync complete. Added ${newReposCount} new repos.`);


    res.json({ success: true, count: db.starredRepos.length, newRepos: newReposCount });
  } catch (e) {
    console.error('Error fetching stars:', e.response ? e.response.data : e.message);
    res.status(500).json({ error: 'Failed to fetch stars from GitHub.' });
  }
});

// Get unorganized repos count - must be before any /:id routes
app.get('/api/repos/unorganized-count', ensureAuth, (req, res) => {
  const count = db.starredRepos.filter(r => !r.listIds || r.listIds.length === 0).length;
  res.json({ count });
});

// Get repo readme
app.get('/api/repos/:id/readme', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) return res.status(404).json({ error: 'Repository not found' });

  try {
    const githubApi = axios.create({
      baseURL: 'https://api.github.com',
      headers: {
        'Authorization': 'token ' + req.user.accessToken,
        'X-GitHub-Api-Version': '2022-11-28',
        'Accept': 'application/vnd.github.raw' // Request raw content
      }
    });

    const response = await githubApi.get(`/repos/${repo.full_name}/readme`);
    res.send(response.data);
  } catch (error) {
    if (error.response && error.response.status === 404) {
      return res.status(404).json({ error: 'README not found' });
    }
    console.error(`Error fetching readme for ${repo.full_name}:`, error.message);
    res.status(500).json({ error: 'Failed to fetch README' });
  }
});

// Get repos with pagination and search
app.get('/api/repos', ensureAuth, (req, res) => {
  const { listId, listIds, tags, filterLogic = 'or', search, page = 1, limit = 9, type = 'all', language = 'all', sort = 'recently-starred' } = req.query;
  const currentPage = parseInt(page, 10);
  const reposPerPage = parseInt(limit, 10);

  let filteredRepos = [...db.starredRepos];

  // Handle list filtering (support single listId or multiple listIds)
  const targetListIds = listIds ? (Array.isArray(listIds) ? listIds : String(listIds).split(',')) : (listId ? [String(listId)] : []);
  
  if (targetListIds.length > 0 && targetListIds[0] !== 'all') {
    filteredRepos = filteredRepos.filter(repo => {
      if (!repo.listIds) return false;
      if (filterLogic === 'and') {
        return targetListIds.every(id => repo.listIds.includes(id));
      } else {
        return targetListIds.some(id => repo.listIds.includes(id));
      }
    });
  }

  // Handle tag filtering
  const targetTags = tags ? (Array.isArray(tags) ? tags : String(tags).split(',')) : [];
  if (targetTags.length > 0) {
    filteredRepos = filteredRepos.filter(repo => {
      const allRepoTags = [...(repo.aiTags || []), ...(repo.userTags || [])].map(t => t.toLowerCase());
      if (filterLogic === 'and') {
        return targetTags.every(tag => allRepoTags.includes(tag.toLowerCase()));
      } else {
        return targetTags.some(tag => allRepoTags.includes(tag.toLowerCase()));
      }
    });
  }

  switch (type) {
    case 'public':
      filteredRepos = filteredRepos.filter(r => !r.private);
      break;
    case 'private':
      filteredRepos = filteredRepos.filter(r => r.private);
      break;
    case 'sources':
      filteredRepos = filteredRepos.filter(r => !r.fork);
      break;
    case 'forks':
      filteredRepos = filteredRepos.filter(r => r.fork);
      break;
    case 'mirrors':
      filteredRepos = filteredRepos.filter(r => !!r.mirror_url);
      break;
    case 'templates':
      filteredRepos = filteredRepos.filter(r => r.is_template);
      break;
  }

  if (language !== 'all') {
    filteredRepos = filteredRepos.filter(r => r.language === language);
  }

  if (search) {
    const lowercasedSearch = search.toLowerCase();
    filteredRepos = filteredRepos.filter(repo => {
      const inName = repo.full_name.toLowerCase().includes(lowercasedSearch);
      const inDescription = repo.description && repo.description.toLowerCase().includes(lowercasedSearch);
      const inAiTags = repo.aiTags && repo.aiTags.some(tag => tag.toLowerCase().includes(lowercasedSearch));
      const inUserTags = repo.userTags && repo.userTags.some(tag => tag.toLowerCase().includes(lowercasedSearch));
      // Check if any list name matches search
      const inLists = (repo.listIds || []).some(id => {
        const list = db.lists.find(l => l.id === id);
        return list && list.name.toLowerCase().includes(lowercasedSearch);
      });
      return inName || inDescription || inAiTags || inUserTags || inLists;
    });
  }

  // Sorting
  if (sort === 'has-backups') {
    filteredRepos.sort((a, b) => {
      const aHasBackup = a.backup && a.backup.status === 'success' ? 1 : 0;
      const bHasBackup = b.backup && b.backup.status === 'success' ? 1 : 0;
      if (bHasBackup - aHasBackup !== 0) {
        return bHasBackup - aHasBackup;
      }
      // if both have or don't have backups, sort by recently starred (default)
      const timeB = b.starred_at ? new Date(b.starred_at).getTime() : 0;
      const timeA = a.starred_at ? new Date(a.starred_at).getTime() : 0;
      if (!isFinite(timeB)) return 1;
      if (!isFinite(timeA)) return -1;
      return timeB - timeA;
    });
  } else if (sort === 'name-asc') {
    filteredRepos.sort((a, b) => a.full_name.localeCompare(b.full_name));
  } else if (sort === 'stars-desc') {
    filteredRepos.sort((a, b) => b.stargazers_count - a.stargazers_count);
  } else if (sort === 'recently-active') {
    filteredRepos.sort((a, b) => {
      const timeB = b.updated_at ? new Date(b.updated_at).getTime() : 0;
      const timeA = a.updated_at ? new Date(a.updated_at).getTime() : 0;
      if (!isFinite(timeB)) return 1;
      if (!isFinite(timeA)) return -1;
      return timeB - timeA;
    });
  } else { // Default to 'recently-starred'
    filteredRepos.sort((a, b) => {
      const timeB = b.starred_at ? new Date(b.starred_at).getTime() : 0;
      const timeA = a.starred_at ? new Date(a.starred_at).getTime() : 0;
      if (!isFinite(timeB)) return 1;
      if (!isFinite(timeA)) return -1;
      return timeB - timeA;
    });
  }

  const totalPages = Math.ceil(filteredRepos.length / reposPerPage);
  const startIndex = (currentPage - 1) * reposPerPage;
  const paginatedRepos = filteredRepos.slice(startIndex, startIndex + reposPerPage);

  const CACHE_DURATION = 24 * 60 * 60 * 1000;
  const now = Date.now();

  const reposToReturn = paginatedRepos.map(repo => {
    // Clone to avoid mutating DB objects
    const r = { ...repo };

    // Check cache expiration
    const lastCheck = r.latestReleaseCheckedAt ? new Date(r.latestReleaseCheckedAt).getTime() : 0;
    const isCacheValid = (now - lastCheck) < CACHE_DURATION;

    // If cache is expired, strip the tag from response to force frontend to re-fetch
    if (!isCacheValid) {
      r.latestReleaseTag = undefined;
    }
    return r;
  });

  res.json({
    repos: reposToReturn,
    totalPages,
    currentPage,
  });
});

app.get('/api/languages', ensureAuth, (req, res) => {
  const languages = [...new Set(db.starredRepos.map(r => r.language).filter(Boolean))];
  languages.sort();
  res.json(languages);
});

app.get('/api/tags', ensureAuth, (req, res) => {
  const allTags = new Set();
  db.starredRepos.forEach(repo => {
    if (repo.aiTags) repo.aiTags.forEach(t => allTags.add(t));
    if (repo.userTags) repo.userTags.forEach(t => allTags.add(t));
  });
  const sortedTags = Array.from(allTags).sort((a, b) => a.localeCompare(b));
  res.json(sortedTags);
});

// Suggest new tags for a repo
app.post('/api/repos/:id/suggest-tags', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) {
    return res.status(404).json({ error: 'Repo not found' });
  }

  const result = await getTagsFromAI(repo);
  repo.aiTags = result.tags;
  repo.aiTagsGenerated = !result.error;
  await saveDb();
  res.json(repo);
});


// Unstar a repository
app.delete('/api/repos/:id/star', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) return res.status(404).json({ error: 'Repository not found' });

  try {
    const token = req.user.accessToken;
    const githubApi = axios.create({
      baseURL: 'https://api.github.com',
      headers: {
        'Authorization': 'token ' + token,
        'X-GitHub-Api-Version': '2022-11-28'
      }
    });

    // Unstar on GitHub
    await githubApi.delete(`/user/starred/${repo.full_name}`);

    // Log to history
    const historyEntry = {
      repoId: repo.id,
      full_name: repo.full_name,
      unstarred_at: new Date().toISOString(),
      unstar_type: 'manual',
      details: {
        description: repo.description,
        language: repo.language,
        stargazers_count: repo.stargazers_count,
        last_gh_update: repo.pushed_at || repo.updated_at
      }
    };

    if (!db.unstarHistory) db.unstarHistory = [];
    db.unstarHistory.unshift(historyEntry);

    // Remove from local DB
    db.starredRepos = db.starredRepos.filter(r => r.id !== repoId);

    await saveDb();
    res.json({ success: true, historyEntry });
  } catch (error) {
    console.error(`Error unstarring ${repo.full_name}:`, error.response ? error.response.data : error.message);
    res.status(500).json({ error: 'Failed to unstar repository on GitHub.' });
  }
});

// Get unstar history
// Get unstar history with optional GitHub update check (paginated)
app.get('/api/unstar-history', ensureAuth, async (req, res) => {
  const checkUpdates = req.query.checkUpdates === 'true';
  const page = Math.max(1, parseInt(req.query.page || '1', 10));
  const typeFilter = req.query.type; // 'manual' or 'auto'
  const limit = 20;
  
  let allHistory = JSON.parse(JSON.stringify(db.unstarHistory || []));
  
  if (typeFilter) {
    if (typeFilter === 'manual') {
      allHistory = allHistory.filter(h => h.unstar_type === 'manual' || !h.unstar_type);
    } else if (typeFilter === 'auto') {
      allHistory = allHistory.filter(h => h.unstar_type === 'auto');
    }
  }
  
  const total = allHistory.length;
  const totalPages = Math.ceil(total / limit);

  // Slice to current page
  const start = (page - 1) * limit;
  const pageItems = allHistory.slice(start, start + limit);

  // If checkUpdates is true, we ONLY check the current page (fallback in case background checker hasn't reached it)
  if (checkUpdates && pageItems.length > 0) {
    const token = req.user.accessToken;
    const githubApi = axios.create({
      baseURL: 'https://api.github.com',
      headers: { 'Authorization': 'token ' + token }
    });

    await Promise.all(pageItems.map(async (item) => {
      try {
        const ghRes = await githubApi.get(`/repos/${item.full_name}`);
        const unstarDate = new Date(item.unstarred_at || item.unstarredAt);
        const ghUpdateDate = new Date(ghRes.data.pushed_at || ghRes.data.updated_at);
        
        item.current_gh = {
          updated_at: ghRes.data.pushed_at || ghRes.data.updated_at,
          stargazers_count: ghRes.data.stargazers_count,
          has_updates: ghUpdateDate.getTime() > (unstarDate.getTime() + 10000)
        };
        
        // Update in main db as well to persist the check
        const dbItem = db.unstarHistory.find(h => h.full_name === item.full_name);
        if (dbItem) dbItem.current_gh = item.current_gh;
      } catch (e) {
        console.log(`Could not fetch GH info for ${item.full_name}`);
      }
    }));
  }

  // Also return updated repos for the notification badge
  const updatedRepos = (db.unstarHistory || []).filter(h => h.current_gh?.has_updates);

  res.json({ items: pageItems, total, totalPages, page, updatedRepos });
});

// Delete a single repository from history
app.delete('/api/unstar-history/:owner/:repo', ensureAuth, async (req, res) => {
  const { owner, repo } = req.params;
  const fullName = `${owner}/${repo}`;
  if (db.unstarHistory) {
    db.unstarHistory = db.unstarHistory.filter(h => h.full_name !== fullName);
    await saveDb();
  }
  res.json({ success: true });
});

// Bulk delete repositories from history
app.post('/api/unstar-history/bulk-delete', ensureAuth, async (req, res) => {
  const { type, action, selectedRepos } = req.body;
  
  if (action === 'delete_all' && type) {
    if (type === 'manual') {
      db.unstarHistory = db.unstarHistory.filter(h => h.unstar_type === 'auto');
    } else if (type === 'auto') {
      db.unstarHistory = db.unstarHistory.filter(h => h.unstar_type === 'manual' || !h.unstar_type);
    }
  } else if (action === 'delete_selected' && Array.isArray(selectedRepos)) {
    db.unstarHistory = db.unstarHistory.filter(h => !selectedRepos.includes(h.full_name));
  }
  
  await saveDb();
  res.json({ success: true });
});

// Re-star a repository
app.post('/api/repos/:owner/:repo/star', ensureAuth, async (req, res) => {
  const { owner, repo } = req.params;
  const fullName = `${owner}/${repo}`;
  
  try {
    const token = req.user.accessToken;
    const githubApi = axios.create({
      baseURL: 'https://api.github.com',
      headers: {
        'Authorization': 'token ' + token,
        'X-GitHub-Api-Version': '2022-11-28'
      }
    });

    await githubApi.put(`/user/starred/${fullName}`);
    
    // Remove from history if it exists
    if (db.unstarHistory) {
      db.unstarHistory = db.unstarHistory.filter(h => h.full_name !== fullName);
      await saveDb();
    }

    res.json({ success: true, message: `Successfully starred ${fullName}` });
  } catch (error) {
    console.error(`Error starring ${fullName}:`, error.message);
    res.status(500).json({ error: `Failed to star ${fullName}` });
  }
});

// Cleanup inactive repositories
app.post('/api/cleanup-inactive', ensureAuth, async (req, res) => {
  const years = parseInt(req.body.years || db.settings.autoUnstarYears || 5, 10);
  const dryRun = req.body.dryRun === true;
  
  const now = new Date();
  const threshold = new Date(now.getFullYear() - years, now.getMonth(), now.getDate());
  
  const inactiveRepos = db.starredRepos.filter(repo => {
    // Use pushed_at (last code push) as primary — it only changes on actual commits.
    // updated_at changes on non-code activity (stars, watches, issues) and would
    // incorrectly skip repos whose code hasn't changed in years.
    const activityDate = new Date(repo.pushed_at || repo.updated_at);
    return activityDate <= threshold;  // inclusive: "X years or more inactive"
  });

  if (dryRun) {
    return res.json({ 
      count: inactiveRepos.length, 
      repos: inactiveRepos.map(r => ({ 
        full_name: r.full_name, 
        pushed_at: r.pushed_at,
        updated_at: r.updated_at 
      })) 
    });
  }

  const results = { success: [], failed: [] };
  const token = req.user.accessToken;
  const githubApi = axios.create({
    baseURL: 'https://api.github.com',
    headers: { 'Authorization': 'token ' + token }
  });

  for (const repo of inactiveRepos) {
    try {
      await githubApi.delete(`/user/starred/${repo.full_name}`);
      
      // Log to history
      if (!db.unstarHistory) db.unstarHistory = [];
      db.unstarHistory.unshift({
        id: repo.id,
        full_name: repo.full_name,
        unstarred_at: new Date().toISOString(),
        unstar_type: 'auto',
        details: {
          description: repo.description,
          language: repo.language,
          stargazers_count: repo.stargazers_count,
          last_gh_update: repo.updated_at
        }
      });

      // Remove from starredRepos
      db.starredRepos = db.starredRepos.filter(r => r.id !== repo.id);
      results.success.push(repo.full_name);
    } catch (e) {
      results.failed.push(repo.full_name);
    }
  }

  await saveDb();
  res.json(results);
});

// Get available AI providers
app.get('/api/ai/providers', ensureAuth, async (req, res) => {
  const providers = [
    { name: 'gemini', kind: 'api', displayName: 'Google Gemini', description: 'Fast and accurate tagging with Gemini 2.5 Flash' },
    { name: 'openai', kind: 'api', displayName: 'OpenAI GPT-4', description: 'Advanced reasoning with GPT-4' },
    { name: 'anthropic', kind: 'api', displayName: 'Anthropic Claude', description: 'Strong technical analysis with Claude' },
    { name: 'openrouter', kind: 'api', displayName: 'OpenRouter', description: 'Access various models via OpenRouter' },
    { name: 'nvidia', kind: 'api', displayName: 'NVIDIA Build API', description: 'Llama, Mistral & more via NVIDIA hosted inference' },
    { name: 'deepseek', kind: 'api', displayName: 'DeepSeek', description: 'DeepSeek V4 Flash / Pro via the official API' },
    { name: 'xiaomi', kind: 'api', displayName: 'Xiaomi MiMo', description: "MiMo V2.6 models via Xiaomi's MiMo API (pay-as-you-go or Token Plan)" },
    { name: 'lmstudio', kind: 'local', displayName: 'LM Studio', description: "Local models via LM Studio's OpenAI-compatible server" },
    { name: 'opencode', kind: 'cli', displayName: 'OpenCode (CLI)', description: 'Uses your installed opencode CLI and its configured models - no API key needed' }
  ];

  // Probes run in parallel and are cached (opencode for 5 min, lmstudio for
  // 30 s), so the settings dialog never waits on CLI spawns or timeouts
  const [opencodeProbe, lmstudioUp] = await Promise.all([detectOpencode(), probeLmstudio()]);

  const configuredKeys = {
    gemini: !!process.env.API_KEY,
    openai: !!process.env.OPENAI_API_KEY,
    anthropic: !!process.env.ANTHROPIC_API_KEY,
    openrouter: !!process.env.OPENROUTER_API_KEY,
    nvidia: !!process.env.NVIDIA_API_KEY,
    deepseek: !!process.env.DEEPSEEK_API_KEY,
    xiaomi: !!process.env.XIAOMI_API_KEY,
    lmstudio: lmstudioUp,
    opencode: opencodeProbe.installed
  };

  const enrichedProviders = providers.map(p => ({ ...p, configured: configuredKeys[p.name] }));

  const currentProvider = db.settings?.aiProvider || process.env.DEFAULT_AI_PROVIDER || 'gemini';
  // Per-provider model selections; resolveModel() applies defaults if absent
  const currentModels = { ...(db.settings?.aiModels || {}) };
  const currentModel = currentModels[currentProvider] ?? resolveModel(currentProvider);
  const enableRateLimitRetry = db.settings?.enableRateLimitRetry !== false; // default true
  const lastSyncedAt = db.settings?.lastSyncedAt || null;

  res.json({
    providers: enrichedProviders,
    currentProvider,
    currentModel,
    currentModels,
    defaults: PROVIDER_DEFAULTS,
    enableRateLimitRetry,
    lastSyncedAt,
    autoUnstarEnabled: db.settings.autoUnstarEnabled,
    autoUnstarYears: db.settings.autoUnstarYears,
    accentColor: db.settings.accentColor || '#58a6ff',
    tagColors: db.settings.tagColors || {}
  });
});

// Set default AI provider
app.post('/api/ai/provider', ensureAuth, async (req, res) => {
  const { provider, model, models, enableRateLimitRetry, autoUnstarEnabled, autoUnstarYears, accentColor, tagColors } = req.body;
  if (provider) db.settings.aiProvider = provider;
  if (model !== undefined) db.settings.aiModel = model; // legacy single-model field, kept in sync
  // Per-provider model selections: merge so switching providers never loses
  // the other providers' choices. Entries may be explicit nulls (= default).
  if (models && typeof models === 'object' && !Array.isArray(models)) {
    db.settings.aiModels = { ...(db.settings.aiModels || {}), ...models };
  } else if (provider && model !== undefined) {
    db.settings.aiModels = { ...(db.settings.aiModels || {}), [provider]: model || null };
  }
  if (enableRateLimitRetry !== undefined) db.settings.enableRateLimitRetry = enableRateLimitRetry;
  if (autoUnstarEnabled !== undefined) db.settings.autoUnstarEnabled = autoUnstarEnabled;
  if (autoUnstarYears !== undefined) db.settings.autoUnstarYears = autoUnstarYears;
  if (accentColor) db.settings.accentColor = accentColor;
  if (tagColors) db.settings.tagColors = tagColors;
  await saveDb();
  res.json({ success: true });
});

// ---------------------------------------------------------------------------
// Model listing: every provider exposes its real, current model list so the
// UI can offer a picker instead of a free-text field.
// ---------------------------------------------------------------------------
const modelListCache = new Map(); // provider -> { expires, models }
const MODEL_LIST_TTL_MS = 30 * 60 * 1000;
const KNOWN_MODEL_PROVIDERS = ['gemini', 'openai', 'anthropic', 'openrouter', 'nvidia', 'deepseek', 'xiaomi', 'lmstudio', 'opencode'];

// Official Xiaomi MiMo model catalogue - fallback when GET /models is
// unavailable on some MiMo endpoints (docs model enum, v2.6 series)
const XIAOMI_MODEL_CATALOGUE = [
  { id: 'mimo-v2.6-flash', name: 'MiMo-V2.6-Flash' },
  { id: 'mimo-v2.6-pro', name: 'MiMo-V2.6-Pro' },
  { id: 'mimo-v2.6-pro-ultraspeed', name: 'MiMo-V2.6-Pro-Ultraspeed' }
];

// Heuristics hiding obviously non-chat models from the picker
const MODEL_EXCLUDE_PATTERNS = {
  // image generation (incl. the "nano banana" image line), TTS, speech-to-text,
  // robotics action models and embeddings - only text LLMs are useful here
  gemini: /embedding|(^|\/)aqa|image|tts|transcribe|nano-banana|robotics/i,
  openai: /whisper|dall-e|tts|transcribe|embedding|moderation|search|audio|image|computer-use/i,
  nvidia: /flux|sdxl|embedding|rerank|upscale|imagen|stable-diffusion/i,
  lmstudio: /embedding|clip|whisper|tts|diffusion|image/i
  // anthropic: small all-chat list, openrouter: keep existing show-everything
  // behaviour, opencode: whatever the user's providers expose.
};

async function fetchModelsForProvider(provider) {
  const exclude = MODEL_EXCLUDE_PATTERNS[provider] || /$^/;

  switch (provider) {
    case 'gemini': {
      if (!process.env.API_KEY) throw new Error('Gemini API key not configured (API_KEY in backend/.env)');
      const response = await axios.get('https://generativelanguage.googleapis.com/v1beta/models', {
        params: { key: process.env.API_KEY, pageSize: 200 },
        timeout: 30000
      });
      return (response.data.models || [])
        .map(m => ({
          id: (m.name || '').replace(/^models\//, ''),
          name: m.displayName || (m.name || '').replace(/^models\//, ''),
          methods: m.supportedGenerationMethods || []
        }))
        .filter(m => m.id.startsWith('gemini-') && m.methods.includes('generateContent') && !exclude.test(m.id))
        .map(({ id, name }) => ({ id, name }))
        .sort((a, b) => a.id.localeCompare(b.id));
    }
    case 'openai': {
      if (!process.env.OPENAI_API_KEY) throw new Error('OpenAI API key not configured (OPENAI_API_KEY in backend/.env)');
      const response = await axios.get('https://api.openai.com/v1/models', {
        headers: { 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
        timeout: 30000
      });
      return (response.data.data || [])
        .map(m => m.id)
        .filter(id => id && !exclude.test(id))
        .sort()
        .map(id => ({ id, name: id }));
    }
    case 'anthropic': {
      if (!process.env.ANTHROPIC_API_KEY) throw new Error('Anthropic API key not configured (ANTHROPIC_API_KEY in backend/.env)');
      const response = await axios.get('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': process.env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01'
        },
        params: { limit: 1000 },
        timeout: 30000
      });
      return (response.data.data || [])
        .map(m => ({ id: m.id, name: m.display_name || m.id }))
        .filter(m => m.id && !exclude.test(m.id))
        .sort((a, b) => a.id.localeCompare(b.id));
    }
    case 'openrouter': {
      if (!process.env.OPENROUTER_API_KEY) throw new Error('OpenRouter API key not configured (OPENROUTER_API_KEY in backend/.env)');
      const response = await axios.get('https://openrouter.ai/api/v1/models', {
        headers: { 'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}` },
        timeout: 30000
      });
      return (response.data.data || [])
        .map(m => ({ id: m.id, name: m.name || m.id, pricing: m.pricing }))
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    }
    case 'nvidia': {
      if (!process.env.NVIDIA_API_KEY) throw new Error('NVIDIA API key not configured (NVIDIA_API_KEY in backend/.env)');
      const response = await axios.get('https://integrate.api.nvidia.com/v1/models', {
        headers: { 'Authorization': `Bearer ${process.env.NVIDIA_API_KEY}` },
        timeout: 30000
      });
      return (response.data.data || [])
        .map(m => m.id)
        .filter(id => id && !exclude.test(id))
        .sort()
        .map(id => ({ id, name: id }));
    }
    case 'deepseek': {
      if (!process.env.DEEPSEEK_API_KEY) throw new Error('DeepSeek API key not configured (DEEPSEEK_API_KEY in backend/.env)');
      const response = await axios.get('https://api.deepseek.com/models', {
        headers: { 'Authorization': `Bearer ${process.env.DEEPSEEK_API_KEY}` },
        timeout: 30000
      });
      return (response.data.data || [])
        .map(m => ({ id: m.id, name: m.name || m.id }))
        .filter(m => m.id && !exclude.test(m.id))
        .sort((a, b) => a.id.localeCompare(b.id));
    }
    case 'xiaomi': {
      if (!process.env.XIAOMI_API_KEY) throw new Error('Xiaomi MiMo API key not configured (XIAOMI_API_KEY in backend/.env)');
      const baseURL = process.env.XIAOMI_API_URL || 'https://api.xiaomimimo.com/v1';
      try {
        const response = await axios.get(`${baseURL}/models`, {
          // Both auth styles found in the MiMo docs are sent; either suffices
          headers: {
            'Authorization': `Bearer ${process.env.XIAOMI_API_KEY}`,
            'api-key': process.env.XIAOMI_API_KEY
          },
          timeout: 30000
        });
        return (response.data.data || [])
          .map(m => ({ id: m.id, name: m.name || m.id }))
          .filter(m => m.id && !exclude.test(m.id))
          .sort((a, b) => a.id.localeCompare(b.id));
      } catch (error) {
        // Some MiMo endpoints lack GET /models: fall back to the official
        // catalogue instead of failing the picker. Auth/key errors still throw.
        if (error.response && (error.response.status === 404 || error.response.status === 501)) {
          return XIAOMI_MODEL_CATALOGUE;
        }
        throw error;
      }
    }
    case 'lmstudio': {
      try {
        const headers = process.env.LMSTUDIO_API_KEY
          ? { 'Authorization': `Bearer ${process.env.LMSTUDIO_API_KEY}` }
          : {};
        const response = await axios.get(`${lmstudioBaseURL()}/models`, { headers, timeout: 5000 });
        return (response.data.data || [])
          .map(m => ({ id: m.id, name: m.name || m.id }))
          .filter(m => m.id && !exclude.test(m.id))
          .sort((a, b) => a.id.localeCompare(b.id));
      } catch (error) {
        throw new Error(`LM Studio server not reachable at ${lmstudioBaseURL()} - start the local server in LM Studio (Developer > Serve). (${error.message})`);
      }
    }
    case 'opencode': {
      const invocation = resolveOpencodeInvocation();
      if (!invocation) throw new Error('opencode CLI not found on PATH');
      const { stdout } = await runOpencodeProcess(invocation, ['models'], { timeoutMs: 20000 });
      return stdout
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(l => l && l.includes('/') && !l.includes(' '))
        .map(id => ({ id, name: id }))
        .sort((a, b) => a.id.localeCompare(b.id));
    }
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}

// List real models for a provider (cached for 30 minutes; ?refresh=1 bypasses)
app.get('/api/ai/models', ensureAuth, async (req, res) => {
  const provider = String(req.query.provider || '');
  if (!KNOWN_MODEL_PROVIDERS.includes(provider)) {
    return res.status(400).json({ error: `Unknown provider. Use one of: ${KNOWN_MODEL_PROVIDERS.join(', ')}` });
  }

  const cached = modelListCache.get(provider);
  if (req.query.refresh !== '1' && cached && cached.expires > Date.now()) {
    return res.json({ provider, models: cached.models, cached: true });
  }

  try {
    const models = await fetchModelsForProvider(provider);
    modelListCache.set(provider, { expires: Date.now() + MODEL_LIST_TTL_MS, models });
    res.json({ provider, models, cached: false });
  } catch (error) {
    console.error(`Error fetching ${provider} models:`, error.message);
    res.status(502).json({ error: error.message || `Failed to fetch models from ${provider}` });
  }
});

// ---------------------------------------------------------------------------
// AI chat: conversational repository finder ---------------------------------
// Retrieval (FTS5) narrows the collection to candidates; the configured
// provider picks and explains. If the model cannot produce a structured
// answer, the raw candidates are shown instead - never a dead end.
// ---------------------------------------------------------------------------

function buildChatPrompt(message, history, candidates, listNames) {
  const historyText = history.length
    ? history.map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n')
    : '(none)';
  const candidatesText = candidates.length
    ? candidates.map(c =>
      `- id=${c.id} | ${c.full_name} | ${c.language || '?'} | tags: ${c.tags.slice(0, 12).join(', ') || 'none'} | lists: ${c.list_names.join(', ') || 'none'}\n  ${String(c.description || '').slice(0, 160)}`).join('\n')
    : '(no candidates matched the search)';

  return `You are StarWise's repository finder assistant. The user manages a collection of starred GitHub repositories with AI-generated tags and lists. Help them find repositories and answer questions about their collection.

Rules:
- Recommend ONLY repositories from the CANDIDATES list below (each has a numeric id). Never invent repositories or ids.
- The user often refers to things indirectly ("the voxel one", "the second one", "that monitoring tool") - use the conversation history and the candidates' fields to figure it out.
- If nothing matches, say so honestly and suggest what to search for instead (a language, a tag, topic words).
- Mention the repository names in your reply text.
- If the CANDIDATES contain an obvious match for what the user means, you MUST include its id in repo_ids.
- You can also answer questions about the user's lists and collection using the provided data.
- Reply in the same language the user writes in. Keep the reply short and useful.

USER'S LISTS:
${listNames.join(', ') || '(none)'}

RECENT CONVERSATION:
${historyText}

CURRENT MESSAGE FROM THE USER:
${message}

CANDIDATES (id | name | language | tags | lists | description):
${candidatesText}

Return ONLY a JSON object, no other text:
{"reply": "your answer as markdown", "repo_ids": [ids of the repositories you recommend, best first]}`;
}

// Tolerant parser for the chat answer (fences + prose around the JSON)
function parseChatResponse(rawText) {
  let jsonText = (rawText || '').trim();
  if (!jsonText) throw new Error('empty response');
  if (jsonText.includes('```')) {
    jsonText = jsonText.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
  }
  const match = jsonText.match(/\{[\s\S]*\}/);
  const result = JSON.parse(match ? match[0] : jsonText);
  const reply = String(result.reply ?? result.answer ?? '').trim();
  const rawIds = result.repo_ids ?? result.repoIds ?? result.repos ?? [];
  const repoIds = (Array.isArray(rawIds) ? rawIds : [])
    .map(id => Number(id))
    .filter(id => Number.isFinite(id));
  if (!reply && !repoIds.length) throw new Error('no reply or repo ids in model answer');
  return { reply, repoIds };
}

// Raw ranked search (also useful standalone / for future UI search upgrades)
app.get('/api/chat/search', ensureAuth, (req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
  res.json({ results: q ? store.searchRepos(q, limit) : [] });
});

// One chat turn: retrieval -> configured provider -> structured answer
app.post('/api/chat', ensureAuth, async (req, res) => {
  const body = req.body || {};
  const text = String(body.message || '').trim();
  if (!text) return res.status(400).json({ error: 'message is required' });

  const conversationId = String(body.conversationId || '')
    || `conv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const isNew = !body.conversationId;

  try {
    if (isNew) store.createConversation(conversationId, text.slice(0, 80));
    store.addMessage(conversationId, 'user', text, null);

    // Last 12 earlier turns of context for follow-ups
    const history = store.getMessages(conversationId).slice(0, -1).slice(-12);

    const candidates = store.searchRepos(text, 20);
    const listNames = (db.lists || []).map(l => l.name).filter(Boolean);

    const providerName = db.settings?.aiProvider || process.env.DEFAULT_AI_PROVIDER || 'gemini';
    const provider = createAIProvider(providerName, resolveModel(providerName));

    let reply = '';
    let repoIds = [];
    let modelError = null;
    try {
      const raw = await provider.complete(buildChatPrompt(text, history, candidates, listNames), {
        json: true,
        maxTokens: 2000
      });
      const parsed = parseChatResponse(raw);
      reply = parsed.reply;
      // Only accept ids that exist in the collection
      repoIds = parsed.repoIds.filter(id => db.starredRepos.some(r => r.id === id));
    } catch (error) {
      modelError = error;
      console.error(`Chat model call failed (${providerName}):`, error.message || error);
    }

    // Graceful fallback: retrieval results stay useful even when the model
    // cannot produce a structured answer (small local models, quotas, ...)
    let fallbackUsed = false;
    if (!reply && !repoIds.length) {
      fallbackUsed = true;
      const top = candidates.slice(0, 5);
      reply = top.length
        ? `I could not get a proper answer from the model (${modelError ? (modelError.message || 'unknown error') : 'no reply'}), but here are the closest matches from your collection:\n${top.map(c => `- **${c.full_name}** - ${c.description || c.language || ''}`).join('\n')}`
        : `I found nothing matching that in your ${db.starredRepos.length} repositories. Try different words - a language, a tag, a topic, or part of the name.`;
      repoIds = top.map(c => c.id);
    }

    // If the model named no valid repos but retrieval found candidates,
    // surface the strongest ones so the turn stays useful.
    if (!repoIds.length && candidates.length) {
      repoIds = candidates.slice(0, 3).map(c => c.id);
    }

    store.addMessage(conversationId, 'assistant', reply, repoIds);
    const repos = repoIds.map(id => db.starredRepos.find(r => r.id === id)).filter(Boolean);
    res.json({ conversationId, reply, repos, fallbackUsed });
  } catch (error) {
    console.error('Chat error:', error);
    res.status(500).json({ error: `Chat failed: ${error.message}` });
  }
});

// Conversation history
app.get('/api/chat/conversations', ensureAuth, (req, res) => {
  res.json(store.listConversations());
});

app.get('/api/chat/conversations/:id', ensureAuth, (req, res) => {
  const messages = store.getMessages(String(req.params.id));
  // Enrich assistant messages with their repo objects for rendering
  const out = messages.map(m => ({
    ...m,
    repos: (m.repoIds || []).map(id => db.starredRepos.find(r => r.id === id)).filter(Boolean)
  }));
  res.json({ messages: out });
});

app.delete('/api/chat/conversations/:id', ensureAuth, (req, res) => {
  store.deleteConversation(String(req.params.id));
  res.json({ success: true });
});

// ---------------------------------------------------------------------------
// Discovery: trending + picks for you ---------------------------------------
// Candidates come from the GitHub Search API through the user's OAuth token;
// ranking is deterministic (interest profile overlap + stars + velocity) and
// an optional AI pass adds one-line reasons. Results are cached for 6 h.
// ---------------------------------------------------------------------------

const DISCOVER_TTL_MS = 6 * 60 * 60 * 1000;

function githubSearch(accessToken, query, sort) {
  return axios.get('https://api.github.com/search/repositories', {
    params: { q: query, sort: sort || 'stars', order: 'desc', per_page: 20 },
    headers: {
      'Authorization': `token ${accessToken}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'StarWise'
    },
    timeout: 20000
  });
}

async function buildDiscoverPayload(accessToken) {
  const profile = buildInterestProfile(db);
  const hidden = new Set((store.discoverFeedbackAll() || []).map(n => n.toLowerCase()));
  const starredNames = new Set((db.starredRepos || []).map(r => r.full_name.toLowerCase()));
  const starredIds = new Set((db.starredRepos || []).map(r => r.id));

  const iso = days => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const queries = {
    trending: [
      `created:>=${iso(30)} stars:>=100`,       // new & rising
      `pushed:>=${iso(7)} stars:>=1000`         // hot this week
    ],
    foryou: [
      ...profile.languages.slice(0, 3).map(l => `language:${l.name} stars:>=200`),
      ...profile.tags.slice(0, 4).map(t => `${t.name} in:name,description,readme stars:>=200`)
    ]
  };

  const runSection = async (section, qs) => {
    const results = [];
    for (const q of qs) {
      try {
        const res = await githubSearch(accessToken, q);
        results.push(...(res.data.items || []));
      } catch (e) {
        console.error(`[Discover] query failed (${q}):`, e.response?.status || e.message);
      }
    }
    // dedupe + drop what the user already has or hid
    const seen = new Set();
    const candidates = [];
    for (const item of results) {
      if (!item || seen.has(item.id) || starredIds.has(item.id)) continue;
      if (starredNames.has(item.full_name.toLowerCase()) || hidden.has(item.full_name.toLowerCase())) continue;
      seen.add(item.id);
      candidates.push({
        id: item.id,
        full_name: item.full_name,
        html_url: item.html_url,
        description: item.description || '',
        language: item.language || null,
        stargazers_count: item.stargazers_count || 0,
        forks_count: item.forks_count || 0,
        topics: item.topics || [],
        owner: item.owner ? { login: item.owner.login, avatar_url: item.owner.avatar_url } : null,
        created_at: item.created_at,
        pushed_at: item.pushed_at
      });
    }
    return scoreCandidates(candidates, profile).slice(0, 20);
  };

  const trending = await runSection('trending', queries.trending);
  const foryou = await runSection('foryou', queries.foryou);

  // One AI pass over the union: curate picks + one-line reasons. Falls back
  // to deterministic reasons when the model is unavailable or misbehaves.
  const union = [...trending, ...foryou].filter((c, i, arr) => arr.findIndex(x => x.id === c.id) === i).slice(0, 30);
  let reasons = new Map();
  if (union.length) {
    try {
      const providerName = db.settings?.aiProvider || process.env.DEFAULT_AI_PROVIDER || 'deepseek';
      const provider = createAIProvider(providerName, resolveModel(providerName));
      const raw = await provider.complete(buildCuratePrompt(profile, union), { json: true, maxTokens: 2000 });
      reasons = parseCurateResponse(raw);
    } catch (error) {
      console.error('[Discover] AI curation unavailable:', error.message || error);
    }
  }
  const withReasons = list => list.map(c => ({ ...c, reason: reasons.get(c.id) || fallbackReason(c) }));

  return {
    trending: withReasons(trending),
    foryou: withReasons(foryou),
    profile,
    hidden: store.discoverFeedbackAll()
  };
}

// Cached discovery payload (?refresh=1 forces a refetch). Hidden ("not
// interested") feedback is applied at serve time so it takes effect
// immediately, even on cache hits.
const serveDiscover = (payload, fetchedAt, cached, stale) => {
  const hidden = new Set(store.discoverFeedbackAll());
  const filterHidden = list => (list || []).filter(c => !hidden.has(c.full_name));
  return {
    trending: filterHidden(payload.trending),
    foryou: filterHidden(payload.foryou),
    profile: payload.profile,
    hidden: [...hidden],
    fetchedAt,
    cached,
    ...(stale ? { stale: true } : {})
  };
};

app.get('/api/discover', ensureAuth, async (req, res) => {
  try {
    const cached = store.discoverCacheGet('discover');
    if (cached && req.query.refresh !== '1' &&
        Date.now() - new Date(cached.fetchedAt).getTime() < DISCOVER_TTL_MS) {
      return res.json(serveDiscover(cached.payload, cached.fetchedAt, true, false));
    }
    const payload = await buildDiscoverPayload(req.user.accessToken);
    store.discoverCacheSet('discover', payload);
    res.json(serveDiscover(payload, new Date().toISOString(), false, false));
  } catch (error) {
    // Stale cache beats an error page
    const cached = store.discoverCacheGet('discover');
    if (cached) {
      return res.json(serveDiscover(cached.payload, cached.fetchedAt, true, true));
    }
    console.error('[Discover] failed:', error.message || error);
    res.status(502).json({ error: `Discovery failed: ${error.message}` });
  }
});

// Force refresh (the UI's Refresh button)
app.post('/api/discover/refresh', ensureAuth, async (req, res) => {
  try {
    const payload = await buildDiscoverPayload(req.user.accessToken);
    store.discoverCacheSet('discover', payload);
    res.json(serveDiscover(payload, new Date().toISOString(), false, false));
  } catch (error) {
    console.error('[Discover] refresh failed:', error.message || error);
    res.status(502).json({ error: `Discovery refresh failed: ${error.message}` });
  }
});

// Star from Discover: stars on GitHub AND adds the repo to the collection
app.post('/api/discover/star', ensureAuth, async (req, res) => {
  const candidate = req.body && req.body.candidate;
  if (!candidate || !candidate.full_name || !candidate.id) {
    return res.status(400).json({ error: 'candidate with id and full_name is required' });
  }
  try {
    const githubApi = axios.create({
      baseURL: 'https://api.github.com',
      headers: {
        'Authorization': 'token ' + req.user.accessToken,
        'X-GitHub-Api-Version': '2022-11-28'
      }
    });
    await githubApi.put(`/user/starred/${candidate.full_name}`);

    if (!db.starredRepos.some(r => r.id === candidate.id)) {
      db.starredRepos.push({
        id: candidate.id,
        full_name: candidate.full_name,
        html_url: candidate.html_url,
        description: candidate.description || null,
        stargazers_count: candidate.stargazers_count || 0,
        forks_count: candidate.forks_count || 0,
        language: candidate.language || null,
        fork: false,
        owner: candidate.owner || null,
        starred_at: new Date().toISOString(),
        updated_at: candidate.pushed_at || new Date().toISOString(),
        aiTags: [],
        aiTagsGenerated: false,
        userTags: [],
        listIds: [],
        topics: candidate.topics || [],
        private: false,
        is_template: false,
        default_branch: 'main',
        backup: {
          status: 'none', lastBackup: null, backupCount: 0,
          latestBackupPath: null, latestVersionId: null, fileSize: null,
          lastError: null, versions: [], scheduledUpdates: false, updateInterval: 24
        }
      });
      await saveDb();
    }
    res.json({ success: true, message: `Starred ${candidate.full_name}` });
  } catch (error) {
    console.error('[Discover] star failed:', error.message || error);
    res.status(502).json({ error: `Failed to star ${candidate.full_name}: ${error.message}` });
  }
});

// "Not interested" feedback: hidden from all future discovery results
app.post('/api/discover/feedback', ensureAuth, async (req, res) => {
  const { full_name: fullName, action } = req.body || {};
  if (!fullName) return res.status(400).json({ error: 'full_name is required' });
  if (action === 'hide') store.discoverFeedbackHide(fullName);
  else store.discoverFeedbackShow(fullName);
  res.json({ success: true });
});





// Analytics: Summary Stats
app.get('/api/analytics/summary', ensureAuth, (req, res) => {
  try {
    const repos = db.starredRepos;
    const totalStars = repos.length;

    // 1. Language Distribution
    const languageCounts = {};
    repos.forEach(repo => {
      if (repo.language) {
        languageCounts[repo.language] = (languageCounts[repo.language] || 0) + 1;
      }
    });

    // Sort and get top 10
    const topLanguages = Object.entries(languageCounts)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);

    // 2. Stars over time (monthly buckets for last 12 months)
    const now = new Date();
    const oneYearAgo = new Date();
    oneYearAgo.setMonth(now.getMonth() - 11);

    const activityMap = {}; // "YYYY-MM" -> count

    repos.forEach(repo => {
      if (repo.starred_at) {
        const date = new Date(repo.starred_at);
        if (date >= oneYearAgo) {
          const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
          activityMap[key] = (activityMap[key] || 0) + 1;
        }
      }
    });

    const activityTrend = Object.entries(activityMap)
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // 3. Top Tags
    const tagCounts = {};
    repos.forEach(repo => {
      // Combine user tags and AI tags
      const allTags = new Set([
        ...(repo.userTags || []),
        ...(repo.aiTags || [])
      ]);

      allTags.forEach(tag => {
        if (tag && typeof tag === 'string') {
          const trimmed = tag.trim();
          if (trimmed.length > 0) {
            // Normalize to lowercase to avoid "TypeScript" vs "typescript" splits
            const normalizedTag = trimmed.toLowerCase();
            tagCounts[normalizedTag] = (tagCounts[normalizedTag] || 0) + 1;
          }
        }
      });
    });

    const topTags = Object.entries(tagCounts)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 15);

    // 4. Collection health: what fraction is tagged / listed / backed up
    const countRepos = predicate => repos.filter(predicate).length;
    const health = {
      total: totalStars,
      tagged: countRepos(r => Array.isArray(r.aiTags) && r.aiTags.length > 0),
      listed: countRepos(r => Array.isArray(r.listIds) && r.listIds.length > 0),
      backedUp: countRepos(r => r.backup && r.backup.status === 'success')
    };

    // 5. Lists breakdown: biggest lists + AI-vs-manual split
    const membership = new Map();
    for (const repo of repos) {
      for (const listId of repo.listIds || []) {
        membership.set(String(listId), (membership.get(String(listId)) || 0) + 1);
      }
    }
    const listRows = (db.lists || []).map(l => ({
      id: l.id,
      name: l.name,
      isAIGenerated: !!l.isAIGenerated,
      size: membership.get(String(l.id)) || 0
    }));
    const listsBreakdown = {
      total: listRows.length,
      aiCount: listRows.filter(l => l.isAIGenerated).length,
      manualCount: listRows.filter(l => !l.isAIGenerated).length,
      top: listRows.sort((a, b) => b.size - a.size).slice(0, 10)
    };

    // 6. Top repos leaderboard
    const topRepos = [...repos]
      .sort((a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0))
      .slice(0, 10)
      .map(r => ({
        full_name: r.full_name,
        html_url: r.html_url,
        stargazers_count: r.stargazers_count || 0,
        language: r.language || null,
        avatar_url: (r.owner && r.owner.avatar_url) || null,
        aiTags: (r.aiTags || []).slice(0, 4)
      }));

    // 7. Backup stats
    const backupStatuses = {};
    let lastBackupAt = null;
    for (const r of repos) {
      const status = (r.backup && r.backup.status) || 'none';
      backupStatuses[status] = (backupStatuses[status] || 0) + 1;
      const last = r.backup && r.backup.lastBackup;
      if (last && (!lastBackupAt || last > lastBackupAt)) lastBackupAt = last;
    }
    const backupStats = {
      statuses: backupStatuses,
      successCount: backupStatuses.success || 0,
      errorCount: backupStatuses.error || 0,
      scheduledCount: countRepos(r => r.backup && r.backup.scheduledUpdates === true),
      lastBackupAt
    };

    res.json({
      totalStars,
      topLanguages,
      activityTrend,
      topTags,
      health,
      listsBreakdown,
      topRepos,
      backupStats
    });

  } catch (error) {
    console.error('Analytics Error:', error);
    res.status(500).json({ error: 'Failed to generate analytics' });
  }
});

// Analytics: Activity Trend with Range
app.get('/api/analytics/activity', ensureAuth, (req, res) => {
  try {
    const range = req.query.range || '1y'; // '1m', '1y', 'all'
    const repos = db.starredRepos;
    const now = new Date();
    const activityMap = {};

    let startDate = null;
    let formatKey = null;

    if (range === '1m') {
      // Last 30 days, daily buckets
      startDate = new Date();
      startDate.setDate(now.getDate() - 30);
      formatKey = (date) => date.toISOString().split('T')[0]; // YYYY-MM-DD
    } else if (range === '1y') {
      // Last 12 months, monthly buckets
      startDate = new Date();
      startDate.setMonth(now.getMonth() - 11); // Current month + 11 prev = 12
      startDate.setDate(1); // Start of month
      formatKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`; // YYYY-MM
    } else if (range === 'all') {
      // All time, monthly buckets
      startDate = new Date(0); // Epoch
      formatKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`; // YYYY-MM
    }

    repos.forEach(repo => {
      if (repo.starred_at) {
        const date = new Date(repo.starred_at);
        if (date >= startDate) {
          const key = formatKey(date);
          activityMap[key] = (activityMap[key] || 0) + 1;
        }
      }
    });

    const activityTrend = Object.entries(activityMap)
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));

    res.json(activityTrend);

  } catch (error) {
    console.error('Activity Analytics Error:', error);
    res.status(500).json({ error: 'Failed to generate activity' });
  }
});

// Analytics: Activity Heatmap Data
app.get('/api/analytics/heatmap', ensureAuth, (req, res) => {
  try {
    // Return array of date strings 'YYYY-MM-DD' for every starred repo
    // Frontend calendar chart will count frequency
    const dates = db.starredRepos
      .filter(r => r.starred_at)
      .map(r => r.starred_at.split('T')[0]);

    res.json(dates);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch heatmap data' });
  }
});

// --- AI Auto-Organize Stars into Lists (Background Job) ---
let aiOrganizeState = {
  isRunning: false,
  progress: 0,
  results: null,
  error: null,
  message: ''
};

// Extract the first balanced {...} block (models sometimes wrap JSON in prose
// that contains other braces, which a greedy regex would swallow whole)
function extractJsonBlock(text) {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (esc) { esc = false; continue; }
    if (ch === '\\') { esc = true; continue; }
    if (ch === '"') { inStr = !inStr; continue; }
    if (!inStr) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

const runAIOrganize = async (scope, maxRepos) => {
  aiOrganizeState = { isRunning: true, progress: 10, results: null, error: null, message: 'Fetching repositories...' };
  
  try {
    let repos = db.starredRepos;
    if (scope === 'unorganized') repos = repos.filter(r => !r.listIds || r.listIds.length === 0);
    if (repos.length > maxRepos) repos = repos.slice(0, maxRepos);

    if (repos.length === 0) {
      aiOrganizeState = { isRunning: false, progress: 100, results: [], error: null, message: 'No repositories to organize.' };
      return;
    }

    aiOrganizeState.message = `Analyzing ${repos.length} repositories...`;
    aiOrganizeState.progress = 30;

    const repoData = repos.map(r => ({
      id: r.id,
      name: r.full_name,
      language: r.language || '',
      desc: (r.description || '').substring(0, 100),
      topics: (r.topics || []).slice(0, 3).join(',')
    }));

    const repoLines = repoData.map(r => `${r.id}|${r.name}|${r.language}|${r.desc}|${r.topics}`).join('\n');

    const prompt = `You are an expert software developer helping organize GitHub starred repositories into meaningful thematic lists.
Given the following ${repos.length} repositories (format: ID|name|language|description|topics), suggest 5-12 meaningful list categories and assign EVERY repository to exactly one list.
Repositories:
${repoLines}
Rules:
- Every repository ID must appear in exactly one list's repos array
- Create 5-12 lists with concise names (2-4 words)
- Suggest a suitable hex color for each list
- Group repos by domain/purpose, not just language
- Output a single syntactically valid JSON object; separate every array element with a comma
Return ONLY valid JSON in this exact format:
{"lists": [{"name": "List Name", "color": "#hex", "repos": [id1, id2]}]}
`;

    const providerName = db.settings?.aiProvider || 'gemini';

    aiOrganizeState.progress = 50;

    // Same provider pipeline as tagging: the model comes from the
    // per-provider map, and nvidia/opencode work here too (they used to
    // throw "Unknown AI provider").
    const aiProvider = createAIProvider(providerName, resolveModel(providerName));
    const rawText = await aiProvider.complete(prompt, { json: true, maxTokens: 8000 });

    aiOrganizeState.progress = 90;
    aiOrganizeState.message = 'Processing AI response...';

    // Tolerant extraction: strip fences, take the balanced JSON block, and
    // fall back to regex salvage so one bad comma never loses a whole batch
    const cleaned = rawText.replace(/^```(?:json)?\n?/i, '').replace(/\n?```$/i, '').trim();
    let parsed = null;
    const block = extractJsonBlock(cleaned);
    if (block) {
      try { parsed = JSON.parse(block); } catch (e) { /* salvage below */ }
    }
    if (!parsed || !Array.isArray(parsed.lists)) {
      const lists = [];
      const salvage = /"name"\s*:\s*"([^"]+)"[\s\S]*?"repos"\s*:\s*\[([^\]]*)\]/g;
      let m;
      while ((m = salvage.exec(cleaned))) {
        const ids = [...new Set((m[2].match(/\d+/g) || []).map(Number))];
        if (ids.length) lists.push({ name: m[1], repos: ids });
      }
      if (lists.length) parsed = { lists };
    }
    if (!parsed || !Array.isArray(parsed.lists)) {
      throw new Error('could not parse any lists from the organize response');
    }

    const enrichedLists = (parsed.lists || []).map(list => ({
      name: list.name,
      color: list.color || '#6366f1',
      repos: (list.repos || []).map(id => {
        const repo = db.starredRepos.find(r => r.id === id);
        return repo ? { id: repo.id, full_name: repo.full_name, description: repo.description, language: repo.language } : null;
      }).filter(Boolean)
    }));

    aiOrganizeState = { isRunning: false, progress: 100, results: enrichedLists, error: null, message: 'Done' };
  } catch (error) {
    let errorMsg = error.message;
    console.error('[AI Organize Background] Error:', errorMsg);
    
    // Detailed HTTP error logging and custom user messages
    // (SDK errors expose .status; axios errors expose .response.status)
    const httpStatus = error.response?.status || error.status;
    if (httpStatus) {
      console.error(`[AI Organize Background] HTTP Status: ${httpStatus}`);
      if (error.response) {
        console.error(`[AI Organize Background] HTTP Data:`, JSON.stringify(error.response.data));
      }

      if (httpStatus === 429) {
        errorMsg = 'Rate limit exceeded. Please wait a moment and try again, or switch AI models.';
      } else if (httpStatus === 402) {
        errorMsg = 'Insufficient AI provider credits. Please top up your account or switch AI models.';
      } else if (httpStatus === 403) {
        errorMsg = 'Access denied by AI provider. Please check your API key.';
      } else {
        errorMsg = `AI Provider returned HTTP ${httpStatus}: ${errorMsg}`;
      }
    } else if (errorMsg.includes('socket hang up') || errorMsg.includes('timeout') || errorMsg.includes('timed out')) {
      errorMsg = 'AI Provider timed out or dropped the connection. Try analyzing fewer repositories or switching AI models.';
    }
    
    aiOrganizeState = { isRunning: false, progress: 0, results: null, error: errorMsg, message: 'Failed' };
  }
};

app.post('/api/ai/organize', ensureAuth, (req, res) => {
  if (aiOrganizeState.isRunning) {
    return res.status(409).json({ message: 'An organize process is already running.' });
  }
  const { scope = 'unorganized', maxRepos = 100 } = req.body;
  
  // Start background job
  runAIOrganize(scope, maxRepos);
  res.status(202).json({ message: 'Organization process started.' });
});

app.get('/api/ai/organize/status', ensureAuth, (req, res) => {
  res.json(aiOrganizeState);
});

app.post('/api/ai/organize/clear', ensureAuth, (req, res) => {
  aiOrganizeState = { isRunning: false, progress: 0, results: null, error: null, message: '' };
  res.json({ success: true });
});
// Apply AI-suggested organization (create lists + assign repos)
app.post('/api/ai/organize/apply', ensureAuth, async (req, res) => {
  const { lists } = req.body; // [{ name, color, repos: [{ id, ... }] }]
  if (!lists || !Array.isArray(lists)) {
    return res.status(400).json({ error: 'Invalid payload' });
  }

  try {
    let created = 0;
    let assigned = 0;

    for (const listDef of lists) {
      if (!listDef.name || !listDef.repos?.length) continue;

      // Create or find existing list
      const slug = listDef.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      let list = db.lists.find(l => l.id === slug || l.name.toLowerCase() === listDef.name.toLowerCase());

      if (!list) {
        let finalSlug = slug;
        let counter = 1;
        while (db.lists.some(l => l.id === finalSlug)) {
          finalSlug = `${slug}-${counter++}`;
        }
        list = { id: finalSlug, name: listDef.name, color: listDef.color || null, gistId: null, autoSync: false, isAIGenerated: true };
        db.lists.push(list);
        created++;
      }

      // Assign repos to list
      for (const repoInfo of listDef.repos) {
        const repo = db.starredRepos.find(r => r.id === repoInfo.id);
        if (!repo) continue;
        if (!Array.isArray(repo.listIds)) repo.listIds = [];
        if (!repo.listIds.includes(list.id)) {
          repo.listIds.push(list.id);
          assigned++;
        }
      }
    }

    db.lists.sort((a, b) => a.name.localeCompare(b.name));
    await saveDb();

    res.json({ success: true, created, assigned });
  } catch (error) {
    console.error('[AI Organize Apply] Error:', error.message);
    res.status(500).json({ error: 'Failed to apply organization.' });
  }
});

app.post('/api/ai/start-generate-all-tags', ensureAuth, (req, res) => {

  if (tagGenerationState.isRunning || activeTagRun) {
    return res.status(409).json({ message: 'A tag generation process is already running.' });
  }
  // Fire and forget - don't await this
  runTagGeneration();
  res.status(202).json({ message: 'Tag generation process started.' });
});

// Get tag generation status for progress polling
app.get('/api/ai/tags/status', ensureAuth, (req, res) => {
  res.json({
    isRunning: tagGenerationState.isRunning,
    progress: tagGenerationState.progress,
    total: tagGenerationState.total,
    status: tagGenerationState.status,
    message: tagGenerationState.message,
    lastError: tagGenerationState.lastError
  });
});

// Resume tag generation after rate limit pause
app.post('/api/ai/tags/resume', ensureAuth, (req, res) => {
  if (tagGenerationState.status === 'paused_rate_limit' || tagGenerationState.status === 'paused') {
    tagGenerationState.status = 'running';
    tagGenerationState.message = 'Resuming generation...';
    tagGenerationState.lastError = null;
    res.json({ success: true, message: 'Tag generation resumed.' });
  } else if (!tagGenerationState.isRunning) {
    res.status(400).json({ error: 'No tag generation process is running.' });
  } else {
    res.status(400).json({ error: 'Tag generation is not paused.' });
  }
});

// Cancel tag generation
app.post('/api/ai/tags/cancel', ensureAuth, (req, res) => {
  if (tagGenerationState.isRunning || tagGenerationState.status === 'paused' || tagGenerationState.status === 'paused_rate_limit') {
    tagGenerationState.status = 'cancelled';
    tagGenerationState.isRunning = false;
    tagGenerationState.message = `Cancelled after ${tagGenerationState.progress} of ${tagGenerationState.total} repositories.`;
    // Detach the still-running loop (it may be awaiting an AI call): it will
    // notice it is no longer the active run at its next checkpoint and exit
    // without touching state or tagging anything else.
    activeTagRun = null;
    console.log(`[AI Tags] Generation cancelled by user at ${tagGenerationState.progress}/${tagGenerationState.total}.`);
    res.json({ success: true, message: 'Tag generation cancelled.' });
  } else {
    res.status(400).json({ error: 'No active tag generation to cancel.' });
  }
});

// Lists CRUD
app.get('/api/lists', ensureAuth, (req, res) => {
  const listsWithCounts = db.lists.map(list => ({
    ...list,
    repoCount: db.starredRepos.filter(repo => repo.listIds && repo.listIds.includes(list.id)).length
  }));
  res.json(listsWithCounts);
});

// Create a new list
app.post('/api/lists', ensureAuth, async (req, res) => {
  const { name, color } = req.body;
  const trimmedName = name ? name.trim() : '';
  if (!trimmedName) {
    return res.status(400).json({ error: 'Name required' });
  }

  if (db.lists.some(l => l.name.toLowerCase() === trimmedName.toLowerCase())) {
    return res.status(409).json({ error: 'A list with this name already exists.' });
  }

  try {
    const slug = generateSlug(trimmedName);
    const newList = { 
      id: slug, 
      name: trimmedName,
      color: color || null,
      gistId: req.body.gistId || null
    };

    db.lists.push(newList);
    db.lists.sort((a, b) => a.name.localeCompare(b.name));
    await saveDb();

    res.status(201).json(newList);
  } catch (error) {
    console.error('Failed to create local list:', error);
    res.status(500).json({ error: 'Failed to create list.' });
  }
});

app.put('/api/lists/:id', ensureAuth, async (req, res) => {
  const listId = req.params.id;
  const { name, color } = req.body;
  const trimmedName = name ? name.trim() : '';

  const listToUpdate = db.lists.find(l => l.id === listId);
  if (!listToUpdate) {
    return res.status(404).json({ error: 'List not found' });
  }

  if (trimmedName) {
    if (db.lists.some(l => l.id !== listId && l.name.toLowerCase() === trimmedName.toLowerCase())) {
      return res.status(409).json({ error: 'A list with this name already exists.' });
    }
    listToUpdate.name = trimmedName;
  }
  
  if (color !== undefined) {
    listToUpdate.color = color;
  }
  
  if (req.body.gistId !== undefined) {
    listToUpdate.gistId = req.body.gistId;
  }

  if (req.body.autoSync !== undefined) {
    listToUpdate.autoSync = req.body.autoSync;
  }

  if (req.body.isAIGenerated !== undefined) {
    listToUpdate.isAIGenerated = req.body.isAIGenerated;
  }

  db.lists.sort((a, b) => a.name.localeCompare(b.name));
  await saveDb();

  res.json(listToUpdate);
});

// Merge one list into another
app.post('/api/lists/:id/merge', ensureAuth, async (req, res) => {
  const targetId = req.params.id;
  const { sourceId } = req.body;

  if (!sourceId || sourceId === targetId) {
    return res.status(400).json({ error: 'Invalid source list ID' });
  }

  const targetList = db.lists.find(l => l.id === targetId);
  const sourceList = db.lists.find(l => l.id === sourceId);

  if (!targetList || !sourceList) {
    return res.status(404).json({ error: 'One or both lists not found' });
  }

  try {
    // 1. Move all repos from source to target
    let movedCount = 0;
    db.starredRepos.forEach(repo => {
      if (repo.listIds && repo.listIds.includes(sourceId)) {
        // Remove sourceId
        repo.listIds = repo.listIds.filter(id => id !== sourceId);
        // Add targetId if not already present
        if (!repo.listIds.includes(targetId)) {
          repo.listIds.push(targetId);
        }
        movedCount++;
      }
    });

    // 2. Delete source list
    db.lists = db.lists.filter(l => l.id !== sourceId);

    await saveDb();
    res.json({ success: true, movedCount });
  } catch (error) {
    console.error('Merge failed:', error);
    res.status(500).json({ error: 'Failed to merge lists' });
  }
});

// Toggle Auto-Sync for a list
app.post('/api/lists/:id/auto-sync', ensureAuth, async (req, res) => {
  const listId = req.params.id;
  const { enabled } = req.body;
  const list = db.lists.find(l => l.id === listId);

  if (!list) return res.status(404).json({ error: 'List not found' });
  
  try {
    list.autoSync = enabled;
    await saveDb();
    
    // If enabled and has gistId, trigger initial sync
    if (enabled && list.gistId) {
      syncListToGist(listId, req.user.accessToken).catch(err => 
        console.error(`Initial auto-sync failed for list ${listId}:`, err.message)
      );
    }
    
    res.json(list);
  } catch (error) {
    console.error('Failed to toggle auto-sync:', error);
    res.status(500).json({ error: 'Failed to update auto-sync settings.' });
  }
});


app.delete('/api/lists/:id', ensureAuth, async (req, res) => {
  const listId = req.params.id;
  const listIndex = db.lists.findIndex(l => l.id === listId);

  if (listIndex === -1) {
    return res.status(404).json({ error: 'List not found' });
  }

  db.lists.splice(listIndex, 1);

  db.starredRepos.forEach(repo => {
    if (repo.listIds && repo.listIds.includes(listId)) {
      repo.listIds = repo.listIds.filter(id => id !== listId);
    }
  });

  await saveDb();
  res.status(204).send();
});

// Bulk delete lists
app.post('/api/lists/bulk-delete', ensureAuth, async (req, res) => {
  const { type, ids } = req.body;
  
  if (ids && Array.isArray(ids)) {
    db.lists = db.lists.filter(l => !ids.includes(l.id));
    db.starredRepos.forEach(repo => {
      if (repo.listIds) {
        repo.listIds = repo.listIds.filter(id => !ids.includes(id));
      }
    });
  } else if (type === 'ai' || type === 'manual') {
    const isAi = type === 'ai';
    const listsToDelete = db.lists.filter(l => !!l.isAIGenerated === isAi).map(l => l.id);
    db.lists = db.lists.filter(l => !!l.isAIGenerated !== isAi);
    db.starredRepos.forEach(repo => {
      if (repo.listIds) {
        repo.listIds = repo.listIds.filter(id => !listsToDelete.includes(id));
      }
    });
  } else {
    return res.status(400).json({ error: 'Provide type or ids to delete' });
  }

  await saveDb();
  res.json({ success: true });
});



// Add/remove a repo from a list (toggle)
app.post('/api/repos/:id/move', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const { listId: listToToggle } = req.body;
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) {
    return res.status(404).json({ error: 'Repo not found' });
  }

  try {
    if (!Array.isArray(repo.listIds)) {
      repo.listIds = repo.listId ? [repo.listId] : [];
      delete repo.listId;
    }

    const listIndex = repo.listIds.indexOf(listToToggle);
    if (listIndex > -1) {
      repo.listIds.splice(listIndex, 1);
    } else {
      repo.listIds.push(listToToggle);
    }

    await saveDb();
    
    // Handle Auto-Sync if enabled
    const list = db.lists.find(l => l.id === listToToggle);
    if (list && list.autoSync && list.gistId) {
      console.log(`Auto-syncing list "${list.name}" after repo move...`);
      const action = listIndex > -1 ? 'remove' : 'add';
      syncListToGist(list.id, req.user.accessToken, repo, action).catch(err => 
        console.error(`Auto-sync failed for list ${list.id}:`, err.message)
      );
    }

    res.json(repo);

  } catch (error) {
    console.error('Failed to move repo locally:', error);
    res.status(500).json({ error: 'Failed to move repository.' });
  }
});

// Add a user tag to a repo
app.post('/api/repos/:id/tags', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const { tag } = req.body;
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) return res.status(404).json({ error: 'Repo not found' });
  if (!tag) return res.status(400).json({ error: 'Tag cannot be empty' });
  if (!repo.userTags) repo.userTags = [];
  if (!repo.userTags.includes(tag)) {
    repo.userTags.push(tag);
    await saveDb();
  }
  res.json(repo);
});

// Delete a user tag from a repo
app.delete('/api/repos/:id/tags', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const { tag } = req.body;
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) return res.status(404).json({ error: 'Repo not found' });
  if (!tag) return res.status(400).json({ error: 'Tag cannot be empty' });
  if (repo.userTags) {
    const initialLength = repo.userTags.length;
    repo.userTags = repo.userTags.filter(t => t !== tag);
    if (repo.userTags.length < initialLength) {
      await saveDb();
    }
  }
  res.json(repo);
});

// Export/Import Routes
// Full export serializes the live in-memory state - the same source the API
// serves and saveDb() persists. The old res.sendFile(dbPath) streamed db.json
// off disk, which does not exist once SQLite owns the data (v1.5.0+):
// db.json is only the one-time legacy import source / rollback copy, and a
// production container never has /data/db.json at all - so "Full Export"
// failed with 404/500 there. JSON.stringify works for both backends.
app.get('/api/export', ensureAuth, (req, res) => {
  res.setHeader('Content-disposition', 'attachment; filename=starwise_backup.json');
  res.setHeader('Content-type', 'application/json');
  res.send(JSON.stringify(db, null, 2));
});

app.post('/api/import', ensureAuth, async (req, res) => {
  const data = req.body; // The whole body is the JSON data from the file

  if (!data || typeof data !== 'object') {
    return res.status(400).json({ error: 'Invalid import data. Expected a JSON object.' });
  }

  // Basic validation: check for expected top-level keys
  const expectedKeys = ['starredRepos', 'lists'];
  const hasKeys = expectedKeys.every(key => key in data);

  if (!hasKeys || !Array.isArray(data.starredRepos) || !Array.isArray(data.lists)) {
    return res.status(400).json({ error: 'Invalid data format. Must be an object with "starredRepos" and "lists" arrays.' });
  }

  try {
    // Overwrite the db object and save it.
    db = data;
    // Re-initialize backup structures in case the imported data doesn't have them
    initializeBackupStructures();
    await saveDb();
    res.json({ success: true, message: 'Data imported successfully.' });
  } catch (error) {
    console.error('Error importing data:', error);
    res.status(500).json({ error: 'Failed to import data.' });
  }
});

app.post('/api/export/selective', ensureAuth, (req, res) => {
  const { listIds } = req.body;

  if (!listIds || !Array.isArray(listIds) || listIds.length === 0) {
    return res.status(400).json({ error: 'Invalid request. Please provide an array of listIds.' });
  }

  const filteredLists = db.lists.filter(list => listIds.includes(list.id));
  const filteredRepos = db.starredRepos.filter(repo =>
    repo.listIds && repo.listIds.some(listId => listIds.includes(listId))
  );

  const exportData = {
    lists: filteredLists,
    starredRepos: filteredRepos,
  };

  res.setHeader('Content-disposition', 'attachment; filename=starwise_selective_backup.json');
  res.setHeader('Content-type', 'application/json');
  res.send(JSON.stringify(exportData, null, 2));
});

// Get latest release for a repo
app.get('/api/repos/:id/latest-release', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) {
    return res.status(404).json({ error: 'Repo not found' });
  }

  // Check cache validity (24 hours)
  const CACHE_DURATION = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const lastCheck = repo.latestReleaseCheckedAt ? new Date(repo.latestReleaseCheckedAt).getTime() : 0;
  const isCacheValid = (now - lastCheck) < CACHE_DURATION;

  // If cached and valid, return it
  if (repo.latestReleaseTag !== undefined && isCacheValid) {
    return res.json({ latestReleaseTag: repo.latestReleaseTag });
  }

  const githubApi = axios.create({
    baseURL: 'https://api.github.com',
    headers: {
      'Authorization': 'token ' + req.user.accessToken,
      'X-GitHub-Api-Version': '2022-11-28',
      'Accept': 'application/vnd.github.v3+json'
    }
  });

  try {
    const releaseResponse = await githubApi.get(`/repos/${repo.full_name}/releases/latest`);
    let releaseTag = null;
    if (releaseResponse.data && releaseResponse.data.tag_name) {
      releaseTag = releaseResponse.data.tag_name;
    }
    repo.latestReleaseTag = releaseTag; // Update the repo object
    repo.latestReleaseCheckedAt = new Date().toISOString();
    await saveDb(); // Save the update
    res.json({ latestReleaseTag: releaseTag });
  } catch (error) {
    if (error.response && error.response.status === 404) {
      // 404 means no releases, which is valid. We can cache this null result.
      repo.latestReleaseTag = null; // Explicitly set to null to prevent refetching
      repo.latestReleaseCheckedAt = new Date().toISOString();
      await saveDb();
      return res.json({ latestReleaseTag: null });
    }
    console.error(`Error fetching latest release for ${repo.full_name}:`, error.message);
    res.status(500).json({ error: 'Failed to fetch latest release' });
  }
});

// Backup endpoints
app.post('/api/repos/:id/backup', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) {
    return res.status(404).json({ error: 'Repository not found' });
  }

  try {
    // Ensure backup object exists with proper structure
    if (!repo.backup) {
      repo.backup = {
        status: 'none',
        lastBackup: null,
        backupCount: 0,
        latestBackupPath: null,
        latestVersionId: null,
        fileSize: null,
        lastError: null,
        versions: [],
        scheduledUpdates: false,
        updateInterval: 24
      };
      console.log(`Initialized backup structure for repository ${repo.full_name}`);
    }

    // Update backup status to in_progress
    repo.backup.status = 'in_progress';
    await saveDb();

    // Create backup
    const backupInfo = await createRepoBackup(repo, req.user.accessToken);

    if (backupInfo && backupInfo.skipped) {
      // RESET status to success if skipped
      repo.backup.status = 'success';
      repo.backup.lastError = null;
      await saveDb();

      return res.json({
        success: true,
        message: 'Backup skipped: Version already exists.',
        backup: repo.backup
      });
    }

    // Clean up old backups (keep only last 3)
    await cleanupOldBackups(repo.full_name.replace('/', '-'));

    // Update repository backup metadata with version tracking
    const newVersion = {
      versionId: backupInfo.timestamp,
      filename: backupInfo.filename,
      path: backupInfo.path,
      size: backupInfo.size,
      createdAt: backupInfo.timestamp,
      metadataPath: backupInfo.metadataPath,
      fileSize: `${(backupInfo.size / 1024 / 1024).toFixed(1)} MB`
    };

    // Add to versions array (keep only last 3)
    if (!repo.backup.versions) {
      repo.backup.versions = [];
    }
    repo.backup.versions.unshift(newVersion); // Add to beginning (most recent first)

    // Keep only last 3 versions
    if (repo.backup.versions.length > 3) {
      repo.backup.versions = repo.backup.versions.slice(0, 3);
    }

    // Update backup object without overwriting - preserve all fields
    repo.backup.status = 'success';
    repo.backup.lastBackup = backupInfo.timestamp;
    repo.backup.backupCount = (repo.backup.backupCount || 0) + 1;
    repo.backup.latestBackupPath = backupInfo.path;
    repo.backup.latestVersionId = backupInfo.timestamp;
    repo.backup.fileSize = `${(backupInfo.size / 1024 / 1024).toFixed(1)} MB`;
    repo.backup.lastError = null; // Clear any previous error
    repo.backup.scheduledUpdates = true; // Enable automatic updates
    repo.backup.updateInterval = 24; // Check every 24 hours

    await saveDb();

    // Start scheduled backup updates for this repo
    startScheduledBackup(repo.id, 24, req.user.accessToken, true); // Run immediate check since user explicitly created it

    res.json({
      success: true,
      message: 'Backup created successfully. Scheduled updates enabled.',
      backup: repo.backup
    });

  } catch (error) {
    console.error('Backup error:', error);

    // Update backup status to error (with error handling)
    try {
      // Ensure backup object exists before setting error status
      if (!repo.backup) {
        repo.backup = {
          status: 'none',
          lastBackup: null,
          backupCount: 0,
          latestBackupPath: null,
          latestVersionId: null,
          fileSize: null,
          lastError: null,
          versions: [],
          scheduledUpdates: false,
          updateInterval: 24
        };
      }
      repo.backup.status = 'error';
      repo.backup.lastError = error.message;
      await saveDb();
    } catch (dbError) {
      console.error('Error updating backup status in database:', dbError);
      // Continue with response even if DB update fails
    }

    res.status(500).json({
      error: 'Failed to create backup',
      details: error.message,
      repoId: repo.id,
      repoName: repo.full_name
    });
  }
});

app.get('/api/repos/:id/backup-status', ensureAuth, (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) {
    return res.status(404).json({ error: 'Repository not found' });
  }

  res.json({
    hasBackup: repo.backup && repo.backup.status === 'success',
    status: repo.backup ? repo.backup.status : 'none',
    lastBackup: repo.backup ? repo.backup.lastBackup : null,
    backupCount: repo.backup ? repo.backup.backupCount : 0,
    fileSize: repo.backup ? repo.backup.fileSize : null,
    versions: repo.backup ? repo.backup.versions : [],
    latestVersionId: repo.backup ? repo.backup.latestVersionId : null
  });
});

// Get all backups for a repository
app.get('/api/repos/:id/backups', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) {
    return res.status(404).json({ error: 'Repository not found' });
  }

  try {
    const repoName = repo.full_name.replace('/', '-');
    const backups = await getRepoBackups(repoName);

    res.json({
      repoName: repo.full_name,
      repoId: repo.id,
      backups: backups,
      totalBackups: backups.length
    });
  } catch (error) {
    console.error('Error getting backups:', error);
    res.status(500).json({ error: 'Failed to get backups' });
  }
});

// Enable/disable scheduled backup updates
app.post('/api/repos/:id/schedule-backup', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const { enabled = true, intervalHours = 24 } = req.body;
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) {
    return res.status(404).json({ error: 'Repository not found' });
  }

  try {
    if (enabled) {
      scheduleBackupUpdate(repo, req.user.accessToken, intervalHours);
      repo.backup.scheduledUpdates = true;
      repo.backup.updateInterval = intervalHours;
    } else {
      stopScheduledBackup(repoId);
      repo.backup.scheduledUpdates = false;
    }

    await saveDb();

    res.json({
      success: true,
      message: enabled ? 'Scheduled backup updates enabled' : 'Scheduled backup updates disabled',
      scheduledUpdates: repo.backup.scheduledUpdates,
      updateInterval: repo.backup.updateInterval
    });
  } catch (error) {
    console.error('Error managing scheduled backup:', error);
    res.status(500).json({ error: 'Failed to manage scheduled backup' });
  }
});

// Enable auto-updates for a backup
app.post('/api/repos/:id/backup/enable-auto-updates', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) {
    return res.status(404).json({ error: 'Repository not found' });
  }

  if (!repo.backup || repo.backup.status === 'none') {
    return res.status(400).json({ error: 'No backup exists for this repository' });
  }

  try {
    const intervalHours = repo.backup.updateInterval || 24;
    startScheduledBackup(repo.id, intervalHours, req.user.accessToken);
    repo.backup.scheduledUpdates = true;

    await saveDb();

    res.json({
      success: true,
      message: 'Auto-updates enabled',
      scheduledUpdates: true
    });
  } catch (error) {
    console.error('Error enabling auto-updates:', error);
    res.status(500).json({ error: 'Failed to enable auto-updates' });
  }
});

// Get all repositories with backups (for Backups tab)
app.get('/api/backups', ensureAuth, (req, res) => {
  const reposWithBackups = db.starredRepos
    .filter(r => r.backup && r.backup.status !== 'none')
    .map(r => ({
      id: r.id,
      full_name: r.full_name,
      html_url: r.html_url,
      description: r.description,
      language: r.language,
      backup: r.backup
    }));

  res.json(reposWithBackups);
});

// Toggle backup schedule
app.patch('/api/repos/:id/backup/schedule', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  const { enabled } = req.body;
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo || !repo.backup) return res.status(404).json({ error: 'Repository or backup not found' });

  try {
    repo.backup.scheduledUpdates = enabled;

    if (enabled) {
      // Start/Restart schedule (default 24h)
      startScheduledBackup(repoId, repo.backup.updateInterval || 24, req.user.accessToken);
    } else {
      stopScheduledBackup(repoId);
    }

    await saveDb();
    res.json({ success: true, enabled: repo.backup.scheduledUpdates });
  } catch (error) {
    console.error('Error toggling backup schedule:', error);
    res.status(500).json({ error: 'Failed to update schedule' });
  }
});

// Delete or disable backups
app.delete('/api/repos/:id/backup', ensureAuth, async (req, res) => {
  console.log('DELETE /api/repos/:id/backup called', req.params.id, req.query);
  const repoId = parseInt(req.params.id, 10);
  const deleteFiles = req.query.deleteFiles === 'true';
  const resetRecord = req.query.resetRecord === 'true'; // New param to clear DB record
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) return res.status(404).json({ error: 'Repository not found' });

  try {
    // Stop schedule
    stopScheduledBackup(repoId);

    // Conditionally delete files
    if (deleteFiles) {
      const repoName = repo.full_name.replace('/', '-');
      const repoBackupDir = path.join(backupDir, repoName);

      if (existsSync(repoBackupDir)) {
        await fs.rm(repoBackupDir, { recursive: true, force: true });
      }
    }

    // Update backup object
    repo.backup.scheduledUpdates = false;

    // Reset record if requested (Forget) OR if deleting files (Delete All)
    if (resetRecord || deleteFiles) {
      repo.backup = {
        status: 'none',
        lastBackup: null,
        backupCount: 0,
        latestBackupPath: null,
        latestVersionId: null,
        fileSize: null,
        lastError: null,
        versions: [],
        scheduledUpdates: false,
        updateInterval: 24
      };
    }

    await saveDb();

    let message = 'Automatic backups disabled.';
    if (deleteFiles) message = 'Backups deleted and disabled.';
    else if (resetRecord) message = 'Backup record removed, files preserved.';

    res.json({ success: true, message });
  } catch (error) {
    console.error('Error deleting backups:', error);
    res.status(500).json({ error: 'Failed to delete backups' });
  }



});
// --- Database (Lists & Settings) Backups ---

// List all DB backups
app.get('/api/backups/db', ensureAuth, async (req, res) => {
  try {
    const files = await fs.readdir(dbBackupDir);
    const backups = [];
    for (const file of files) {
      if (file.endsWith('.json') || file.endsWith('.db')) {
        const filePath = path.join(dbBackupDir, file);
        const stats = await fs.stat(filePath);
        // .db = new SQLite snapshot, .json = legacy copy - both inspectable
        const counts = inspectBackup(filePath);
        backups.push({
          filename: file,
          size: stats.size,
          createdAt: stats.birthtime,
          isAuto: file.startsWith('db-auto-'),
          listCount: counts.listCount,
          repoCount: counts.repoCount
        });
      }
    }
    res.json(backups.sort((a, b) => b.createdAt - a.createdAt));
  } catch (error) {
    console.error('Error listing DB backups:', error);
    res.status(500).json({ error: 'Failed to list database backups' });
  }
});

// Create a new DB backup (Manual)
app.post('/api/backups/db', ensureAuth, async (req, res) => {
  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `db-manual-${timestamp}.db`;
    const destPath = path.join(dbBackupDir, filename);
    store.backupTo(destPath);
    res.json({ success: true, filename });
  } catch (error) {
    console.error('Error creating DB backup:', error);
    res.status(500).json({ error: 'Failed to create database backup' });
  }
});

// Download a DB backup file
app.get('/api/backups/db/:filename/download', ensureAuth, (req, res) => {
  // basename(): the param is URL-decoded after routing, so %2F could turn it
  // into a path and escape the backup directory - keep it a plain file name.
  const filename = path.basename(req.params.filename);
  const filePath = path.join(dbBackupDir, filename);
  
  if (!existsSync(filePath)) {
    return res.status(404).json({ error: 'Backup file not found' });
  }
  
  res.download(filePath, filename);
});

// Restore from a DB backup
app.post('/api/backups/db/:filename/restore', ensureAuth, async (req, res) => {
  // basename(): the param is URL-decoded after routing, so %2F could turn it
  // into a path and escape the backup directory - keep it a plain file name.
  const filename = path.basename(req.params.filename);
  const backupPath = path.join(dbBackupDir, filename);
  
  if (!existsSync(backupPath)) {
    return res.status(404).json({ error: 'Backup file not found' });
  }

  try {
    if (/\.db$/i.test(filename)) {
      // SQLite snapshot: swap the file in and reload the working state
      db = store.replaceWithFile(backupPath);
    } else {
      // Legacy JSON copy: import it (running the JSON upgrade chain first)
      const content = JSON.parse(await fs.readFile(backupPath, 'utf8'));
      if (!content.starredRepos || !content.lists) {
        return res.status(400).json({ error: 'Invalid backup file structure' });
      }
      db = content;
      await runDatabaseMigrations();
      store.importAll(db);
      db = store.loadAll();
    }
    await saveDb();
    restartScheduledBackups();
    res.json({ success: true, message: 'Database restored successfully' });
  } catch (error) {
    console.error('Error restoring DB backup:', error);
    res.status(500).json({ error: 'Failed to restore database backup' });
  }
});

// Delete a DB backup
app.delete('/api/backups/db/:filename', ensureAuth, async (req, res) => {
  // basename(): the param is URL-decoded after routing, so %2F could turn it
  // into a path and escape the backup directory - keep it a plain file name.
  const filename = path.basename(req.params.filename);
  const backupPath = path.join(dbBackupDir, filename);
  
  if (!existsSync(backupPath)) {
    return res.status(404).json({ error: 'Backup file not found' });
  }

  try {
    await fs.unlink(backupPath);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting DB backup:', error);
    res.status(500).json({ error: 'Failed to delete database backup' });
  }
});

// Download a specific backup version
app.get('/api/repos/:id/backup/:filename', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  // basename(): the param is URL-decoded after routing, so %2F could turn it
  // into a path and escape the backup directory - keep it a plain file name.
  const filename = path.basename(req.params.filename);
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) return res.status(404).json({ error: 'Repository not found' });

  const repoName = repo.full_name.replace('/', '-');
  const filePath = path.join(backupDir, repoName, filename);

  if (!existsSync(filePath)) {
    return res.status(404).json({ error: 'Backup file not found' });
  }

  res.download(filePath, filename);
});

// Delete a specific backup version
app.delete('/api/repos/:id/backup/:filename', ensureAuth, async (req, res) => {
  const repoId = parseInt(req.params.id, 10);
  // basename(): the param is URL-decoded after routing, so %2F could turn it
  // into a path and escape the backup directory - keep it a plain file name.
  const filename = path.basename(req.params.filename);
  const repo = db.starredRepos.find(r => r.id === repoId);

  if (!repo) return res.status(404).json({ error: 'Repository not found' });

  try {
    const repoName = repo.full_name.replace('/', '-');
    const filePath = path.join(backupDir, repoName, filename);
    const metadataPath = filePath.replace('.zip', '.json').replace('backup-', 'metadata-');

    if (existsSync(filePath)) {
      await fs.unlink(filePath);
    }
    if (existsSync(metadataPath)) {
      await fs.unlink(metadataPath);
    }

    // Update versions array in DB
    if (repo.backup && repo.backup.versions) {
      repo.backup.versions = repo.backup.versions.filter(v => v.filename !== filename);

      // Update latest version info if we deleted the latest one
      if (repo.backup.versions.length > 0) {
        const latest = repo.backup.versions[0];
        repo.backup.lastBackup = latest.createdAt;
        repo.backup.latestBackupPath = latest.path;
        repo.backup.latestVersionId = latest.versionId;
        repo.backup.fileSize = latest.fileSize;
      } else {
        repo.backup.status = 'none';
        repo.backup.lastBackup = null;
        repo.backup.latestBackupPath = null;
        repo.backup.latestVersionId = null;
        repo.backup.fileSize = null;
      }

      await saveDb();
    }

    res.json({ success: true, message: 'Backup version deleted', backup: repo.backup });
  } catch (error) {
    console.error('Error deleting backup version:', error);
    res.status(500).json({ error: 'Failed to delete backup version' });
  }
});

// Import GitHub lists from extension
app.post('/api/lists/import-github', ensureAuth, async (req, res) => {
  const { lists } = req.body;

  if (!lists || !Array.isArray(lists)) {
    return res.status(400).json({ error: 'Invalid lists data' });
  }

  try {
    let createdLists = 0;
    let totalRepos = 0;
    const results = [];

    for (const listData of lists) {
      const { name, repos, description = '' } = listData;

      if (!name || !repos || !Array.isArray(repos)) {
        console.warn('Skipping invalid list:', listData);
        continue;
      }

      let targetListId;
      let isNewList = false;

      // Check if list already exists
      const existingList = db.lists.find(l => l.name.toLowerCase() === name.toLowerCase());

      if (existingList) {
        targetListId = existingList.id;
        console.log(`List "${name}" already exists (ID: ${targetListId}), updating repos...`);
      } else {
        targetListId = generateSlug(name);
        const newList = {
          id: targetListId,
          name: name,
          description: description
        };
        db.lists.push(newList);
        createdLists++;
        isNewList = true;
        console.log(`Created new list "${name}" (ID: ${targetListId})`);
      }

      // Add repos to the list
      let addedReposCount = 0;

      for (const repoName of repos) {
        const cleanRepoName = repoName.trim();
        let repo = db.starredRepos.find(r => r.full_name.toLowerCase() === cleanRepoName.toLowerCase());



        // If repo doesn't exist in our DB, try to fetch it from GitHub
        if (!repo) {

          try {
            // Create a temporary API client with the user's token
            const githubApi = axios.create({
              baseURL: 'https://api.github.com',
              headers: {
                'Authorization': 'token ' + req.user.accessToken,
                'X-GitHub-Api-Version': '2022-11-28'
              }
            });

            const { data } = await githubApi.get(`/repos/${cleanRepoName}`);

            repo = {
              id: data.id,
              node_id: data.node_id,
              name: data.name,
              full_name: data.full_name,
              private: data.private,
              html_url: data.html_url,
              description: data.description,
              fork: data.fork,
              url: data.url,
              created_at: data.created_at,
              updated_at: data.updated_at,
              pushed_at: data.pushed_at,
              homepage: data.homepage,
              size: data.size,
              stargazers_count: data.stargazers_count,
              watchers_count: data.watchers_count,
              language: data.language,
              forks_count: data.forks_count,
              open_issues_count: data.open_issues_count,
              master_branch: data.default_branch,
              default_branch: data.default_branch,
              score: data.score,
              owner: {
                login: data.owner.login,
                id: data.owner.id,
                avatar_url: data.owner.avatar_url,
                html_url: data.owner.html_url
              },
              topics: data.topics || [],
              listIds: []
            };

            db.starredRepos.push(repo);

          } catch (err) {
            console.error(`Failed to fetch repo ${cleanRepoName}:`, err.message);
            // Skip this repo if we can't fetch it
            continue;
          }
        }

        if (repo) {
          if (!repo.listIds) repo.listIds = [];
          if (!repo.listIds.includes(targetListId)) {
            repo.listIds.push(targetListId);
            addedReposCount++;
            totalRepos++;
          }
        }
      }

      results.push({
        name,
        status: isNewList ? 'created' : 'updated',
        repos: addedReposCount,
        totalInList: repos.length
      });
    }

    // Sort lists alphabetically
    db.lists.sort((a, b) => a.name.localeCompare(b.name));

    await saveDb();

    res.json({
      success: true,
      createdLists,
      totalRepos,
      results
    });

  } catch (error) {
    console.error('Error importing GitHub lists:', error);
    res.status(500).json({ error: 'Failed to import lists' });
  }
});

// --- Share My Stack Endpoints ---

// Generate Markdown for a list or all repos
app.post('/api/share/markdown', ensureAuth, (req, res) => {
  const { listId, includeDescription = true, includeTags = true } = req.body;

  let reposToShare = db.starredRepos;
  let title = 'My StarWise Stack';

  // Filter by list if provided
  if (listId && listId !== 'all') {
    const list = db.lists.find(l => l.id === listId);
    if (list) {
      reposToShare = reposToShare.filter(r => r.listIds && r.listIds.includes(listId));
      title = `${list.name} Stack`;
    }
  }

  // Generate Markdown
  let markdown = `# ${title} Stack\n\nGenerated by [StarWise](https://github.com/hamzamix/StarWise)\n\n`;

  if (reposToShare.length === 0) {
    markdown += `*No repositories found in this stack.*\n`;
  } else {
    reposToShare.forEach(repo => {
      markdown += `### [${repo.full_name}](${repo.html_url})\n`;
      if (includeDescription && repo.description) {
        markdown += `${repo.description}\n\n`;
      }

      if (includeTags) {
        const tags = [...(repo.userTags || []), ...(repo.aiTags || [])];
        if (tags.length > 0) {
          markdown += `**Tags:** ${tags.map(t => `\`${t}\``).join(', ')}\n\n`;
        }
      }
      markdown += `---\n`;
    });
  }

  res.json({ markdown });
});

// Publish to GitHub Gist
app.post('/api/share/gist', ensureAuth, async (req, res) => {
  const { content, description, isPublic = false } = req.body;

  if (!content) {
    return res.status(400).json({ error: 'Content is required' });
  }

  try {
    const githubApi = axios.create({
      baseURL: 'https://api.github.com',
      headers: {
        'Authorization': 'token ' + req.user.accessToken,
        'X-GitHub-Api-Version': '2022-11-28'
      }
    });

    const response = await githubApi.post('/gists', {
      description: description || 'Created with StarWise',
      public: isPublic,
      files: {
        'starwise-stack.md': {
          content: content
        }
      }
    });
    console.log('[ShareGist] Created new Gist:', response.data.id, '- file: starwise-stack.md');

    // If listId is provided, save the gistId to the list
    if (req.body.listId) {
      const list = db.lists.find(l => l.id === req.body.listId);
      if (list) {
        list.gistId = response.data.id;
        await saveDb();
      }
    }

    res.json({
      success: true,
      html_url: response.data.html_url,
      id: response.data.id
    });

  } catch (error) {
    console.error('Gist creation failed:', error.response ? error.response.data : error.message);
    res.status(500).json({
      error: 'Failed to create Gist. Please ensure you have re-logged in to grant Gist permissions.'
    });
  }
});

// Sync helper function
async function syncListToGist(listId, accessToken, repo = null, action = null) {
  const list = db.lists.find(l => l.id === listId);
  if (!list || !list.gistId) {
    console.log(`[GistSync] Skipping - list "${listId}" has no gistId`);
    return;
  }

  console.log(`[GistSync] START - list: "${list.name}", gistId: ${list.gistId}, action: ${action || 'none'}, repo: ${repo?.full_name || 'none'}`);

  const githubApi = axios.create({
    baseURL: 'https://api.github.com',
    headers: {
      'Authorization': 'token ' + accessToken,
      'X-GitHub-Api-Version': '2022-11-28'
    }
  });

  // 1. Always fetch the existing Gist to get its actual filename
  const gistResponse = await githubApi.get(`/gists/${list.gistId}`);
  const files = gistResponse.data.files;
  const fileNames = Object.keys(files);

  console.log(`[GistSync] Gist files found: [${fileNames.join(', ')}]`);

  if (fileNames.length === 0) {
    console.error(`[GistSync] ERROR - Gist ${list.gistId} has no files.`);
    return;
  }

  // Use whatever file is actually in the Gist — prefer starwise-stack.md if it exists
  const targetFileName = files['starwise-stack.md'] ? 'starwise-stack.md' : fileNames[0];
  console.log(`[GistSync] Target file selected: "${targetFileName}"`);
  let content = files[targetFileName].content;

  // 2. Modify content
  if (repo && action === 'add') {
    if (!content.includes(`[${repo.full_name}]`)) {
      let repoBlock = `\n### [${repo.full_name}](${repo.html_url})\n`;
      if (repo.description) repoBlock += `${repo.description}\n\n`;
      const tags = [...(repo.userTags || []), ...(repo.aiTags || [])];
      if (tags.length > 0) repoBlock += `**Tags:** ${tags.map(t => `\`${t}\``).join(', ')}\n\n`;
      repoBlock += `---\n`;
      if (!content.endsWith('\n')) content += '\n';
      content += repoBlock;
      console.log(`[GistSync] Appended repo block for "${repo.full_name}"`);
    } else {
      console.log(`[GistSync] Repo "${repo.full_name}" already in Gist, skipping append`);
    }
  } else if (repo && action === 'remove') {
    const blocks = content.split(/(?=\n?###\s)/);
    content = blocks.filter(block => !block.includes(`[${repo.full_name}]`)).join('');
    console.log(`[GistSync] Removed repo block for "${repo.full_name}"`);
  } else {
    // Manual/full sync: regenerate the entire markdown file using current local database repos for the list
    console.log(`[GistSync] Regenerating full markdown for list "${list.name}" (manual/full sync)`);
    const reposInList = db.starredRepos.filter(r => r.listIds && r.listIds.includes(listId));
    
    let newContent = `# ${list.name} Stack\n\nGenerated by [StarWise](https://github.com/hamzamix/StarWise)\n\n`;
    if (reposInList.length === 0) {
      newContent += `*No repositories found in this stack.*\n`;
    } else {
      reposInList.forEach(r => {
        newContent += `### [${r.full_name}](${r.html_url})\n`;
        if (r.description) newContent += `${r.description}\n\n`;
        const tags = [...(r.userTags || []), ...(r.aiTags || [])];
        if (tags.length > 0) newContent += `**Tags:** ${tags.map(t => `\`${t}\``).join(', ')}\n\n`;
        newContent += `---\n`;
      });
    }
    content = newContent;
  }


  // 3. PATCH only the one file that already exists — no extra keys, no nulls
  console.log(`[GistSync] Sending PATCH to gistId ${list.gistId} for file "${targetFileName}"`);
  await githubApi.patch(`/gists/${list.gistId}`, {
    files: {
      [targetFileName]: {
        content: content
      }
    }
  });
  console.log(`[GistSync] DONE`);
}

// Sync an existing Gist with current list content
app.post('/api/lists/:id/sync-gist', (req, _res, next) => {
  console.log(`[PRE-AUTH] sync-gist called for listId="${req.params.id}" | isAuthenticated=${req.isAuthenticated()} | user=${req.user?.displayName || 'none'}`);
  next();
}, ensureAuth, async (req, res) => {
  console.log(`[ENDPOINT HIT] /api/lists/${req.params.id}/sync-gist`);
  try {
    await syncListToGist(req.params.id, req.user.accessToken);
    res.json({ success: true });
  } catch (error) {
    console.error('Gist sync failed:', error.response ? error.response.data : error.message);
    res.status(500).json({ error: 'Failed to sync Gist.' });
  }
});

// Serve static files from the React app.
// ../public holds the built SPA in the Docker image; ../dist is where
// `npm run build` writes it for local runs - serving both means
// http://localhost:4000 works without Docker too.
app.use(express.static(path.join(__dirname, '../public')));
app.use(express.static(path.join(__dirname, '../dist')));

// The "catchall" handler: for any request that doesn't
// match one of the API routes above, send back the app's index.html file.
// Preference order: public/index.html (Docker) -> dist/index.html (local
// build) -> root index.html (dev HTML; only useful behind the Vite server).
app.get('*', (req, res) => {
  const candidates = [
    path.join(__dirname, '../public/index.html'),
    path.join(__dirname, '../dist/index.html'),
    path.join(__dirname, '../index.html'),
  ];
  const found = candidates.find(p => existsSync(p)) || candidates[candidates.length - 1];
  res.set('Cache-Control', 'no-store');
  return res.sendFile(found);
});

const startServer = async () => {
  try {
    await loadDb();
  } catch (error) {
    console.error('💥 Fatal: could not load the database. Refusing to start with empty data.', error);
    process.exit(1);
  }
  startAutoDbBackupTimer();
  app.listen(PORT, () => console.log(`Backend listening on http://localhost:${PORT}`));
}

startServer();
