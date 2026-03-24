// ─── Модуль: Контент v4 ───
import { Markup } from 'telegraf';
import { callClaude, ADMIN_ID, CHANNEL_ID, safeSendMd } from '../bot.js';

const drafts = new Map();
export const stats = { total: 0, byType: { tip: 0, feature: 0, market: 0 }, lastPosted: null };

const NO_MD = 'НЕ используй Markdown-спецсимволы (* _ ` [ ]) — только простой текст и эмодзи.';

export const POST_TYPES = [
  { id: 'tip', label: 'Совет продавцу',
    prompt: `Напиши пост для TG-канала ПОЛКА — AI-агент для продавцов Wildberries.\nТип: практический совет. Тема: реклама/ДРР, SEO карточек, отзывы, цены, воронка, остатки, акции WB.\n- Начни с факта или боли, не «Привет!»\n- 3-5 абзацев, макс 900 символов\n- В конце — как ПОЛКА помогает (1 строка)\n- Эмодзи до 4, хештеги: #WildberriesПродавец #ПОЛКА\n${NO_MD}` },
  { id: 'feature', label: 'Фича ПОЛКИ',
    prompt: `Напиши пост для TG-канала ПОЛКА.\nТип: возможность ПОЛКИ. Выбери: реклама, автоответы, SEO, воронка, цены, P&L, конкуренты.\n- Проблема + пример использования\n- 3-4 абзаца, макс 800 символов, CTA: попробовать бесплатно\n- Хештеги: #ПОЛКА #WildberriesИнструменты\n${NO_MD}` },
  { id: 'market', label: 'Тренд рынка WB',
    prompt: `Напиши пост для TG-канала ПОЛКА.\nТип: тренд/наблюдение рынка WB. Тема: сезонность, ранжирование, ставки, паттерны, ошибки.\n- Конкретное наблюдение с цифрами + вывод\n- 3-4 абзаца, макс 850 символов, аналитический тон\n- Хештеги: #WildberriesАналитика #ПОЛКА\n${NO_MD}` },
];

async function generateAB(postType) {
  const type = POST_TYPES.find(t => t.id === postType) || POST_TYPES[0];
  const [textA, textB] = await Promise.all([
    callClaude(type.prompt + '\nВАРИАНТ A — эмоциональный, с историей продавца.'),
    callClaude(type.prompt + '\nВАРИАНТ B — аналитический, с цифрами и фактами.'),
  ]);
  return { textA, textB };
}

async function publishToChannel(bot, text) {
  await bot.telegram.sendMessage(CHANNEL_ID, text);
}

export async function sendForApproval(bot, postType) {
  const type = POST_TYPES.find(t => t.id === postType) || POST_TYPES[0];
  await bot.telegram.sendMessage(ADMIN_ID, `Генерирую A/B — ${type.label}...`);
  let textA, textB;
  try { ({ textA, textB } = await generateAB(postType)); }
  catch (e) { await bot.telegram.sendMessage(ADMIN_ID, `Ошибка: ${e.message}`); return; }

  const msgA = await bot.telegram.sendMessage(ADMIN_ID,
    `ВАРИАНТ A — ${type.label}\n\n${textA}`,
    Markup.inlineKeyboard([
      [Markup.button.callback('Опубликовать A', `pub_A_${postType}`)],
      [Markup.button.callback('Редактировать A', `edit_A_${postType}`)],
    ])
  );
  const msgB = await bot.telegram.sendMessage(ADMIN_ID,
    `ВАРИАНТ B — ${type.label}\n\n${textB}`,
    Markup.inlineKeyboard([
      [Markup.button.callback('Опубликовать B', `pub_B_${postType}`)],
      [Markup.button.callback('Редактировать B', `edit_B_${postType}`)],
      [Markup.button.callback('Перегенерировать', `regen_${postType}`)],
      [Markup.button.callback('Пропустить', 'skip')],
    ])
  );
  drafts.set(msgA.message_id, { textA, textB, activeText: textA, postType, variant: 'A', pairId: msgB.message_id });
  drafts.set(msgB.message_id, { textA, textB, activeText: textB, postType, variant: 'B', pairId: msgA.message_id });
}

