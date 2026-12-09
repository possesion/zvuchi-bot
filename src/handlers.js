const logger = require('./logger');
const { savePhone, getPhone, setNotify } = require('./database');
const { getClientData } = require('./api');
const { pluralize } = require('./utils');
const { syncSchedule } = require('./notifications');

function handleText(bot) {
    return async (ctx) => {
        logger.info('Получено событие message', {
            update_id: ctx.update?.update_id,
            userId: ctx.from?.id,
            chatId: ctx.chat?.id,
            messageId: ctx.message?.message_id,
            hasContact: !!ctx.message?.contact,
            messageText: ctx.message?.text,
            messageType: ctx.message?.type
        });
        
        logger.debug('MSG структура: ', { ctx });
        // В v2: ctx.message содержит само сообщение
        const message = ctx.message;
        if (!message) return;

        const userId = ctx.from?.id;
        
        // Обработка контакта (приходит внутри message)
        if (message.contact) {
            try {
                logger.info('Получен контакт', {
                    userId: ctx.from?.id,
                    chatId: ctx.chat?.id,
                    contact: message.contact,
                    messageType: message.type
                });

                const contact = message.contact;
                const phoneNumber = contact.phone_number;
                
                if (!userId) {
                    logger.warn('userId не определен в контакте', { ctx: ctx.from });
                    return;
                }

                // Проверяем, ждём ли мы контакт для подключения уведомлений
                const waitingForNotify = !getPhone(userId);
                logger.info('Проверка контакта', {
                    contact_user_id: contact.user_id,
                    ctx_user_id: userId,
                    waitingForNotify,
                    existingPhone: getPhone(userId)
                });
                
                if (contact.user_id === userId || !contact.user_id) {
                    logger.info('Контакт принят (user_id совпал или отсутствует), сохраняем номер');
                    savePhone(userId, phoneNumber);
                    logger.info('Получен и сохранен номер телефона', {
                        user_id: userId,
                        phone: phoneNumber
                    });

                    // Если это новый пользователь через /notify — включаем уведомления
                    if (waitingForNotify) {
                        setNotify(userId, true);
                        logger.info('Включаем уведомления для нового пользователя', { userId });
                        syncSchedule(bot, [userId]).catch(e => logger.error('Ошибка syncSchedule при handleContact', {
                            error: e,
                            user_id: userId
                        }));
                        logger.info('Отправляем сообщение о сохранении номера с уведомлениями', { chatId: ctx.chat.id });
                        await bot.api.sendMessage({
                            chat_id: ctx.chat.id,
                            text: `Спасибо! Ваш номер ${phoneNumber} сохранен. Уведомления включены!`,
                            reply_markup: {
                                remove_keyboard: true
                            }
                        });
                    } else {
                        logger.info('Отправляем сообщение о сохранении номера', { chatId: ctx.chat.id });
                        await bot.api.sendMessage({
                            chat_id: ctx.chat.id,
                            text: `Спасибо! Ваш номер ${phoneNumber} сохранен`,
                            reply_markup: {
                                remove_keyboard: true
                            }
                        });
                    }
                } else {
                    logger.warn('Контакт отклонен: contact.user_id не совпал с ctx.from.id', {
                        contact_user_id: contact.user_id,
                        ctx_user_id: userId
                    });
                }
            } catch (error) {
                logger.error('Ошибка при обработке контакта', {
                    error: error.message,
                    stack: error.stack,
                    userId: ctx.from?.id
                });
            }
            return;
        }

        // Пропускаем не-текстовые сообщения (кроме контактов, обработаны выше)
        if (!message.text) return;

        const text = message.text;
        
        if (!userId) return;

        const userPhone = getPhone(userId);

        if (text === '/start') {
            return bot.api.sendMessage({
                chat_id: ctx.chat.id,
                text: 'Вы запустили бота!'
            });
        }

        if (text === '/notify') {
            if (!userPhone) {
                return bot.api.sendMessage({
                    chat_id: ctx.chat.id,
                    text: 'Поделитесь номером телефона, чтобы подключить уведомления',
                    reply_markup: {
                        keyboard: [[{ text: '📱 Отправить номер телефона', request_contact: true }]],
                        resize_keyboard: true,
                        one_time_keyboard: true
                    }
                });
            }
            setNotify(userId, true);
            logger.info('Уведомления включены для ', userId);
            syncSchedule(bot, [userId]).catch(e => logger.error('Ошибка syncSchedule при /notify', {
                error: e,
                user_id: userId
            }));
            return bot.api.sendMessage({
                chat_id: ctx.chat.id,
                text: 'Уведомления включены! Вы будете получать напоминания о предстоящих занятиях.'
            });
        }

        if (text === '/unsubscribe') {
            setNotify(userId, false);
            logger.info('Уведомления отключены для ', userId);
            return bot.api.sendMessage({
                chat_id: ctx.chat.id,
                text: 'Уведомления отключены.'
            });
        }

        if (!userPhone) {
            return bot.api.sendMessage({
                chat_id: ctx.chat.id,
                text: 'Для работы с CRM нужен ваш номер телефона',
                reply_markup: {
                    keyboard: [[{ text: '📱 Отправить номер телефона', request_contact: true }]],
                    resize_keyboard: true,
                    one_time_keyboard: true
                }
            });
        }

        // Выносим общую логику CRM, чтобы не дублировать try/catch
        if (text === '/lessonstotal' || text === '/nextlesson') {
            try {
                const client = await getClientData(userPhone);
                if (!client) {
                    return bot.api.sendMessage({
                        chat_id: ctx.chat.id,
                        text: 'Клиент не найден в CRM'
                    });
                }

                if (text === '/lessonstotal') {
                    const lessonsText = pluralize(client.paid_count, 'урок', 'урока', 'уроков');
                    await bot.api.sendMessage({
                        chat_id: ctx.chat.id,
                        text: `У вас осталось ${client.paid_count} ${lessonsText}`
                    });
                    logger.info('Отправлены данные об оставшихся уроках', {
                        name: client.name,
                        paidCount: client.paid_count,
                    });
                } else {
                    logger.info('Отправлены данные о следующем уроке', {
                        name: client.name,
                        nextLesson: client.next_lesson_date,
                    });
                    const messageText = client.next_lesson_date
                        ? `Дата следующего урока – ${client.next_lesson_date}`
                        : 'Урок не запланирован';
                    await bot.api.sendMessage({
                        chat_id: ctx.chat.id,
                        text: messageText
                    });
                }
            } catch (e) {
                logger.error('CRM Error', {
                    error: e,
                    user_id: userId,
                    phone: userPhone
                });
                await bot.api.sendMessage({
                    chat_id: ctx.chat.id,
                    text: 'Ошибка при запросе к CRM. Попробуйте еще раз'
                });
            }
        }
    };
}

module.exports = {
    handleText
};
