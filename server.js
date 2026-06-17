const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
app.use(express.json());
app.use(cors());

const db = new sqlite3.Database(path.join(__dirname, 'database.sqlite'), (err) => {
    if (err) console.error('Помилка БД:', err.message);
});

// Ініціалізація БД
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE,
        password TEXT,
        balance REAL DEFAULT 2000.00
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS games (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT,
        price REAL
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS cart (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT,
        game_id INTEGER,
        FOREIGN KEY (game_id) REFERENCES games(id)
    )`);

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

    db.get("SELECT COUNT(*) as count FROM games", (err, row) => {
        if (row && row.count === 0) {
            db.run("INSERT INTO games (title, price) VALUES ('Монополія (Класична)', 250.00)");
            db.run("INSERT INTO games (title, price) VALUES ('Каркасон (Базова версія)', 420.00)");
            db.run("INSERT INTO games (title, price) VALUES ('Жах Аркгема', 850.00)");
            db.run("INSERT INTO games (title, price) VALUES ('Catan (Колонізатори)', 1200.00)");
        }
    });

    db.run("INSERT OR IGNORE INTO users (id, username, password, balance) VALUES (1, 'Tigran', 'admin123', 2000.00)");
});

// API Маршрути
app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;
    db.get("SELECT * FROM users WHERE username = ? AND password = ?", [username, password], (err, user) => {
        if (err || !user) return res.status(401).json({ status: "error", message: "Невірний логін або пароль!" });
        res.json({ status: "success", username: user.username, balance: user.balance, token: "mock-jwt-token-xyz" });
    });
});

app.get('/api/user/:username', (req, res) => {
    db.get("SELECT username, balance FROM users WHERE username = ?", [req.params.username], (err, row) => {
        if (err || !row) return res.status(404).json({ error: "Не знайдено" });
        res.json(row);
    });
});

app.get('/api/games', (req, res) => {
    db.all("SELECT * FROM games", [], (err, rows) => res.json(rows || []));
});

app.post('/api/cart/add', (req, res) => {
    const { username, gameId } = req.body;
    db.run("INSERT INTO cart (username, game_id) VALUES (?, ?)", [username, gameId], () => res.json({ status: "success" }));
});

app.get('/api/cart/:username', (req, res) => {
    const query = `SELECT cart.id as cart_item_id, games.title, games.price FROM cart JOIN games ON cart.game_id = games.id WHERE cart.username = ?`;
    db.all(query, [req.params.username], (err, rows) => res.json(rows || []));
});

app.delete('/api/cart/remove/:id', (req, res) => {
    db.run("DELETE FROM cart WHERE id = ?", [req.params.id], () => res.json({ status: "success" }));
});

app.post('/api/purchase/checkout', (req, res) => {
    const { username, token, city, deliveryMethod, paymentMethod } = req.body;

    if (!token || token !== "mock-jwt-token-xyz") return res.status(403).json({ status: "error", message: "Помилка сесії!" });

    const priceQuery = `SELECT SUM(games.price) as total FROM cart JOIN games ON cart.game_id = games.id WHERE cart.username = ?`;
    
    db.get(priceQuery, [username], (err, row) => {
        const totalCost = row.total || 0;
        if (totalCost === 0) return res.status(400).json({ status: "error", message: "Кошик порожній!" });

        db.get("SELECT balance FROM users WHERE username = ?", [username], (err, user) => {
            if (user.balance < totalCost) {
                db.run("INSERT INTO purchase_history (username, amount, city, delivery_method, payment_method, status) VALUES (?, ?, ?, ?, ?, 'REJECTED: Low Balance')", [username, totalCost, city, deliveryMethod, paymentMethod]);
                return res.status(402).json({ status: "error", message: `Брак коштів! Сума: ${totalCost} грн, баланс: ${user.balance} грн.` });
            }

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

// Налаштування роутингу сторінок
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Сервер працює на порту ${PORT}`));