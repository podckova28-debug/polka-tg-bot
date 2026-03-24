// ─── Модуль: Новости WB v4 ───
import { Markup } from 'telegraf';
import { callClaude, ADMIN_ID, CHANNEL_ID } from '../bot.js';

const seenNewsIds = new Set();
const newsCache = new Map(); // msgId → { news, reaction }

async function fetchWbNews() {
  // WB публичный RSS
  try {
    const res = await fetch('https://www.wildberries.ru/services/rss', { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const xml = await res.text();
      const items = [];
      const itemRegex = /<item>([\s\S]*?)<\/item>/g;
      let match;
      while ((match = itemRegex.exec(xml)) !== null) {
        const item = match[1];
        const title = (/<title><!\[CDATA\[(.*?)\]\]><\/title>/.exec(item) || /<title>(.*?)<\/title>/.exec(item))?.[1] || '';
        const desc  = (/<description><!\[CDATA\[(.*?)\]\]><\/description>/.exec(item) || /<description>(.*?)<\/description>/.exec(item))?.[1] || '';
        const link  = (/<link>(.*?)<\/link>/.exec(item))?.[1] || '';
        const pubDate = (/<pubDate>(.*?)<\/pubDate>/.exec(item))?.[1] || '';
        if (title) items.push({ id: link || title, title, text: desc, date: pubDate });
      }
      return items.slice(0, 5);
    }
  } catch {}
  return [];
}

async function generateNewsReaction(news) {
  return callClaude(
    `Напиши короткий пост-реакцию для TG-канала ПОЛКА на новость Wildberries:\n\nЗаголовок: ${news.title}\nТекст: ${news.text.slice(0, 500)}\n\n- Что это значит для продавцов простыми словами\n- Конкретный совет что делать\n- Макс 500 символов\n- Упомяни ПОЛКУ (1 строка)\n- НЕ используй Markdown-спецсимволы\n- Хештеги: #WildberriesНовости #ПОЛКА`
  );
}

function startNewsMonitor(bot) {
  const checkNews = async () => {
    try {
      const news = await fetchWbNews();
      const newItems = news.filter(n => !seenNewsIds.has(n.id));
      for (const item of newItems.slice(0, 2)) {
        seenNewsIds.add(item.id);
        const reaction = await generateNewsReaction(item);
        const msg = await bot.telegram.sendMessage(ADMIN_ID,
          `Новость WB: ${item.title}\n\nРеакция для канала:\n\n${reaction}`,
          Markup.inlineKeyboard([
            [Markup.button.callback('Опубликовать', `pub_news`)],
            [Markup.button.callback('Пропустить', 'skip_news')],
          ])
        );
        newsCache.set(msg.message_id, { news: item, reaction });
      }
    } catch (e) { console.error('[news]', e.message); }
  };

  setTimeout(checkNews, 5 * 60 * 1000);
  setInterval(checkNews, 2 * 60 * 60 * 1000);
  console.log('[news] Мониторинг новостей WB (каждые 2 часа)');
}

export function setupNews(bot) {
  startNewsMonitor(bot);

  bot.command('wbnews', async (ctx) => {
    if (String(ctx.from.id) !== ADMIN_ID) return;
    await ctx.reply('Проверяю новости WB...');
    try {
      const news = await fetchWbNews();
      if (!news.length) { await ctx.reply('Новостей не найдено.'); return; }
      for (const item of news.slice(0, 3)) {
        const dt = new Date(item.date).toLocaleString('ru', { day: 'numeric', month: 'short' });
        const msg = await ctx.reply(
          `${item.title}\n${dt}\n\n${item.text.slice(0, 300)}${item.text.length > 300 ? '...' : ''}`,
          Markup.inlineKeyboard([[Markup.button.callback('Сгенерировать пост', `gen_news_${msg?.message_id || Date.now()}`)]])
        );
        newsCache.set(msg.message_id, { news: item, reaction: null });
      }
    } catch (e) { await ctx.reply(`Ошибка: ${e.message}`); }
  });

  bot.action(/^gen_news_/, async (ctx) => {
    const msgId = ctx.callbackQuery.message.message_id;
    const cached = newsCache.get(msgId);
    if (!cached?.news) { await ctx.answerCbQuery('Новость не найдена'); return; }
    await ctx.answerCbQuery('Генерирую...');
    try {
      const reaction = await generateNewsReaction(cached.news);
      const msg = await ctx.reply(`Пост-реакция:\n\n${reaction}`,
        Markup.inlineKeyboard([
          [Markup.button.callback('Опубликовать', 'pub_news')],
          [Markup.button.callback('Пропустить', 'skip_news')],
        ])
      );
      newsCache.set(msg.message_id, { news: cached.news, reaction });
    } catch (e) { await ctx.reply(`Ошибка: ${e.message}`); }
  });

  bot.action('pub_news', async (ctx) => {
    const msgId = ctx.callbackQuery.message.message_id;
    const cached = newsCache.get(msgId);
    if (!cached?.reaction) { await ctx.answerCbQuery('Черновик не найден'); return; }
    try {
      await bot.telegram.sendMessage(CHANNEL_ID, cached.reaction);
      newsCache.delete(msgId);
      await ctx.editMessageText(`Опубликовано!\n\n${cached.reaction}`);
    } catch (e) { await ctx.answerCbQuery(`Ошибка: ${e.message}`); }
    await ctx.answerCbQuery().catch(() => {});
  });

  bot.action('skip_news', async (ctx) => {
    const msgId = ctx.callbackQuery.message.message_id;
    newsCache.delete(msgId);
    await ctx.editMessageText('Пропущено');
    await ctx.answerCbQuery('Пропущено');
  });
}
