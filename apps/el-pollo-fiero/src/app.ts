import { Hono } from "hono";
import { db } from "./db";
import { createHash, randomBytes, timingSafeEqual, scryptSync } from "node:crypto";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";

type ItemInput = { productId:number; quantity:number; modifiers?:string[] };
const app = new Hono();
app.get("/api/health", c => c.json({ok:true, app:"El Pollo Fiero"}));
const hashToken=(token:string)=>createHash("sha256").update(token).digest("hex");
const pinHash=(pin:string,salt:string)=>scryptSync(pin,salt,64).toString("hex");
app.post("/api/auth/login",async c=>{
 const pin=String((await c.req.json()).pin||"");
 if(!/^\d{4,8}$/.test(pin))return c.json({error:"El PIN debe tener entre 4 y 8 números"},400);
 const users=db.query("SELECT id,name,role,pin_hash FROM app_users WHERE active=1").all() as any[];
 let account:any=null;
 for(const u of users){const [salt,hash]=String(u.pin_hash).split(":");if(salt&&hash&&timingSafeEqual(Buffer.from(pinHash(pin,salt)),Buffer.from(hash))) {account=u;break;}}
 let role="administrador", userId:number|null=null, name="Administrador";
 if(account){role=account.role;userId=account.id;name=account.name;}
 else if(process.env.ADMIN_PIN){const supplied=Buffer.from(pin),configured=Buffer.from(process.env.ADMIN_PIN);if(supplied.length!==configured.length||!timingSafeEqual(supplied,configured))return c.json({error:"PIN incorrecto"},401);}
 else return c.json({error:"PIN incorrecto"},401);
 const token=randomBytes(32).toString("base64url");
 db.query("INSERT INTO sessions(token_hash,expires_at,user_id) VALUES(?,datetime('now','+12 hours'),?)").run(hashToken(token),userId);
 setCookie(c,"pf_session",token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"Strict",path:"/",maxAge:43200});
 return c.json({ok:true,user:{name,role}});
});
app.use("/api/*",async(c,next)=>{
 const path=c.req.path;
 if(path==="/api/health"||path==="/api/auth/login")return next();
 const token=getCookie(c,"pf_session");
 if(!token)return c.json({error:"Debes iniciar sesión"},401);
 const session=db.query("SELECT s.user_id,u.role,u.name FROM sessions s LEFT JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND (s.user_id IS NULL OR u.active=1)").get(hashToken(token)) as any;
 if(!session)return c.json({error:"Sesión vencida. Inicia sesión nuevamente."},401);
 const role=session.role||"administrador";
 const adminOnly=path.startsWith("/api/users")||path.startsWith("/api/backup")||(path.startsWith("/api/products")&&c.req.method!=="GET")||(path.startsWith("/api/stock")&&c.req.method!=="GET")||(path.startsWith("/api/suppliers")&&c.req.method!=="GET")||(path.startsWith("/api/purchases")&&c.req.method!=="GET")||(path.startsWith("/api/recipes")&&c.req.method!=="GET")||(path.startsWith("/api/employees")&&c.req.method!=="GET")||(path.startsWith("/api/expenses")&&c.req.method==="POST")||(path.startsWith("/api/shifts/")&&path.endsWith("/close"));
 if(adminOnly&&role!=="administrador")return c.json({error:"Tu usuario no tiene permiso para esta operación"},403);
 if((role==="cocina"||role==="reparto")&&c.req.method!=="GET")return c.json({error:"Tu perfil solo tiene acceso de consulta"},403);
 c.set("user" as never,{id:session.user_id,name:session.name||"Administrador",role} as never);
 await next();
});
app.get("/api/auth/me",c=>c.json({authenticated:true,user:c.get("user" as never)}));
app.get("/api/users",c=>c.json(db.query("SELECT id,name,role,employee_id,created_at FROM app_users WHERE active=1 ORDER BY name").all()));
app.post("/api/users",async c=>{
 const b=await c.req.json(),name=String(b.name||"").trim(),pin=String(b.pin||""),role=String(b.role||"cajero"),employeeId=b.employeeId?Number(b.employeeId):null;
 if(!name||name.length>120||!/^\d{4,8}$/.test(pin)||!["administrador","cajero","cocina","reparto"].includes(role))return c.json({error:"Nombre, cargo o PIN inválido. Usa un PIN de 4 a 8 números."},400);
 if(db.query("SELECT id FROM app_users WHERE active=1 AND name=?").get(name))return c.json({error:"Ya existe un usuario con ese nombre"},409);
 const salt=randomBytes(16).toString("hex"),hash=salt+":"+pinHash(pin,salt);
 const r=db.query("INSERT INTO app_users(employee_id,name,role,pin_hash) VALUES(?,?,?,?)").run(employeeId,name,role,hash);
 return c.json({id:Number(r.lastInsertRowid)},201);
});
app.post("/api/users/:id/deactivate",c=>{const id=Number(c.req.param("id"));if(!Number.isInteger(id))return c.json({error:"ID inválido"},400);db.query("UPDATE app_users SET active=0 WHERE id=?").run(id);db.query("DELETE FROM sessions WHERE user_id=?").run(id);return c.json({ok:true});});
app.post("/api/auth/logout",c=>{
 const token=getCookie(c,"pf_session");
 if(token)db.query("DELETE FROM sessions WHERE token_hash=?").run(hashToken(token));
 deleteCookie(c,"pf_session",{path:"/"});
 return c.json({ok:true});
});
app.get("/api/products", c => c.json(db.query("SELECT id,name,category,price,unit,image_data FROM products WHERE active=1 ORDER BY category,name").all()));
app.post("/api/products", async c => {
 const b = await c.req.json();
 if (!b.name || !b.category || !Number.isInteger(b.price) || b.price < 0) return c.json({error:"Datos de producto inválidos"},400);
 const name=String(b.name).trim(), category=String(b.category).trim(), unit=String(b.unit||"unidad");
 const imageData=b.imageData==null||b.imageData===""?null:String(b.imageData);
 if(imageData && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(imageData)||imageData.length>1600000)) return c.json({error:"La imagen debe ser JPG, PNG o WEBP y no superar 1,2 MB después de optimizarla."},400);
 const existing=db.query("SELECT id,image_data FROM products WHERE active=1 AND lower(trim(name))=lower(?) AND lower(trim(category))=lower(?) AND price=? AND lower(trim(unit))=lower(?) ORDER BY id LIMIT 1").get(name,category,b.price,unit) as {id:number,image_data:string|null}|null;
 if(existing){if(imageData)db.query("UPDATE products SET image_data=? WHERE id=?").run(imageData,existing.id);return c.json({id:existing.id,duplicate:true},200)}
 const r = db.query("INSERT INTO products(name,category,price,unit,image_data) VALUES(?,?,?,?,?)").run(name,category,b.price,unit,imageData);
 return c.json({id:Number(r.lastInsertRowid),duplicate:false},201);
});
app.post("/api/products/:id/deactivate",c=>{const id=Number(c.req.param("id"));if(!Number.isInteger(id)||id<=0)return c.json({error:"ID de producto inválido"},400);const r=db.query("UPDATE products SET active=0 WHERE id=? AND active=1").run(id);if(!r.changes)return c.json({error:"El producto ya no existe o fue eliminado"},404);return c.json({ok:true});});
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
    if (Array.isArray(item.modifiers) && item.modifiers.length > 2) throw new Error("Máximo dos agregados por colación");
    const mods = Array.isArray(item.modifiers) ? item.modifiers.map(String) : [];
    if (p.name.match(/1\/4 pollo|Costillar|Chuleta|Lomito/i) && (mods.length < 1 || mods.some(x=>!["mayo","arroz","papas fritas"].includes(x)))) throw new Error("Cada colación requiere uno o dos agregados válidos");
    const line = Math.round(p.price * item.quantity); total += line;
    return {p, quantity:item.quantity, mods, line};
   });
   const orderNo = "PF-" + Date.now().toString(36).toUpperCase();
   const ins = db.query("INSERT INTO orders(order_number,order_type,customer,status,payment_method,subtotal,total) VALUES(?,?,?,'paid',?,?,?)").run(orderNo,b.orderType,String(b.customer||"").slice(0,120),b.paymentMethod,total,total);
   const oid = Number(ins.lastInsertRowid);
   const lineIns = db.query("INSERT INTO order_items(order_id,product_id,product_name,quantity,unit_price,modifiers,line_total) VALUES(?,?,?,?,?,?,?)");
   for (const x of prepared) {
    lineIns.run(oid,x.p.id,x.p.name,x.quantity,x.p.price,JSON.stringify(x.mods),x.line);
    const recipeRows = db.query("SELECT stock_item_id,quantity FROM recipes WHERE product_id=?").all(x.p.id) as {stock_item_id:number;quantity:number}[];
    for (const recipe of recipeRows) {
     const needed = recipe.quantity * x.quantity;
     const stock = db.query("SELECT name,current_stock FROM stock_items WHERE id=? AND active=1").get(recipe.stock_item_id) as {name:string;current_stock:number}|null;
     if (!stock || stock.current_stock < needed) throw new Error("Stock insuficiente para preparar " + x.p.name + ": " + (stock?.name || "insumo"));
     db.query("UPDATE stock_items SET current_stock=current_stock-? WHERE id=?").run(needed,recipe.stock_item_id);
     db.query("INSERT INTO stock_movements(stock_item_id,movement_type,quantity,unit_cost,reason,reference) VALUES(?,'salida',?,0,?,?)").run(recipe.stock_item_id,needed,"Consumo por venta",orderNo);
    }
   }
   return {id:oid,orderNumber:orderNo,total};
  })();
  return c.json(result,201);
 } catch(e) { return c.json({error:e instanceof Error ? e.message : "No se pudo guardar el pedido"},400); }
});
app.get("/api/orders", c => c.json(db.query("SELECT id,order_number,order_type,customer,payment_method,total,created_at FROM orders ORDER BY id DESC LIMIT 100").all()));
app.get("/api/reports/today", c => {
 const row = db.query("SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS sales FROM orders WHERE date(created_at)=date('now','localtime')").get();
 const payments = db.query("SELECT payment_method,COALESCE(SUM(total),0) AS total FROM orders WHERE date(created_at)=date('now','localtime') GROUP BY payment_method").all();
 const expenses = db.query("SELECT COALESCE(SUM(amount),0) AS total FROM expenses WHERE date(created_at)=date('now','localtime')").get() as {total:number};
 return c.json({ ...(row as object), payments, expenses:expenses.total, net:Number((row as any).sales)-expenses.total });
});

