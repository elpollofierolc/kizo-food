import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const dbPath = process.env.DATABASE_PATH || "./data/el-pollo-fiero.sqlite";
mkdirSync(dirname(dbPath), { recursive: true });
export const db = new Database(dbPath, { create: true });
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
db.exec(`
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL,
 price INTEGER NOT NULL CHECK(price >= 0), unit TEXT NOT NULL DEFAULT 'unidad',
 active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT, order_number TEXT NOT NULL UNIQUE,
 order_type TEXT NOT NULL CHECK(order_type IN ('local','retiro','delivery')),
 customer TEXT, status TEXT NOT NULL DEFAULT 'paid',
 payment_method TEXT NOT NULL CHECK(payment_method IN ('efectivo','tarjeta','transferencia')),
 subtotal INTEGER NOT NULL, total INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f','now'))
);
CREATE TABLE IF NOT EXISTS order_items (
 id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id),
 product_id INTEGER NOT NULL REFERENCES products(id), product_name TEXT NOT NULL,
 quantity REAL NOT NULL CHECK(quantity > 0), unit_price INTEGER NOT NULL,
 modifiers TEXT NOT NULL DEFAULT '[]', line_total INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE TABLE IF NOT EXISTS suppliers (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, rut TEXT, phone TEXT, email TEXT, notes TEXT,
 active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS stock_items (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'unidad',
 current_stock REAL NOT NULL DEFAULT 0, min_stock REAL NOT NULL DEFAULT 0,
 cost_per_unit INTEGER NOT NULL DEFAULT 0, expiry_date TEXT, active INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS stock_movements (
 id INTEGER PRIMARY KEY AUTOINCREMENT, stock_item_id INTEGER NOT NULL REFERENCES stock_items(id),
 movement_type TEXT NOT NULL CHECK(movement_type IN ('entrada','salida','ajuste','merma')),
 quantity REAL NOT NULL CHECK(quantity > 0), unit_cost INTEGER NOT NULL DEFAULT 0,
 reason TEXT, reference TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS recipes (
 id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id),
 stock_item_id INTEGER NOT NULL REFERENCES stock_items(id), quantity REAL NOT NULL CHECK(quantity > 0),
 UNIQUE(product_id,stock_item_id)
);
CREATE TABLE IF NOT EXISTS purchases (
 id INTEGER PRIMARY KEY AUTOINCREMENT, supplier_id INTEGER REFERENCES suppliers(id),
 invoice_number TEXT, purchase_date TEXT NOT NULL DEFAULT CURRENT_DATE,
 total INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'received',
 notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS purchase_items (
 id INTEGER PRIMARY KEY AUTOINCREMENT, purchase_id INTEGER NOT NULL REFERENCES purchases(id),
 stock_item_id INTEGER NOT NULL REFERENCES stock_items(id), quantity REAL NOT NULL,
 unit_cost INTEGER NOT NULL, line_total INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_item ON stock_movements(stock_item_id,created_at);
CREATE TABLE IF NOT EXISTS expenses (
 id INTEGER PRIMARY KEY AUTOINCREMENT, description TEXT NOT NULL,
 category TEXT NOT NULL DEFAULT 'General', amount INTEGER NOT NULL CHECK(amount > 0),
 payment_method TEXT NOT NULL CHECK(payment_method IN ('efectivo','tarjeta','transferencia')),
 notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_expenses_created ON expenses(created_at);
CREATE TABLE IF NOT EXISTS shifts (
 id INTEGER PRIMARY KEY AUTOINCREMENT, employee_name TEXT NOT NULL,
 opening_cash INTEGER NOT NULL CHECK(opening_cash >= 0), closing_cash INTEGER,
 expected_cash INTEGER, difference INTEGER, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
 opened_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f','now')), closed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_shifts_status ON shifts(status,opened_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_shift ON shifts(status) WHERE status='open';
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, user_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS app_users (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER REFERENCES employees(id), name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('administrador','cajero','cocina','reparto')), pin_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_app_users_active ON app_users(active,name);
CREATE TABLE IF NOT EXISTS employees (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'cajero',phone TEXT,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_employees_active ON employees(active,name);




`);
const count = db.query("SELECT COUNT(*) AS n FROM products").get() as {n:number};
if (count.n === 0) {
 const insert = db.query("INSERT INTO products(name,category,price,unit) VALUES(?,?,?,?)");
 const seed = [
  ["1/4 pollo","Colaciones",6000,"unidad"],["Costillar","Colaciones",6000,"unidad"],
  ["Chuleta","Colaciones",6000,"unidad"],["Lomito","Colaciones",6000,"unidad"],
  ["Coca-Cola 1,5 L","Bebidas",2500,"unidad"],["Fanta 500 cc","Bebidas",1400,"unidad"],
  ["Sprite lata","Bebidas",1200,"unidad"]
 ];
 for (const p of seed) insert.run(...p);
}

try { db.exec("ALTER TABLE sessions ADD COLUMN user_id INTEGER"); } catch {}

try { db.exec("ALTER TABLE products ADD COLUMN image_data TEXT"); } catch {}
