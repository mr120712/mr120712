#!/usr/bin/env node
// @polsia:user-owned — Solco AI performance review, run by a Render Cron Job (no public port).
// Measures the live site, runs 7 specialist agents + 1 lead agent (MWAPI key 1 and key 2 first,
// then your private FreeLLMAPI, then Solco's reserve) and prints the report; optionally sends it to
// Telegram. Exit codes: 0 report produced · 1 configuration refused · 2 no AI backend answered.
import { readFile, writeFile } from 'node:fs/promises';
import process from 'node:process';
import {
  collectFlutter,
  FLUTTER_LEAD_PROMPT,
  FLUTTER_SPECIALISTS,
  FLUTTER_SUBJECT,
} from './flutter-review.mjs';
import {
  backendsFrom,
  chat,
  chunks,
  measure,
  redact,
  renderReport,
  resolveAutoModels,
  runReview,
} from './lib.mjs';
import {
  collectLoginWall,
  LOGIN_WALL_LEAD_PROMPT,
  LOGIN_WALL_SPECIALISTS,
  LOGIN_WALL_SUBJECT,
} from './login-wall-review.mjs';
import {
  AD_LEAD_PROMPT,
  AD_SPECIALISTS,
  AD_SYSTEM,
  collectAdFacts,
  parseStoryboard,
} from './tiktok-ad.mjs';
import { collectWorker, WORKER_SPECIALISTS, WORKER_SUBJECT } from './worker-review.mjs';

const env = process.env;
const secrets = [
  env.MAGNETAPI_API_KEY,
  env.MWAPI_API_KEY,
  env.MWAPI_API_KEY_2,
  env.FREELLMAPI_PRIVATE_KEY,
  env.SOLCO_RESERVE_KEY,
  env.FREELLMAPI_API_KEY,
  env.FREELLMAPI_TOKEN,
  env.TELEGRAM_BOT_TOKEN,
].filter(Boolean);
const log = (...parts) => console.log(redact(parts.join(' '), secrets));

async function sendTelegram(text) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chat = env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chat) return;
  for (const part of chunks(text)) {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: part, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(20_000),
    }).catch((error) => ({ ok: false, status: error?.name }));
    if (!res.ok) log(`telegram: invio non riuscito (${res.status})`);
  }
}

