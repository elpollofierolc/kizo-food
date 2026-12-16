import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import app from "../src/app";
import { db } from "../src/db";
describe("API El Pollo Fiero",()=>{
 test("health responde",async()=>{const r=await app.request("/api/health");expect(r.status).toBe(200);expect((await r.json()).ok).toBe(true)});
 test("catálogo inicial contiene los siete productos",async()=>{const r=await app.request("/api/products");const p=await r.json();expect(p.length).toBeGreaterThanOrEqual(7);expect(p.find(x=>x.name==="Costillar").price).toBe(6000)});
 test("rechaza pedido sin agregado en colación",async()=>{const p=db.query("SELECT id FROM products WHERE name='Costillar'").get() as {id:number};const r=await app.request("/api/orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({orderType:"local",paymentMethod:"efectivo",items:[{productId:p.id,quantity:1,modifiers:[]}]})});expect(r.status).toBe(400)});
 test("crea pedido con pago por transferencia y agrega total",async()=>{const p=db.query("SELECT id FROM products WHERE name='Sprite lata'").get() as {id:number};const r=await app.request("/api/orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({orderType:"retiro",paymentMethod:"transferencia",items:[{productId:p.id,quantity:2}]})});expect(r.status).toBe(201);expect((await r.json()).total).toBe(2400)});
});