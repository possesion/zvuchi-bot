/**
 * Проверка пользователя в БД
 * Запустить: node check-user.js [номер_телефона]
 * Пример: node check-user.js 79251945799
 */

require('dotenv').config();
const Database = require('better-sqlite3');

const db = new Database('bot.db');

const phoneArg = process.argv[2];

console.log('=== Проверка пользователей в БД ===\n');

if (phoneArg) {
    // Ищем конкретного пользователя
    const formatted = phoneArg.replace(/\D/g, '');
    console.log(`Поиск пользователя с номером: ${phoneArg} (форматированный: ${formatted})`);
    
    const user = db.prepare('SELECT * FROM users WHERE phone_number = ?').get(formatted);
    
    if (user) {
        console.log('\nПользователь найден:');
        console.log(JSON.stringify(user, null, 2));
    } else {
        console.log(`\nПользователь с номером ${phoneArg} НЕ найден в БД`);
    }
} else {
    // Показываем всех пользователей
    console.log('Все пользователи (последние 20):\n');
    const all = db.prepare('SELECT user_id, phone_number, notify, name, next_lesson_date, created_at FROM users ORDER BY created_at DESC LIMIT 20').all();
    
    console.log('user_id    | phone_number  | notify | name                        | next_lesson    | created_at');
    console.log('-----------|---------------|--------|-----------------------------|----------------|---------------------');
    
    all.forEach(u => {
        console.log(
            String(u.user_id).padEnd(10) + ' | ' +
            String(u.phone_number).padEnd(13) + ' | ' +
            String(u.notify).padEnd(6) + ' | ' +
            String(u.name || '').padEnd(27) + ' | ' +
            String(u.next_lesson_date || '').padEnd(14) + ' | ' +
            u.created_at
        );
    });
    
    console.log(`\nВсего пользователей: ${db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt}`);
}

db.close();