async function main() {
  let backends;
  try {
    const config = backendsFrom(env);
    backends = config.backends;
    for (const warning of config.warnings) log(`config: ${warning}`);
  } catch (error) {
    log(`config: ${error.message}`);
    return 1;
  }
  // «measure»: only the site measurements, no AI (e.g. REVIEW_PAGES=/piani,/,/search,/ to see whether
  // a slow page is slow every time or only on its first, cold request).
  if (env.REVIEW_TARGET?.trim() === 'measure') {
    const pages = env.REVIEW_PAGES?.split(',')
      .map((p) => p.trim())
      .filter((p) => p.startsWith('/'));
    const m = await measure({ ...(pages?.length ? { pages } : {}), apis: [], maxAssets: 0 });
    log(`gate: ${m.gate.gateMs ?? '-'} ms, difficoltà ${m.gate.difficulty ?? '-'}`);
    for (const p of m.pages) {
      log(
        `misura: ${p.path.padEnd(10)} ${p.status} ttfb=${p.ttfbMs} ms totale=${p.totalMs} ms ${p.bytes ?? '-'} B cache=${p.headers?.['x-vercel-cache'] ?? '-'}${p.headers?.['x-solco-gate'] ? ' GATE' : ''}`,
      );
    }
    return 0;
  }
  // «models»: only list what each key unlocks (models-only check, nothing measured, no agent runs).
  const listOnly = env.REVIEW_TARGET?.trim() === 'models';
  const resolved = await resolveAutoModels(
    listOnly
      ? backends.map((b) =>
          b.name === 'magnetapi' || b.name.startsWith('mwapi') ? { ...b, model: 'auto' } : b,
        )
      : backends,
  );
  for (const note of resolved.notes) log(`modelli: ${note}`);
  if (listOnly) {
    // A tiny real request per model (5 tokens): listed is not the same as answering.
    let answering = 0;
    for (const backend of resolved.backends) {
      const started = Date.now();
      try {
        const { text } = await chat([{ role: 'user', content: 'Rispondi solo: ok' }], [backend], {
          attempts: 1,
          maxTokens: 5,
          timeoutMs: 45_000,
        });
        answering += 1;
        log(
          `prova: ${backend.name} ${backend.model} ✅ risponde in ${Date.now() - started} ms («${text.slice(0, 20)}»)`,
        );
      } catch (error) {
        log(
          `prova: ${backend.name} ${backend.model} ❌ ${error.message.replace(/^all AI backends failed /, '')}`,
        );
      }
    }
    return answering > 0 ? 0 : 2;
  }
  backends = resolved.backends;
  if (backends.length === 0) {
    log('config: nessun backend con un modello utilizzabile');
    return 2;
  }
  log(`backend: ${backends.map((b) => `${b.name} (${b.model})`).join(' → ')}`);

  // «security-fix»: one agent receives a security finding (FIX_FINDING) and ONE repository file
  // (FIX_FILE) and answers with the corrected file. Nothing is applied: a person reviews the answer.
  if (env.REVIEW_TARGET?.trim() === 'security-fix') {
    const path = env.FIX_FILE?.trim() ?? '';
    const finding = env.FIX_FINDING?.trim() ?? '';
    if (
      !/^[A-Za-z0-9._/-]+$/.test(path) ||
      path.startsWith('/') ||
      path.split('/').includes('..')
    ) {
      log('config: FIX_FILE deve essere un percorso relativo del repository');
      return 1;
    }
    if (!finding) {
      log('config: FIX_FINDING è vuoto');
      return 1;
    }
    let source;
    try {
      source = await readFile(new URL(`../../${path}`, import.meta.url), 'utf8');
    } catch {
      log(`config: file non trovato: ${path}`);
      return 1;
    }
    const system =
      'You are a senior application-security engineer. You receive one security finding and the full ' +
      'source of the file it points to. Fix the vulnerability with the smallest correct change, keep ' +
      'behaviour, comments and language (Italian comments stay Italian) otherwise unchanged, and do not ' +
      'introduce new dependencies. Answer with: (1) one short paragraph explaining the fix; (2) the COMPLETE ' +
      'corrected file in a single fenced code block. Never invent APIs; if something cannot be fixed ' +
      'safely in this file, say so instead.';
    const started = Date.now();
    let answer;
    try {
      answer = await chat(
        [
          { role: 'system', content: system },
          { role: 'user', content: `Finding:\n${finding}\n\nFile: ${path}\n\n${source}` },
        ],
        backends,
        { maxTokens: 9000, timeoutMs: 240_000 },
      );
    } catch (error) {
      log(`agente: ${error.message}`);
      return 2;
    }
    const report = `Correzione di sicurezza — ${path} [${answer.backend} · ${answer.model}] in ${Math.round((Date.now() - started) / 1000)} s\n\n${answer.text}`;
    log(report);
    if (env.REPORT_FILE?.trim())
      await writeFile(env.REPORT_FILE.trim(), `${redact(report, secrets)}\n`);
    return 0;
  }

  // REVIEW_TARGET: «site» (default, 7 agents on the live site) or «ytdlp-worker» (4 agents on the
  // worker's code and live /health).
  const target = env.REVIEW_TARGET?.trim() || 'site';
  const common = {
    concurrency: Number(env.AGENT_CONCURRENCY) || 2,
    language: env.REPORT_LANGUAGE?.trim() || 'italiano',
  };
  let measurements;
  let options;
  let title;
  if (target === 'ytdlp-worker') {
    measurements = await collectWorker({ root: new URL('../../', import.meta.url) });
    log(
      `misure: worker /health ${measurements.healthTiming.status ?? measurements.healthTiming.error} in ${measurements.healthTiming.totalMs} ms, app.py ${measurements.files.app.length} caratteri`,
    );
    options = {
      ...common,
      specialists: WORKER_SPECIALISTS,
      subject: WORKER_SUBJECT,
      clipChars: 24_000,
      maxTokens: 1400,
    };
    title = 'Worker yt-dlp — revisione prestazioni';
  } else if (target === 'login-wall') {
    measurements = await collectLoginWall({ root: new URL('../../', import.meta.url) });
    const chars = Object.values(measurements.files).reduce((n, text) => n + text.length, 0);
    log(
      `codice: ${Object.keys(measurements.files).length} file del muro di login, ${measurements.routeCount} route /api mappate, ${chars} caratteri${measurements.missing.length ? `, mancanti: ${measurements.missing.join(', ')}` : ''}`,
    );
    options = {
      ...common,
      specialists: LOGIN_WALL_SPECIALISTS,
      subject: LOGIN_WALL_SUBJECT,
      leadPrompt: LOGIN_WALL_LEAD_PROMPT,
      clipChars: 60_000,
      maxTokens: 1600,
      leadMaxTokens: 2600,
    };
    title = 'Muro di login — revisione sicurezza (anti-aggiramento)';
  } else if (target === 'android-app') {
    measurements = await collectFlutter({ root: new URL('../../', import.meta.url) });
    const chars = Object.values(measurements.files).reduce((n, text) => n + text.length, 0);
    log(
      `codice: ${Object.keys(measurements.files).length} file dell'app Flutter, ${chars} caratteri${measurements.missing.length ? `, mancanti: ${measurements.missing.join(', ')}` : ''}`,
    );
    options = {
      ...common,
      specialists: FLUTTER_SPECIALISTS,
      subject: FLUTTER_SUBJECT,
      leadPrompt: FLUTTER_LEAD_PROMPT,
      clipChars: 56_000,
      maxTokens: 1600,
      leadMaxTokens: 2600,
    };
    title = 'App Android (Flutter) — revisione prestazioni';
  } else if (target === 'tiktok-ad') {
    measurements = await collectAdFacts({ root: new URL('../../', import.meta.url) });
    log(
      `fatti: ${measurements.facts.sections.length} sezioni, ${Object.keys(measurements.screens).length} schermi, Pro in vendita: ${measurements.facts.proOnSale}`,
    );
    options = {
      ...common,
      specialists: AD_SPECIALISTS,
      system: AD_SYSTEM,
      leadPrompt: AD_LEAD_PROMPT,
      clipChars: 12_000,
      maxTokens: 1400,
      leadMaxTokens: 2200,
    };
    title = 'Solco — spot TikTok';
  } else if (target === 'site') {
    const pages = env.REVIEW_PAGES?.split(',')
      .map((p) => p.trim())
      .filter((p) => p.startsWith('/'));
    measurements = await measure({ ...(pages?.length ? { pages } : {}) });
    log(
      `misure: ${measurements.pages.length} pagine, ${measurements.assets.length} file JS/CSS, ${measurements.apis.length} API`,
    );
    options = common;
    title = 'Solco — revisione prestazioni';
  } else {
    log(
      `config: REVIEW_TARGET sconosciuto (${target}): usa site, ytdlp-worker, android-app, login-wall, tiktok-ad, security-fix, models o measure`,
    );
    return 1;
  }

  let review;
  try {
    review = await runReview(measurements, backends, options);
  } catch (error) {
    log(`agenti: ${error.message}`);
    return 2;
  }
  const report = renderReport(measurements, review, title);
  log(report);
  // The ad's storyboard, validated, as a separate file the renderer reads (STORYBOARD_FILE).
  if (target === 'tiktok-ad') {
    try {
      const storyboard = parseStoryboard(review.lead.text);
      log(`storyboard: ${storyboard.scenes.length} scene, ${storyboard.durationSeconds} s`);
      log(`STORYBOARD_JSON ${JSON.stringify(storyboard)}`);
      if (env.STORYBOARD_FILE?.trim())
        await writeFile(env.STORYBOARD_FILE.trim(), `${JSON.stringify(storyboard, null, 2)}\n`);
    } catch (error) {
      log(error.message);
      return 2;
    }
  }
  // GitHub Actions / other runners: also write the report to a file (REPORT_FILE), already redacted.
  if (env.REPORT_FILE?.trim())
    await writeFile(env.REPORT_FILE.trim(), `${redact(report, secrets)}\n`);
  await sendTelegram(report);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    log(`errore inatteso: ${error?.message ?? error}`);
    process.exit(2);
  },
);
