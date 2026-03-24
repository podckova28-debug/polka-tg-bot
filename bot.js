// ─── ПОЛКА Telegram Bot v4 ───

import { Telegraf } from 'telegraf';
import { setupContent } from './modules/content.js';
import { setupMonitor } from './modules/monitor.js';
import { setupUsers }   from './modules/users.js';
import { setupMrr }     from './modules/mrr.js';
import { setupNews }    from './modules/news.js';

export const BOT_TOKEN      = process.env.TG_BOT_TOKEN;
export const CHANNEL_ID     = process.env.TG_CHANNEL_ID;
export const ADMIN_ID       = String(process.env.TG_ADMIN_ID);
export const CLAUDE_API_KEY = process.env.CLAUDE_API_KEY;
export const SUPABASE_URL   = process.env.SUPABASE_URL   || '';
export const SUPABASE_KEY   = process.env.SUPABASE_ANON_KEY || '';
export const BACKEND_URL    = process.env.BACKEND_URL    || 'https://polka-backend-production.up.railway.app';

if (!BOT_TOKEN || !CHANNEL_ID || !ADMIN_ID || !CLAUDE_API_KEY) {
  console.error('Missing env: TG_BOT_TOKEN, TG_CHANNEL_ID, TG_ADMIN_ID, CLAUDE_API_KEY');
  process.exit(1);
}

export const bot = new Telegraf(BOT_TOKEN);

// ─── Безопасная отправка с Markdown (fallback на plain text) ───
export async function safeSendMd(chatId, text, extra = {}) {
  try {
    return await bot.telegram.sendMessage(chatId, text, { parse_mode: 'Markdown', ...extra });
  } catch {
    const plain = text.replace(/[*_`\[\]]/g, '');
    return await bot.telegram.sendMessage(chatId, plain, extra);
  }
}

// ─── Общий хелпер Claude ───
export async function callClaude(prompt, system = null, maxTokens = 1024) {
  const body = {
    model: 'claude-haiku-4-5-20251001',
    max_tokens: maxTokens,
    messages: [{ role: 'user', content: prompt }],
  };
  if (system) body.system = system;
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': CLAUDE_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(`Claude ${res.status}: ${err?.error?.message || 'unknown'}`);
  }
  const data = await res.json();
  return data.content?.[0]?.text?.trim() || '';
}

// ─── Supabase хелпер (общий) ───
export async function supabaseFetch(path) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` }
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}`);
  return res.json();
}

// ─── Регистрируем модули ───
setupContent(bot);
setupMonitor(bot);
setupUsers(bot);
setupMrr(bot);
setupNews(bot);

// ─── /start и /help ───
bot.command(['start', 'help'], async (ctx) => {
  const isAdmin = String(ctx.from.id) === ADMIN_ID;
  if (isAdmin) {
    await safeSendMd(ctx.chat.id,
      `*ПОЛКА бот v4*\n\n` +
      `*Контент:*\n` +
      `/generate [tip|feature|market] — A/B генерация\n` +
      `/post — плановая генерация\n` +
      `/stats — статистика постов\n` +
      `/digest — дайджест недели\n\n` +
      `*Пользователи:*\n` +
      `/newusers — новые платящие за 7 дней\n` +
      `/broadcast <текст> — рассылка\n\n` +
      `*Финансы:*\n` +
      `/mrr — текущая выручка\n` +
      `/revenue — детальный отчёт\n\n` +
      `*Мониторинг:*\n` +
      `/health — статус backend\n` +
      `/status — статус бота\n\n` +
      `*Новости WB:*\n` +
      `/wbnews — последние новости WB`
    );
  } else {
    await ctx.reply(
      `Привет! Я бот ПОЛКИ — AI-агента для продавцов Wildberries.\n\n` +
      `Задай вопрос о продукте — отвечу. Или установи расширение бесплатно:\n` +
      `👉 Найди в Chrome Web Store: ПОЛКА WB`
    );
  }
});

// ─── Запуск ───
bot.launch().then(() => {
  console.log('[bot] ПОЛКА v4 запущен');
  safeSendMd(ADMIN_ID, `*ПОЛКА бот v4 запущен*\nВсе модули активны.`).catch(() => {});
});

process.once('SIGINT',  () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
