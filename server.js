const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
app.use(express.json());
app.use(cors());

// Підключення або створення локальної файлової БД SQLite
const db = new sqlite3.Database(path.join(__dirname, 'database.sqlite'), (err) => {
    if (err) console.error('Помилка підключення до БД:', err.message);
    else console.log('Успішно підключено до бази даних SQLite.');
});

// Ініціалізація структури таблиць відповідно до схем проєкту
db.serialize(() => {
    // 1. Таблиця користувачів
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE,
        balance REAL DEFAULT 1000.00
    )`);

    // 2. Таблиця каталогу настільних ігор
    db.run(`CREATE TABLE IF NOT EXISTS games (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT,
        price REAL
    )`);

    // 3. Таблиця фінансових логів (Транзакцій)
    db.run(`CREATE TABLE IF NOT EXISTS purchase_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT,
        game_title TEXT,
        amount REAL,
        status TEXT,
        timestamp TEXT DEFAULT CURRENT_TIMESTAMP
    )`);

    // Наповнення бази тестовими даними, якщо вона порожня
    db.get("SELECT COUNT(*) as count FROM games", (err, row) => {
        if (row && row.count === 0) {
            db.run("INSERT INTO games (title, price) VALUES ('Монополія (Класична)', 250.00)");
            db.run("INSERT INTO games (title, price) VALUES ('Каркасон (Базова версія)', 420.00)");
            db.run("INSERT INTO games (title, price) VALUES ('Жах Аркгема', 850.00)");
            db.run("INSERT INTO games (title, price) VALUES ('Catan (Колонізатори)', 1200.00)");
            console.log('Базу даних успішно ініціалізовано тестовими іграми.');
        }
    });

    // Створимо тестового користувача для демонстрації
    db.run("INSERT OR IGNORE INTO users (id, username, balance) VALUES (1, 'Tigran', 1000.00)");
});

// 1. GET /api/games — Отримання каталогу ігор (Сценарій 3)
app.get('/api/games', (req, res) => {
    db.all("SELECT * FROM games", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// 2. GET /api/user — Отримання поточного балансу
app.get('/api/user/:username', (req, res) => {
    db.get("SELECT username, balance FROM users WHERE username = ?", [req.params.username], (err, row) => {
        if (err || !row) return res.status(404).json({ error: "Користувача не знайдено" });
        res.json(row);
    });
});

// 3. POST /api/purchase — Обробка придбання (Сценарій 4 та Схема 2.6)
app.post('/api/purchase', (req, res) => {
    const { username, gameId, title, price } = req.body;

    db.get("SELECT balance FROM users WHERE username = ?", [username], (err, user) => {
        if (err || !user) {
            return res.status(404).json({ status: "error", message: "Користувача не знайдено." });
        }

        // ПЕРЕВІРКА БАЛАНСУ (Сценарій відмови)
        if (user.balance < price) {
            // Фіксуємо спробу невдалої транзакції в лог бази даних
            db.run("INSERT INTO purchase_history (username, game_title, amount, status) VALUES (?, ?, ?, 'REJECTED: Insufficient funds')", 
                [username, title, price]);
            
            // Повертаємо помилку 402 Payment Required відповідно до специфікації
            return res.status(402).json({ 
                status: "error", 
                message: `Помилка оплати! Недостатньо коштів. Вартість: ${price} грн, ваш баланс: ${user.balance} грн.` 
            });
        }

        // УСПІШНИЙ СЦЕНАРІЙ (Зменшення балансу)
        const newBalance = user.balance - price;
        
        db.serialize(() => {
            // Оновлення рахунку користувача
            db.run("UPDATE users SET balance = ? WHERE username = ?", [newBalance, username]);
            
            // Запис успішної транзакції в історію
            db.run("INSERT INTO purchase_history (username, game_title, amount, status) VALUES (?, ?, ?, 'SUCCESS')", 
                [username, title, price]);

            res.json({ 
                status: "success", 
                message: `Придбання успішне! Гра "${title}" додана до вашої бібліотеки.`, 
                balance: newBalance 
            });
        });
    });
});

// Роздача статичних сторінок з папки public
app.use(express.static(path.join(__dirname, 'public')));

// Старт сервера
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Сервер Dice & Board запущено на порту ${PORT}`));