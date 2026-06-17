const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
app.use(express.json());
app.use(cors());

// Підключення до бази даних SQLite
const db = new sqlite3.Database(path.join(__dirname, 'database.sqlite'), (err) => {
    if (err) console.error('Помилка підключення до БД:', err.message);
});

// Ініціалізація структури таблиць БД (використовуємо TEXT та REAL для точності)
db.serialize(() => {
    // Таблиця користувачів (додано поле bio для опису профілю)
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE,
        password TEXT,
        balance REAL DEFAULT 2000.00,
        bio TEXT DEFAULT 'Привіт! Я запеклий гравець у настілки.'
    )`);

    // Таблиця ігор (додано поля category та image для пошуку та візуальних карток)
    db.run(`CREATE TABLE IF NOT EXISTS games (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT,
        price REAL,
        category TEXT,
        image TEXT
    )`);

    // Таблиця кошика користувача
    db.run(`CREATE TABLE IF NOT EXISTS cart (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT,
        game_id INTEGER,
        FOREIGN KEY (game_id) REFERENCES games(id)
    )`);

    // Таблиця історії замовлень та логів фінансових транзакцій КПЗ
    db.run(`CREATE TABLE IF NOT EXISTS purchase_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT,
        amount REAL,
        city TEXT,
        delivery_method TEXT,
        payment_method TEXT,
        status TEXT,
        timestamp TEXT DEFAULT CURRENT_TIMESTAMP
    )`);

    // Наповнення каталогу розширеними даними (якщо база порожня)
    db.get("SELECT COUNT(*) as count FROM games", (err, row) => {
        if (row && row.count === 0) {
            db.run("INSERT INTO games (title, price, category, image) VALUES ('Монополія (Класична)', 250.00, 'Економічні', 'https://images.unsplash.com/photo-1610890716171-6b1bb98ffd09?w=300&q=80')");
            db.run("INSERT INTO games (title, price, category, image) VALUES ('Каркасон (Базова версія)', 420.00, 'Стратегії', 'https://images.unsplash.com/photo-1585504198199-20277593b94f?w=300&q=80')");
            db.run("INSERT INTO games (title, price, category, image) VALUES ('Жах Аркгема', 850.00, 'Кооперативні', 'https://images.unsplash.com/photo-1605870445919-838d190e8e1b?w=300&q=80')");
            db.run("INSERT INTO games (title, price, category, image) VALUES ('Catan (Колонізатори)', 1200.00, 'Стратегії', 'https://images.unsplash.com/photo-1629731632400-c03165b4526f?w=300&q=80')");
        }
    });

    // Автоматичне створення тестового користувача Tigran (якщо ще немає в системі)
    db.run("INSERT OR IGNORE INTO users (id, username, password, balance, bio) VALUES (1, 'Tigran', 'admin123', 2000.00, 'Студент IT, обожнюю тактичні та настільні ігри.')");
});

// Маршрут авторизації (Вхід для користувача або системного Адміна)
app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;
    
    // Перевірка на хардкод адміна
    if (username === 'admin' && password === 'admin123') {
        return res.json({ status: "success", username: "admin", balance: 0, role: "admin", token: "mock-jwt-token-xyz" });
    }

    // Пошук звичайного користувача в базі даних
    db.get("SELECT * FROM users WHERE username = ? AND password = ?", [username, password], (err, user) => {
        if (err || !user) return res.status(401).json({ status: "error", message: "Невірний логін або пароль!" });
        res.json({ status: "success", username: user.username, balance: user.balance, role: "user", token: "mock-jwt-token-xyz" });
    });
});

// Отримання повних даних користувача (для картки сесії та сторінки профілю)
app.get('/api/user/:username', (req, res) => {
    db.get("SELECT username, balance, bio FROM users WHERE username = ?", [req.params.username], (err, row) => {
        if (err || !row) return res.status(404).json({ error: "Користувача не знайдено" });
        res.json(row);
    });
});

// Оновлення тексту "Про себе" у профілі (Тільки для власника токена)
app.post('/api/user/update-bio', (req, res) => {
    const { username, token, bio } = req.body;
    if (!token || token !== "mock-jwt-token-xyz") return res.status(403).json({ error: "Помилка авторизації (невірний токен)" });

    db.run("UPDATE users SET bio = ? WHERE username = ?", [bio, username], (err) => {
        if (err) return res.status(500).json({ status: "error", message: "Помилка бази даних" });
        res.json({ status: "success" });
    });
});

// Отримання повного каталогу ігор
app.get('/api/games', (req, res) => {
    db.all("SELECT * FROM games", [], (err, rows) => res.json(rows || []));
});

// Додавання обраного товару до кошика
app.post('/api/cart/add', (req, res) => {
    const { username, gameId } = req.body;
    db.run("INSERT INTO cart (username, game_id) VALUES (?, ?)", [username, gameId], () => res.json({ status: "success" }));
});

// Перегляд кошика конкретного користувача (використовуємо JOIN для зв'язування таблиць)
app.get('/api/cart/:username', (req, res) => {
    const query = `SELECT cart.id as cart_item_id, games.title, games.price FROM cart JOIN games ON cart.game_id = games.id WHERE cart.username = ?`;
    db.all(query, [req.params.username], (err, rows) => res.json(rows || []));
});

// Видалення товару з кошика
app.delete('/api/cart/remove/:id', (req, res) => {
    db.run("DELETE FROM cart WHERE id = ?", [req.params.id], () => res.json({ status: "success" }));
});

// Оформлення замовлення, валідація балансу та транзакційна обробка фінансового логу
app.post('/api/purchase/checkout', (req, res) => {
    const { username, token, city, deliveryMethod, paymentMethod } = req.body;

    // Валідація сесії
    if (!token || token !== "mock-jwt-token-xyz") return res.status(403).json({ status: "error", message: "Помилка сесії або токена!" });

    // Розрахунок повної вартості кошика через SUM
    const priceQuery = `SELECT SUM(games.price) as total FROM cart JOIN games ON cart.game_id = games.id WHERE cart.username = ?`;
    
    db.get(priceQuery, [username], (err, row) => {
        const totalCost = row.total || 0;
        if (totalCost === 0) return res.status(400).json({ status: "error", message: "Кошик порожній!" });

        // Перевірка поточного фінансового балансу в базі даних
        db.get("SELECT balance FROM users WHERE username = ?", [username], (err, user) => {
            if (user.balance < totalCost) {
                // Сценарій відмови: записуємо відхилену транзакцію в лог історії, кошик НЕ чистимо
                db.run("INSERT INTO purchase_history (username, amount, city, delivery_method, payment_method, status) VALUES (?, ?, ?, ?, ?, 'REJECTED: Low Balance')", [username, totalCost, city, deliveryMethod, paymentMethod]);
                return res.status(402).json({ status: "error", message: `Недостатньо коштів! Необхідно: ${totalCost} грн, ваш баланс: ${user.balance} грн.` });
            }

            // Успішний сценарій: списуємо кошти, логуємо SUCCESS, очищуємо кошик
            const newBalance = user.balance - totalCost;
            db.serialize(() => {
                db.run("UPDATE users SET balance = ? WHERE username = ?", [newBalance, username]);
                db.run("INSERT INTO purchase_history (username, amount, city, delivery_method, payment_method, status) VALUES (?, ?, ?, ?, ?, 'SUCCESS')", [username, totalCost, city, deliveryMethod, paymentMethod]);
                db.run("DELETE FROM cart WHERE username = ?", [username]);
                res.json({ status: "success", message: `Замовлення успішно оформлено в місто ${city}!`, balance: newBalance });
            });
        });
    });
});

// Ендпоінт адмін-панелі: вивантаження повної історії транзакцій (логів БД)
app.get('/api/admin/orders', (req, res) => {
    db.all("SELECT * FROM purchase_history ORDER BY id DESC", [], (err, rows) => {
        res.json(rows || []);
    });
});

// Раздача статичного інтерфейсу (HTML, CSS, JS) з папки public
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`[OK] Локальний сервер успішно запущено на порту ${PORT}`));