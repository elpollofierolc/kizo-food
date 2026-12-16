const $=s=>document.querySelector(s);let products=[],cart=[],category="Todos",pendingProduct=null;
const money=n=>new Intl.NumberFormat("es-CL",{style:"currency",currency:"CLP",maximumFractionDigits:0}).format(n);
async function api(path,opts={}){const r=await fetch("/api"+path,{headers:{"Content-Type":"application/json"},...opts});const data=await r.json();if(!r.ok)throw new Error(data.error||"Error de conexión");return data}
function renderCatalog(){const cats=["Todos",...new Set(products.map(p=>p.category))];$("#categories").innerHTML=cats.map(c=>`<button class="${category===c?"selected":""}" data-cat="${c}">${c}</button>`).join("");$("#catalog").innerHTML=products.filter(p=>category==="Todos"||p.category===category).map(p=>`<button class="product" data-id="${p.id}"><strong>${p.name}</strong><span>${money(p.price)}</span></button>`).join("")}
function renderCart(){const total=cart.reduce((s,x)=>s+x.price*x.quantity,0);$("#cart-count").textContent=cart.reduce((s,x)=>s+x.quantity,0)+" productos";$("#total").textContent=money(total);$("#charge").disabled=!cart.length;$("#cart").className=cart.length?"":"cart-empty";$("#cart").innerHTML=cart.length?cart.map((x,i)=>`<div class="cart-row"><div><strong>${x.name}</strong><div class="muted">${x.modifiers.join(", ")}</div><div class="muted">${x.quantity} × ${money(x.price)}</div></div><div><b>${money(x.price*x.quantity)}</b><br><button data-remove="${i}">Quitar</button></div></div>`).join(""):"Agrega productos al pedido"}
async function load(){try{products=await api("/products");renderCatalog();renderCart();$("#connection").textContent="Conectado";await loadOrders();await loadReport();await loadStock();await loadSuppliers();await loadPurchases();await loadRecipes()}catch(e){$("#connection").textContent="Sin conexión";$("#message").textContent=e.message}}
async function loadStock(){const rows=await api("/stock");$("#stock-list").innerHTML=rows.length?rows.map(x=>`<div class="product-line"><span><b>${x.name}</b><br><small>${x.current_stock} ${x.unit} · mínimo ${x.min_stock} ${x.unit}</small></span><b>${x.current_stock<=x.min_stock?"⚠ Bajo": "Disponible"}</b></div>`).join(""):"No hay insumos registrados."}
async function loadSuppliers(){const rows=await api("/suppliers");$("#supplier-list").innerHTML=rows.length?rows.map(x=>`<div class="product-line"><span><b>${x.name}</b><br><small>${x.rut||""} · ${x.phone||""} · ${x.email||""}</small></span></div>`).join(""):"No hay proveedores registrados."}
$("#stock-form").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{await api("/stock",{method:"POST",body:JSON.stringify({name:f.get("name"),unit:f.get("unit"),currentStock:Number(f.get("currentStock")),minStock:Number(f.get("minStock"))})});e.currentTarget.reset();await loadStock()}catch(err){alert(err.message)}});
$("#supplier-form").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{await api("/suppliers",{method:"POST",body:JSON.stringify(Object.fromEntries(f.entries()))});e.currentTarget.reset();await loadSuppliers()}catch(err){alert(err.message)}});
$("#refresh-stock").onclick=loadStock;$("#refresh-suppliers").onclick=loadSuppliers;
$("#nav").addEventListener("click",e=>{const b=e.target.closest("[data-view]");if(!b)return;document.querySelectorAll("nav button").forEach(x=>x.classList.toggle("active",x===b));document.querySelectorAll(".view").forEach(x=>x.classList.toggle("active",x.id===b.dataset.view))});
$("#categories").addEventListener("click",e=>{if(e.target.dataset.cat){category=e.target.dataset.cat;renderCatalog()}});
$("#catalog").addEventListener("click",e=>{const b=e.target.closest("[data-id]");if(!b)return;const p=products.find(x=>x.id===Number(b.dataset.id));if(/1\/4 pollo|Costillar|Chuleta|Lomito/i.test(p.name)){pendingProduct=p;$("#modifier-options").innerHTML=["mayo","arroz","papas fritas"].map(x=>`<label><input type="checkbox" value="${x}"> ${x}</label>`).join("");$("#modifiers").showModal()}else{cart.push({...p,quantity:1,modifiers:[]});renderCart()}});
$("#add-modifiers").addEventListener("click",e=>{const selected=[...$("#modifier-options").querySelectorAll(":checked")].map(x=>x.value);if(!selected.length||selected.length>2){e.preventDefault();alert("Selecciona uno o dos agregados.");return}cart.push({...pendingProduct,quantity:1,modifiers:selected});renderCart()});
$("#cart").addEventListener("click",e=>{const i=e.target.dataset.remove;if(i!==undefined){cart.splice(Number(i),1);renderCart()}});
$("#charge").addEventListener("click",async()=>{try{const r=await api("/orders",{method:"POST",body:JSON.stringify({orderType:$("#order-type").value,customer:$("#customer").value,paymentMethod:$("#payment").value,items:cart.map(x=>({productId:x.id,quantity:x.quantity,modifiers:x.modifiers}))})});$("#message").textContent=`Pedido ${r.orderNumber} cobrado: ${money(r.total)}`;cart=[];$("#customer").value="";renderCart();await loadOrders();await loadReport()}catch(e){$("#message").textContent=e.message}});
async function loadOrders(){const rows=await api("/orders");$("#orders").innerHTML=rows.length?rows.map(x=>`<div class="order-line"><span><b>${x.order_number}</b><br><small>${x.order_type} · ${x.payment_method} · ${x.created_at}</small></span><b>${money(x.total)}</b></div>`).join(""):"Todavía no hay pedidos."}
async function loadReport(){const r=await api("/reports/today");$("#report").innerHTML=`<div class="stat"><small>Ventas del día</small><strong>${money(r.sales)}</strong></div><div class="stat"><small>Pedidos</small><strong>${r.orders}</strong></div><div class="stat"><small>Medios de pago</small>${r.payments.map(x=>`<p>${x.payment_method}: <b>${money(x.total)}</b></p>`).join("")||"Sin ventas"}</div>`}
$("#refresh-orders").onclick=loadOrders;$("#refresh-report").onclick=loadReport;
$("#product-form").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{await api("/products",{method:"POST",body:JSON.stringify({name:f.get("name"),category:f.get("category"),price:Number(f.get("price")),unit:f.get("unit")})});e.currentTarget.reset();await load()}catch(err){alert(err.message)}});

