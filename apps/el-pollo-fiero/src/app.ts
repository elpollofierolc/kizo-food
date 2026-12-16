import { Hono } from "hono";
import { cors } from "hono/cors";
import { db } from "./db";

type ItemInput = { productId:number; quantity:number; modifiers?:string[] };
const app = new Hono();
app.use("/api/*", cors({ origin: (origin) => origin || "*", allowMethods:["GET","POST","PATCH"], allowHeaders:["Content-Type"] }));
app.get("/api/health", c => c.json({ok:true, app:"El Pollo Fiero"}));
app.get("/api/products", c => c.json(db.query("SELECT id,name,category,price,unit FROM products WHERE active=1 ORDER BY category,name").all()));
app.post("/api/products", async c => {
 const b = await c.req.json();
 if (!b.name || !b.category || !Number.isInteger(b.price) || b.price < 0) return c.json({error:"Datos de producto inválidos"},400);
 const r = db.query("INSERT INTO products(name,category,price,unit) VALUES(?,?,?,?)").run(String(b.name).trim(),String(b.category).trim(),b.price,b.unit || "unidad");
 return c.json({id:Number(r.lastInsertRowid)},201);
});
app.post("/api/orders", async c => {
 const b = await c.req.json();
 const allowed = ["efectivo","tarjeta","transferencia"];
 if (!Array.isArray(b.items) || !b.items.length || !allowed.includes(b.paymentMethod) || !["local","retiro","delivery"].includes(b.orderType)) return c.json({error:"Pedido incompleto o inválido"},400);
 try {
  const result = db.transaction(() => {
   let total = 0;
   const prepared = (b.items as ItemInput[]).map(item => {
    const p = db.query("SELECT id,name,price FROM products WHERE id=? AND active=1").get(item.productId) as {id:number,name:string,price:number}|null;
    if (!p || !Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > 1000) throw new Error("Producto o cantidad inválida");
    const mods = Array.isArray(item.modifiers) ? item.modifiers.slice(0,2).map(String) : [];
    if (p.name.match(/1\/4 pollo|Costillar|Chuleta|Lomito/i) && (mods.length < 1 || mods.some(x=>!["mayo","arroz","papas fritas"].includes(x)))) throw new Error("Cada colación requiere uno o dos agregados válidos");
    const line = Math.round(p.price * item.quantity); total += line;
    return {p, quantity:item.quantity, mods, line};
   });
   const orderNo = "PF-" + Date.now().toString(36).toUpperCase();
   const ins = db.query("INSERT INTO orders(order_number,order_type,customer,status,payment_method,subtotal,total) VALUES(?,?,?,'paid',?,?,?)").run(orderNo,b.orderType,String(b.customer||"").slice(0,120),b.paymentMethod,total,total);
   const oid = Number(ins.lastInsertRowid);
   const lineIns = db.query("INSERT INTO order_items(order_id,product_id,product_name,quantity,unit_price,modifiers,line_total) VALUES(?,?,?,?,?,?,?)");
   for (const x of prepared) lineIns.run(oid,x.p.id,x.p.name,x.quantity,x.p.price,JSON.stringify(x.mods),x.line);
   return {id:oid,orderNumber:orderNo,total};
  })();
  return c.json(result,201);
 } catch(e) { return c.json({error:e instanceof Error ? e.message : "No se pudo guardar el pedido"},400); }
});
app.get("/api/orders", c => c.json(db.query("SELECT id,order_number,order_type,customer,payment_method,total,created_at FROM orders ORDER BY id DESC LIMIT 100").all()));
app.get("/api/reports/today", c => {
 const row = db.query("SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS sales FROM orders WHERE date(created_at)=date('now','localtime')").get();
 const payments = db.query("SELECT payment_method,COALESCE(SUM(total),0) AS total FROM orders WHERE date(created_at)=date('now','localtime') GROUP BY payment_method").all();
 return c.json({ ...(row as object), payments });
});

app.get("/api/stock", c => c.json(db.query("SELECT * FROM stock_items WHERE active=1 ORDER BY name").all()));
app.post("/api/stock", async c => {
 const b=await c.req.json();
 if(typeof b.name!=="string"||!b.name.trim()||!Number.isFinite(b.currentStock??0)||Number(b.currentStock??0)<0||!Number.isFinite(b.minStock??0)||Number(b.minStock??0)<0) return c.json({error:"Datos de insumo inválidos"},400);
 const r=db.query("INSERT INTO stock_items(name,unit,current_stock,min_stock,cost_per_unit,expiry_date) VALUES(?,?,?,?,?,?)").run(b.name.trim().slice(0,120),String(b.unit||"unidad").slice(0,30),Number(b.currentStock||0),Number(b.minStock||0),Math.max(0,Math.trunc(Number(b.costPerUnit||0))),b.expiryDate||null);
 return c.json({id:Number(r.lastInsertRowid)},201);
});
app.post("/api/stock/:id/movements", async c => {
 const b=await c.req.json(), id=Number(c.req.param("id")), qty=Number(b.quantity), type=String(b.type||"");
 if(!Number.isInteger(id)||!Number.isFinite(qty)||qty<=0||qty>100000||!["entrada","salida","ajuste","merma"].includes(type)) return c.json({error:"Movimiento inválido"},400);
 try {
  db.transaction(()=>{
   const item=db.query("SELECT current_stock FROM stock_items WHERE id=? AND active=1").get(id) as {current_stock:number}|null;
   if(!item) throw new Error("Insumo no encontrado");
   const next=type==="entrada"?item.current_stock+qty:type==="ajuste"?qty:item.current_stock-qty;
   if(next<0) throw new Error("Stock insuficiente");
   db.query("UPDATE stock_items SET current_stock=? WHERE id=?").run(next,id);
   db.query("INSERT INTO stock_movements(stock_item_id,movement_type,quantity,unit_cost,reason,reference) VALUES(?,?,?,?,?,?)").run(id,type,qty,Math.max(0,Math.trunc(Number(b.unitCost||0))),String(b.reason||"").slice(0,200),String(b.reference||"").slice(0,100));
  })();
  return c.json({ok:true});
 } catch(e){return c.json({error:e instanceof Error?e.message:"No se pudo registrar"},400)}
});
app.get("/api/stock/:id/movements", c => {
 const id=Number(c.req.param("id"));
 if(!Number.isInteger(id)) return c.json({error:"ID inválido"},400);
 return c.json(db.query("SELECT * FROM stock_movements WHERE stock_item_id=? ORDER BY id DESC LIMIT 100").all(id));
});
app.get("/api/suppliers", c => c.json(db.query("SELECT * FROM suppliers WHERE active=1 ORDER BY name").all()));
app.post("/api/suppliers", async c => {
 const b=await c.req.json();
 if(typeof b.name!=="string"||!b.name.trim()) return c.json({error:"El nombre del proveedor es obligatorio"},400);
 const r=db.query("INSERT INTO suppliers(name,rut,phone,email,notes) VALUES(?,?,?,?,?)").run(b.name.trim().slice(0,120),String(b.rut||"").slice(0,20),String(b.phone||"").slice(0,40),String(b.email||"").slice(0,120),String(b.notes||"").slice(0,500));
 return c.json({id:Number(r.lastInsertRowid)},201);
});

export default app;
