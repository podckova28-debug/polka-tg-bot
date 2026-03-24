// ─── Модуль: Пользователи v4 ───
import { callClaude, ADMIN_ID, CHANNEL_ID } from '../bot.js';

const privateUsers = new Set();

const FAQ_SYSTEM = `Ты — поддержка ПОЛКИ, AI-агента для продавцов Wildberries.

О продукте:
- ПОЛКА — Chrome-расширение, AI-чат прямо на страницах Wildberries
- Агент видит данные страницы и WB API, может менять цены, ставки, отвечать на отзывы
- Free: 30 запросов/день, Pro: 2 990 руб/мес (WB API + действия), Max: 4 990 руб/мес (+ MPStats)
- Установка: Chrome Web Store, бесплатно без регистрации
- Поддержка: podckova28@gmail.com

Отвечай коротко, по делу, дружелюбно. Если вопрос не по ПОЛКЕ — вежливо скажи.`;

function setupWelcome(bot) {
  bot.on('chat_member', async (ctx) => {
    const update = ctx.chatMember;
    if (String(update.chat.id) !== CHANNEL_ID && update.chat.id !== Number(String(CHANNEL_ID).replace('@', ''))) return;
    if (update.new_chat_member?.status !== 'member') return;
    const user = update.new_chat_member.user;
    if (user.is_bot) return;

    try {
      await bot.telegram.sendMessage(user.id,
        `Привет! Ты подписался на ПОЛКУ — AI-агент для продавцов Wildberries.\n\n` +
        `Установи расширение бесплатно — 30 запросов в день:\n` +
        `Найди в Chrome Web Store: ПОЛКА WB\n\n` +
        `Вопросы — пиши сюда!`
      );
      await bot.telegram.sendMessage(ADMIN_ID,
        `Новый подписчик: ${user.first_name} ${user.last_name || ''} (@${user.username || '-'})`
      );
    } catch {}
  });
}

export function setupUsers(bot) {
  setupWelcome(bot);

  // FAQ для подписчиков в личке
  bot.on('text', async (ctx, next) => {
    if (ctx.chat.type !== 'private') return next();
    if (String(ctx.from.id) === ADMIN_ID) return next();
    if (ctx.message.text.startsWith('/')) return next();

    privateUsers.add(ctx.from.id);
    try {
      await ctx.sendChatAction('typing');
      const answer = await callClaude(ctx.message.text, FAQ_SYSTEM, 512);
      await ctx.reply(answer);
    } catch {
      await ctx.reply('Произошла ошибка. Напиши на podckova28@gmail.com');
    }
  });

  // Broadcast
  bot.command('broadcast', async (ctx) => {
    if (String(ctx.from.id) !== ADMIN_ID) return;
    const text = ctx.message.text.replace('/broadcast', '').trim();
    if (!text) { await ctx.reply('Укажи текст: /broadcast Привет! Вышла новая версия...'); return; }
    if (!privateUsers.size) { await ctx.reply('Нет пользователей — никто ещё не писал боту.'); return; }
    await ctx.reply(`Рассылаю ${privateUsers.size} пользователям...`);
    let ok = 0, fail = 0;
    for (const userId of privateUsers) {
      try { await bot.telegram.sendMessage(userId, text); ok++; }
      catch { fail++; }
      await new Promise(r => setTimeout(r, 50));
    }
    await ctx.reply(`Рассылка завершена. Доставлено: ${ok}, ошибок: ${fail}`);
  });
}