async function generateDigest() {
  return callClaude(`Напиши воскресный дайджест для TG-канала ПОЛКА — AI-агент для WB.\n1. Главный инсайт недели с цифрой\n2. Что такое ПОЛКА (1 предложение)\n3. Призыв установить\nМакс 600 символов. ${NO_MD}\nХештеги: #ПОЛКА #WildberriesДайджест`);
}

function setupContentActions(bot) {
  bot.action(/^pub_(A|B)_(.+)$/, async (ctx) => {
    const variant = ctx.match[1], msgId = ctx.callbackQuery.message.message_id;
    const draft = drafts.get(msgId);
    if (!draft) { await ctx.answerCbQuery('Черновик не найден'); return; }
    try {
      await publishToChannel(bot, draft.activeText);
      stats.total++;
      stats.byType[draft.postType] = (stats.byType[draft.postType] || 0) + 1;
      stats.lastPosted = new Date().toISOString();
      await ctx.editMessageText(`Вариант ${variant} опубликован!\n\n${draft.activeText}`);
      if (draft.pairId) drafts.delete(draft.pairId);
      drafts.delete(msgId);
    } catch (e) { await ctx.answerCbQuery(`Ошибка: ${e.message}`); }
    await ctx.answerCbQuery().catch(() => {});
  });

  bot.action(/^edit_(A|B)_(.+)$/, async (ctx) => {
    const variant = ctx.match[1], msgId = ctx.callbackQuery.message.message_id;
    if (!drafts.get(msgId)) { await ctx.answerCbQuery('Черновик не найден'); return; }
    drafts.set('editing_' + ADMIN_ID, { msgId, variant });
    await ctx.answerCbQuery();
    await ctx.reply(`Пришли новый текст для варианта ${variant}:`,
      Markup.inlineKeyboard([[Markup.button.callback('Отмена', `cancel_edit_${msgId}`)]]));
  });

  bot.action(/^cancel_edit_(\d+)$/, async (ctx) => {
    drafts.delete('editing_' + ADMIN_ID);
    await ctx.editMessageText('Редактирование отменено.');
    await ctx.answerCbQuery();
  });

  bot.action(/^regen_(.+)$/, async (ctx) => {
    const postType = ctx.match[1], msgId = ctx.callbackQuery.message.message_id;
    const draft = drafts.get(msgId);
    await ctx.answerCbQuery('Генерирую заново...');
    if (draft?.pairId) drafts.delete(draft.pairId);
    drafts.delete(msgId);
    await ctx.editMessageText('Генерирую новые варианты...');
    await sendForApproval(bot, postType);
  });

  bot.action('skip', async (ctx) => {
    const msgId = ctx.callbackQuery.message.message_id;
    const draft = drafts.get(msgId);
    if (draft?.pairId) drafts.delete(draft.pairId);
    drafts.delete(msgId);
    drafts.delete('editing_' + ADMIN_ID);
    await ctx.editMessageText('Пропущено');
    await ctx.answerCbQuery('Пропущено');
  });

  bot.action('pub_digest', async (ctx) => {
    const msgId = ctx.callbackQuery.message.message_id;
    const draft = drafts.get(msgId);
    if (!draft) { await ctx.answerCbQuery('Черновик не найден'); return; }
    await publishToChannel(bot, draft.activeText);
    stats.total++;
    drafts.delete(msgId);
    await ctx.editMessageText(`Дайджест опубликован!\n\n${draft.activeText}`);
    await ctx.answerCbQuery().catch(() => {});
  });
}

// ─── Расписание ───
let scheduleIndex = 0;

