// ─── Модуль: Мониторинг v4 ───
import { ADMIN_ID, SUPABASE_URL, BACKEND_URL, supabaseFetch } from '../bot.js';

let lastUserCheck = new Date().toISOString();
let backendWasDown = false;

function startUserMonitor(bot) {
  if (!SUPABASE_URL) { console.log('[monitor] Supabase не настроен'); return; }
  setInterval(async () => {
    try {
      const rows = await supabaseFetch(
        `licenses?created_at=gte.${lastUserCheck}&is_active=eq.true&select=email,plan,created_at&order=created_at.desc`
      );
      lastUserCheck = new Date().toISOString();
      for (const r of (rows || [])) {
        const planLabel = r.plan === 'max' ? 'Max' : 'Pro';
        const dt = new Date(r.created_at).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        await bot.telegram.sendMessage(ADMIN_ID, `Новый платящий! ${planLabel} — ${r.email} (${dt})`);
      }
    } catch (e) { console.error('[monitor] users:', e.message); }
  }, 10 * 60 * 1000);
  console.log('[monitor] Новые платящие (каждые 10 мин)');
}

function startBackendMonitor(bot) {
  setInterval(async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/health`, { signal: AbortSignal.timeout(8000) });
      const data = await res.json();
      if (!data.ok) throw new Error('ok: false');
      if (backendWasDown) {
        backendWasDown = false;
        await bot.telegram.sendMessage(ADMIN_ID, `Backend восстановлен`);
      }
    } catch (e) {
      if (!backendWasDown) {
        backendWasDown = true;
        await bot.telegram.sendMessage(ADMIN_ID, `Backend недоступен! ${e.message}\n${BACKEND_URL}`);
      }
    }
  }, 5 * 60 * 1000);
  console.log('[monitor] Backend health (каждые 5 мин)');
}

function startExpiryMonitor(bot) {
  if (!SUPABASE_URL) return;
  setInterval(async () => {
    const now = new Date();
    if (now.getUTCHours() !== 6 || now.getUTCMinutes() !== 0) return;
    try {
      const in3days = new Date(Date.now() + 3 * 86400000).toISOString();
      const tomorrow = new Date(Date.now() + 86400000).toISOString();
      const rows = await supabaseFetch(
        `licenses?expires_at=gte.${tomorrow}&expires_at=lte.${in3days}&is_active=eq.true&select=email,plan,expires_at`
      );
      if (!rows?.length) return;
      const lines = rows.map(r => {
        const dt = new Date(r.expires_at).toLocaleString('ru', { day: 'numeric', month: 'short' });
        return `${r.plan === 'max' ? 'Max' : 'Pro'} ${r.email} — истекает ${dt}`;
      });
      await bot.telegram.sendMessage(ADMIN_ID, `Подписки истекают (${rows.length}):\n\n${lines.join('\n')}`);
    } catch (e) { console.error('[monitor] expiry:', e.message); }
  }, 60 * 1000);
  console.log('[monitor] Истекающие подписки (09:00 МСК)');
}

export function setupMonitor(bot) {
  startUserMonitor(bot);
  startBackendMonitor(bot);
  startExpiryMonitor(bot);

  bot.command('newusers', async (ctx) => {
    if (String(ctx.from.id) !== ADMIN_ID) return;
    if (!SUPABASE_URL) { await ctx.reply('Supabase не настроен'); return; }
    try {
      const since = new Date(Date.now() - 7 * 86400000).toISOString();
      const rows = await supabaseFetch(
        `licenses?created_at=gte.${since}&is_active=eq.true&select=email,plan,created_at&order=created_at.desc&limit=20`
      );
      if (!rows?.length) { await ctx.reply('За 7 дней новых платящих нет.'); return; }
      const lines = rows.map(r => {
        const dt = new Date(r.created_at).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        return `${r.plan === 'max' ? 'Max' : 'Pro'} ${r.email} — ${dt}`;
      });
      await ctx.reply(`Новые платящие за 7 дней (${rows.length}):\n\n${lines.join('\n')}`);
    } catch (e) { await ctx.reply(`Ошибка: ${e.message}`); }
  });

  bot.command('health', async (ctx) => {
    if (String(ctx.from.id) !== ADMIN_ID) return;
    try {
      const start = Date.now();
      const res = await fetch(`${BACKEND_URL}/health`, { signal: AbortSignal.timeout(8000) });
      const data = await res.json();
      const ms = Date.now() - start;
      await ctx.reply(`Backend: ${data.ok ? 'OK' : 'Проблема'}\nВерсия: ${data.version || '—'}\nПинг: ${ms}ms`);
    } catch (e) { await ctx.reply(`Backend недоступен: ${e.message}`); }
  });

  bot.command('status', async (ctx) => {
    if (String(ctx.from.id) !== ADMIN_ID) return;
    await ctx.reply(
      `Бот работает\n\nBackend: ${backendWasDown ? 'недоступен' : 'OK'}\nSupabase: ${SUPABASE_URL ? 'настроен' : 'нет'}\nПоследняя проверка: ${new Date(lastUserCheck).toLocaleString('ru')}`
    );
  });
}