app.get("/api/stock", c => c.json(db.query("SELECT * FROM stock_items WHERE active=1 ORDER BY name").all()));
app.post("/api/stock", async c => {
 const b=await c.req.json();
 const expiry= b.expiryDate ? String(b.expiryDate) : null;
 const validExpiry=!expiry || (/^\d{4}-\d{2}-\d{2}$/.test(expiry) && !Number.isNaN(Date.parse(expiry)) && new Date(expiry).toISOString().slice(0,10)===expiry);
 if(typeof b.name!=="string"||!b.name.trim()||!Number.isFinite(b.currentStock??0)||Number(b.currentStock??0)<0||!Number.isFinite(b.minStock??0)||Number(b.minStock??0)<0||!validExpiry) return c.json({error:"Datos de insumo o fecha de vencimiento inválidos"},400);
 const r=db.query("INSERT INTO stock_items(name,unit,current_stock,min_stock,cost_per_unit,expiry_date) VALUES(?,?,?,?,?,?)").run(b.name.trim().slice(0,120),String(b.unit||"unidad").slice(0,30),Number(b.currentStock||0),Number(b.minStock||0),Math.max(0,Math.trunc(Number(b.costPerUnit||0))),expiry);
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


app.get("/api/recipes", c => c.json(db.query("SELECT r.id,r.product_id,p.name AS product_name,r.stock_item_id,s.name AS stock_name,r.quantity,s.unit FROM recipes r JOIN products p ON p.id=r.product_id JOIN stock_items s ON s.id=r.stock_item_id ORDER BY p.name,s.name").all()));
app.post("/api/recipes", async c => {
 const b=await c.req.json(), productId=Number(b.productId), stockItemId=Number(b.stockItemId), quantity=Number(b.quantity);
 if(!Number.isInteger(productId)||!Number.isInteger(stockItemId)||!Number.isFinite(quantity)||quantity<=0||quantity>10000) return c.json({error:"Receta inválida"},400);
 try { const r=db.query("INSERT INTO recipes(product_id,stock_item_id,quantity) VALUES(?,?,?) ON CONFLICT(product_id,stock_item_id) DO UPDATE SET quantity=excluded.quantity").run(productId,stockItemId,quantity); return c.json({ok:true}); } catch { return c.json({error:"Producto o insumo no encontrado"},400); }
});
app.get("/api/purchases", c => c.json(db.query("SELECT p.*,s.name AS supplier_name FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id ORDER BY p.id DESC LIMIT 100").all()));
app.post("/api/purchases", async c => {
 const b=await c.req.json();
 if(!Array.isArray(b.items)||!b.items.length||b.items.length>100) return c.json({error:"La compra debe incluir insumos"},400);
 try {
  const purchaseId=db.transaction(()=>{
   let total=0; const prepared=b.items.map((x:any)=>{
    const id=Number(x.stockItemId),q=Number(x.quantity),cost=Math.trunc(Number(x.unitCost));
    const item=db.query("SELECT id FROM stock_items WHERE id=? AND active=1").get(id);
    if(!item||!Number.isFinite(q)||q<=0||q>100000||!Number.isSafeInteger(cost)||cost<0) throw new Error("Detalle de compra inválido");
    const line=Math.round(q*cost);total+=line;return {id,q,cost,line};
   });
   const p=db.query("INSERT INTO purchases(supplier_id,invoice_number,total,notes) VALUES(?,?,?,?)").run(b.supplierId?Number(b.supplierId):null,String(b.invoiceNumber||"").slice(0,80),total,String(b.notes||"").slice(0,500));
   const pid=Number(p.lastInsertRowid), pi=db.query("INSERT INTO purchase_items(purchase_id,stock_item_id,quantity,unit_cost,line_total) VALUES(?,?,?,?,?)");
   const movement=db.query("INSERT INTO stock_movements(stock_item_id,movement_type,quantity,unit_cost,reason,reference) VALUES(?,'entrada',?,?,?,?)");
   for(const x of prepared){pi.run(pid,x.id,x.q,x.cost,x.line);db.query("UPDATE stock_items SET current_stock=current_stock+?,cost_per_unit=? WHERE id=?").run(x.q,x.cost,x.id);movement.run(x.id,x.q,x.cost,"Compra proveedor","Compra #"+pid);}
   return pid;
  })();
  return c.json({id:purchaseId},201);
 }catch(e){return c.json({error:e instanceof Error?e.message:"No se pudo guardar la compra"},400)}
});


app.get("/api/expenses", c => c.json(db.query("SELECT * FROM expenses ORDER BY id DESC LIMIT 100").all()));
app.post("/api/expenses", async c => {
 const b=await c.req.json(), amount=Number(b.amount);
 if(typeof b.description!=="string"||!b.description.trim()||!Number.isSafeInteger(amount)||amount<=0||!["efectivo","tarjeta","transferencia"].includes(b.paymentMethod)) return c.json({error:"Datos de gasto inválidos"},400);
 const r=db.query("INSERT INTO expenses(description,category,amount,payment_method,notes) VALUES(?,?,?,?,?)").run(b.description.trim().slice(0,120),String(b.category||"General").slice(0,60),amount,b.paymentMethod,String(b.notes||"").slice(0,300));
 return c.json({id:Number(r.lastInsertRowid)},201);
});


app.get("/api/employees",c=>c.json(db.query("SELECT id,name,role,phone FROM employees WHERE active=1 ORDER BY name").all()));
app.post("/api/employees",async c=>{const b=await c.req.json();if(typeof b.name!=="string"||!b.name.trim()||b.name.trim().length>120)return c.json({error:"Nombre de trabajador inválido"},400);const role=String(b.role||"cajero");if(!["administrador","cajero","cocina","reparto"].includes(role))return c.json({error:"Cargo inválido"},400);const r=db.query("INSERT INTO employees(name,role,phone) VALUES(?,?,?)").run(b.name.trim(),role,String(b.phone||"").slice(0,40));return c.json({id:Number(r.lastInsertRowid)},201);});
app.post("/api/employees/:id/deactivate",c=>{const id=Number(c.req.param("id"));if(!Number.isInteger(id))return c.json({error:"ID inválido"},400);db.query("UPDATE employees SET active=0 WHERE id=?").run(id);return c.json({ok:true});});
app.get("/api/shifts/current", c => c.json(db.query("SELECT * FROM shifts WHERE status='open' ORDER BY id DESC LIMIT 1").get()||null));
app.get("/api/shifts", c => c.json(db.query("SELECT * FROM shifts ORDER BY id DESC LIMIT 100").all()));
app.post("/api/shifts/open", async c => {
 const b=await c.req.json(), cash=Number(b.openingCash);
 if(typeof b.employeeName!=="string"||!b.employeeName.trim()||!Number.isSafeInteger(cash)||cash<0) return c.json({error:"Datos de apertura inválidos"},400);
 try { const r=db.query("INSERT INTO shifts(employee_name,opening_cash) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM shifts WHERE status='open')").run(b.employeeName.trim().slice(0,120),cash); if(!r.changes)return c.json({error:"Ya existe un turno abierto"},409); return c.json({id:Number(r.lastInsertRowid)},201); }
 catch{return c.json({error:"No se pudo abrir el turno"},400)}
});
app.post("/api/shifts/:id/close", async c => {
 const id=Number(c.req.param("id")), b=await c.req.json(), cash=Number(b.closingCash);
 if(!Number.isInteger(id)||!Number.isSafeInteger(cash)||cash<0)return c.json({error:"Monto de cierre inválido"},400);
 try { const result=db.transaction(()=>{const shift=db.query("SELECT * FROM shifts WHERE id=? AND status='open'").get(id) as any; if(!shift)throw new Error("Turno abierto no encontrado"); const sales=db.query("SELECT COALESCE(SUM(total),0) AS n FROM orders WHERE date(created_at)=date('now','localtime') AND payment_method='efectivo' AND created_at>=?").get(shift.opened_at) as {n:number}; const expensesCash=db.query("SELECT COALESCE(SUM(amount),0) AS n FROM expenses WHERE date(created_at)=date('now','localtime') AND payment_method='efectivo' AND created_at>=?").get(shift.opened_at) as {n:number}; const expected=shift.opening_cash+sales.n-expensesCash.n; db.query("UPDATE shifts SET closing_cash=?,expected_cash=?,difference=?,status='closed',closed_at=CURRENT_TIMESTAMP WHERE id=?").run(cash,expected,cash-expected,id); return {expectedCash:expected,closingCash:cash,difference:cash-expected};})(); return c.json(result); }catch(e){return c.json({error:e instanceof Error?e.message:"No se pudo cerrar el turno"},400)}
});

const backupTables=["products","suppliers","stock_items","orders","order_items","stock_movements","recipes","purchases","purchase_items","expenses","shifts","employees"];
app.get("/api/backup",c=>{const data:any={format:"el-pollo-fiero-backup",version:1,createdAt:new Date().toISOString(),tables:{}};for(const table of backupTables)data.tables[table]=db.query("SELECT * FROM "+table).all();return c.json(data);});
app.post("/api/backup/restore",async c=>{const b=await c.req.json();if(b?.format!=="el-pollo-fiero-backup"||b?.version!==1||!b.tables||backupTables.some(t=>!Array.isArray(b.tables[t])))return c.json({error:"Archivo de respaldo incompatible o incompleto"},400);try{db.transaction(()=>{for(const table of [...backupTables].reverse())db.exec("DELETE FROM "+table);for(const table of backupTables){const columns=db.query("PRAGMA table_info("+table+")").all() as {name:string}[];const names=columns.map(x=>x.name);for(const row of b.tables[table]){if(!row||typeof row!=="object"||Object.keys(row).some(k=>!names.includes(k)))throw new Error("Respaldo con columnas inválidas: "+table);const keys=names.filter(k=>Object.prototype.hasOwnProperty.call(row,k));if(!keys.length)continue;const sql="INSERT INTO "+table+"("+keys.join(",")+") VALUES("+keys.map(()=>"?").join(",")+")";db.query(sql).run(...keys.map(k=>row[k]));}}})();return c.json({ok:true});}catch(e){return c.json({error:e instanceof Error?e.message:"No se pudo restaurar el respaldo"},400);}});
export default app;