function startSchedule(bot) {
  setInterval(() => {
    const now = new Date(), day = now.getUTCDay(), hour = now.getUTCHours(), min = now.getUTCMinutes();
    if ((day === 2 || day === 5) && hour === 7 && min === 0) {
      const type = POST_TYPES[scheduleIndex % POST_TYPES.length];
      scheduleIndex++;
      sendForApproval(bot, type.id).catch(e => console.error('[cron]', e.message));
    }
    if (day === 0 && hour === 8 && min === 0) {
      generateDigest().then(text =>
        bot.telegram.sendMessage(ADMIN_ID, `Дайджест недели:\n\n${text}`,
          Markup.inlineKeyboard([
            [Markup.button.callback('Опубликовать', 'pub_digest')],
            [Markup.button.callback('Пропустить', 'skip')],
          ])
        ).then(msg => drafts.set(msg.message_id, { activeText: text, postType: 'digest', variant: 'A' }))
      ).catch(e => console.error('[digest]', e.message));
    }
  }, 60 * 1000);
  console.log('[content] Расписание: Вт/Пт 10:00 МСК, Вс 11:00 МСК');
}

// ─── Команды ───
export function setupContent(bot) {
  setupContentActions(bot);
  startSchedule(bot);

  bot.command('generate', async (ctx) => {
    if (String(ctx.from.id) !== ADMIN_ID) return;
    const arg = ctx.message.text.split(' ')[1] || 'tip';
    const postType = POST_TYPES.find(t => t.id === arg) ? arg : 'tip';
    await ctx.reply(`Генерирую A/B для "${postType}"...`);
    await sendForApproval(bot, postType);
  });

  bot.command('post', async (ctx) => {
    if (String(ctx.from.id) !== ADMIN_ID) return;
    const type = POST_TYPES[scheduleIndex % POST_TYPES.length];
    scheduleIndex++;
    await ctx.reply('Запускаю плановую генерацию...');
    await sendForApproval(bot, type.id);
  });

  bot.command('stats', async (ctx) => {
    if (String(ctx.from.id) !== ADMIN_ID) return;
    const last = stats.lastPosted
      ? new Date(stats.lastPosted).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
      : 'ещё не было';
    await ctx.reply(
      `Статистика постов\n\nВсего: ${stats.total}\n  Советы: ${stats.byType.tip || 0}\n  Фичи: ${stats.byType.feature || 0}\n  Тренды: ${stats.byType.market || 0}\n\nПоследний: ${last}`
    );
  });

  bot.command('digest', async (ctx) => {
    if (String(ctx.from.id) !== ADMIN_ID) return;
    await ctx.reply('Генерирую дайджест...');
    const text = await generateDigest();
    const msg = await ctx.reply(`Дайджест недели:\n\n${text}`,
      Markup.inlineKeyboard([
        [Markup.button.callback('Опубликовать', 'pub_digest')],
        [Markup.button.callback('Пропустить', 'skip')],
      ])
    );
    drafts.set(msg.message_id, { activeText: text, postType: 'digest', variant: 'A' });
  });

  // Перехват редактирования черновика
  bot.on('text', async (ctx, next) => {
    if (String(ctx.from.id) !== ADMIN_ID) return next();
    const editingState = drafts.get('editing_' + ADMIN_ID);
    if (!editingState || ctx.message.text.startsWith('/')) return next();
    const { msgId, variant } = editingState;
    const draft = drafts.get(msgId);
    if (!draft) return next();
    draft.activeText = ctx.message.text;
    drafts.set(msgId, draft);
    drafts.delete('editing_' + ADMIN_ID);
    await ctx.reply(`Текст ${variant} обновлён. Опубликовать?`,
      Markup.inlineKeyboard([
        [Markup.button.callback(`Опубликовать ${variant}`, `pub_${variant}_${draft.postType}`)],
        [Markup.button.callback('Отмена', 'skip')],
      ])
    );
  });
}
