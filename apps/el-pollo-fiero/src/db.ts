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
 subtotal INTEGER NOT NULL, total INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS order_items (
 id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id),
 product_id INTEGER NOT NULL REFERENCES products(id), product_name TEXT NOT NULL,
 quantity REAL NOT NULL CHECK(quantity > 0), unit_price INTEGER NOT NULL,
 modifiers TEXT NOT NULL DEFAULT '[]', line_total INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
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
