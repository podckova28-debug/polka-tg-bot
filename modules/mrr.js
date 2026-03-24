// ─── Модуль: Финансы v4 ───
import { ADMIN_ID, SUPABASE_URL, supabaseFetch } from '../bot.js';

const PRO_PRICE = 2990;
const MAX_PRICE = 4990;

async function calcMrr() {
  const rows = await supabaseFetch('licenses?is_active=eq.true&select=plan,created_at,expires_at');
  if (!rows) return null;
  const now = new Date();
  const active = rows.filter(r => !r.expires_at || new Date(r.expires_at) > now);
  const proCount = active.filter(r => r.plan === 'pro').length;
  const maxCount = active.filter(r => r.plan === 'max').length;
  const mrr = proCount * PRO_PRICE + maxCount * MAX_PRICE;
  const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
  const newPro = active.filter(r => r.plan === 'pro' && r.created_at >= since30).length;
  const newMax = active.filter(r => r.plan === 'max' && r.created_at >= since30).length;
  const in30 = new Date(Date.now() + 30 * 86400000).toISOString();
  const expiring = active.filter(r => r.expires_at && r.expires_at <= in30);
  const churnRisk = expiring.filter(r => r.plan === 'pro').length * PRO_PRICE +
                    expiring.filter(r => r.plan === 'max').length * MAX_PRICE;
  return { proCount, maxCount, total: active.length, mrr, arr: mrr * 12, newPro, newMax,
           newMrr: newPro * PRO_PRICE + newMax * MAX_PRICE, churnRisk, expiringCount: expiring.length };
}

export function setupMrr(bot) {
  bot.command('mrr', async (ctx) => {
    if (String(ctx.from.id) !== ADMIN_ID) return;
    if (!SUPABASE_URL) { await ctx.reply('Supabase не настроен'); return; }
    try {
      const m = await calcMrr();
      if (!m) { await ctx.reply('Нет данных'); return; }
      await ctx.reply(
        `MRR: ${m.mrr.toLocaleString('ru')} руб\nARR: ${m.arr.toLocaleString('ru')} руб\n\n` +
        `Активных: ${m.total} (Pro: ${m.proCount}, Max: ${m.maxCount})\n\n` +
        `За 30 дней:\n  Новых Pro: +${m.newPro} (+${(m.newPro * PRO_PRICE).toLocaleString('ru')} руб)\n` +
        `  Новых Max: +${m.newMax} (+${(m.newMax * MAX_PRICE).toLocaleString('ru')} руб)\n` +
        `  Новый MRR: +${m.newMrr.toLocaleString('ru')} руб\n\n` +
        `Риск оттока (30 дн): ${m.expiringCount} users, -${m.churnRisk.toLocaleString('ru')} руб`
      );
    } catch (e) { await ctx.reply(`Ошибка: ${e.message}`); }
  });

  bot.command('revenue', async (ctx) => {
    if (String(ctx.from.id) !== ADMIN_ID) return;
    if (!SUPABASE_URL) { await ctx.reply('Supabase не настроен'); return; }
    try {
      const m = await calcMrr();
      if (!m) { await ctx.reply('Нет данных'); return; }
      const rows = await supabaseFetch('licenses?select=plan,created_at&order=created_at.asc');
      const byMonth = {};
      for (const r of (rows || [])) {
        const month = r.created_at.slice(0, 7);
        if (!byMonth[month]) byMonth[month] = { pro: 0, max: 0 };
        if (r.plan === 'pro') byMonth[month].pro++;
        if (r.plan === 'max') byMonth[month].max++;
      }
      const months = Object.entries(byMonth).slice(-6);
      const monthLines = months.map(([mo, v]) => {
        const rev = v.pro * PRO_PRICE + v.max * MAX_PRICE;
        return `${mo}: ${v.pro + v.max} users, ${rev.toLocaleString('ru')} руб`;
      }).join('\n');

      await ctx.reply(
        `Детальный отчёт\n\nMRR: ${m.mrr.toLocaleString('ru')} руб\nARR: ${m.arr.toLocaleString('ru')} руб\n\n` +
        `По месяцам:\n${monthLines || 'Нет данных'}\n\n` +
        `ARPU Pro: ${PRO_PRICE} руб/мес\nARPU Max: ${MAX_PRICE} руб/мес\n` +
        `LTV (18м) Pro: ${(PRO_PRICE * 18).toLocaleString('ru')} руб\nLTV (18м) Max: ${(MAX_PRICE * 18).toLocaleString('ru')} руб`
      );
    } catch (e) { await ctx.reply(`Ошибка: ${e.message}`); }
  });
}