let purchaseLines=[];
async function loadPurchases(){
 const [suppliers,stock,rows]=await Promise.all([api("/suppliers"),api("/stock"),api("/purchases")]);
 $("#purchase-supplier").innerHTML='<option value="">Sin proveedor</option>'+suppliers.map(x=>`<option value="${x.id}">${x.name}</option>`).join("");
 $("#purchase-stock").innerHTML=stock.map(x=>`<option value="${x.id}">${x.name} (${x.unit})</option>`).join("");
 $("#purchase-list").innerHTML=rows.length?rows.map(x=>`<div class="product-line"><span><b>Compra #${x.id}</b><br><small>${x.supplier_name||"Sin proveedor"} · ${x.invoice_number||"Sin documento"} · ${x.purchase_date}</small></span><b>${money(x.total)}</b></div>`).join(""):"No hay compras registradas.";
}
function renderPurchaseLines(){$("#purchase-lines").innerHTML=purchaseLines.map((x,i)=>`<div class="product-line"><span>${x.name}: ${x.quantity} × ${money(x.unitCost)}</span><button type="button" data-purchase-remove="${i}">Quitar</button></div>`).join("")}
$("#add-purchase-line").onclick=()=>{const id=Number($("#purchase-stock").value),stockName=$("#purchase-stock").selectedOptions[0]?.text||"",quantity=Number($("#purchase-qty").value),unitCost=Number($("#purchase-cost").value);if(!id||!Number.isFinite(quantity)||quantity<=0||!Number.isSafeInteger(unitCost)||unitCost<0){alert("Revisa insumo, cantidad y costo.");return}purchaseLines.push({stockItemId:id,name:stockName,quantity,unitCost});renderPurchaseLines()};
$("#purchase-lines").addEventListener("click",e=>{const i=e.target.dataset.purchaseRemove;if(i!==undefined){purchaseLines.splice(Number(i),1);renderPurchaseLines()}});
$("#purchase-form").addEventListener("submit",async e=>{e.preventDefault();if(!purchaseLines.length){alert("Agrega al menos un insumo.");return}const f=new FormData(e.currentTarget);try{await api("/purchases",{method:"POST",body:JSON.stringify({supplierId:f.get("supplierId")||null,invoiceNumber:f.get("invoiceNumber"),items:purchaseLines})});purchaseLines=[];renderPurchaseLines();e.currentTarget.reset();await loadStock();await loadPurchases();alert("Compra registrada y stock actualizado.")}catch(err){alert(err.message)}});
$("#refresh-purchases").onclick=loadPurchases;

if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});load();

async function loadRecipes(){
 const [productsRows,stockRows,recipesRows]=await Promise.all([api("/products"),api("/stock"),api("/recipes")]);
 $("#recipe-product").innerHTML=productsRows.map(x=>`<option value="${x.id}">${x.name}</option>`).join("");
 $("#recipe-stock").innerHTML=stockRows.map(x=>`<option value="${x.id}">${x.name} (${x.unit})</option>`).join("");
 $("#recipe-list").innerHTML=recipesRows.length?recipesRows.map(x=>`<div class="product-line"><span><b>${x.product_name}</b><br><small>${x.quantity} ${x.unit} de ${x.stock_name} por unidad vendida</small></span></div>`).join(""):"Todavía no hay recetas configuradas.";
}
$("#recipe-form").addEventListener("submit",async e=>{
 e.preventDefault();
 const productId=Number($("#recipe-product").value),stockItemId=Number($("#recipe-stock").value),quantity=Number($("#recipe-quantity").value);
 if(!productId||!stockItemId||!Number.isFinite(quantity)||quantity<=0){alert("Completa producto, insumo y cantidad.");return}
 try{await api("/recipes",{method:"POST",body:JSON.stringify({productId,stockItemId,quantity})});$("#recipe-quantity").value="";await loadRecipes();alert("Receta guardada. Se descontará al cobrar.");}
 catch(err){alert(err.message)}
});
$("#refresh-recipes").onclick=loadRecipes;
