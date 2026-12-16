/**
 * Inventory API: stock ledger, purchase lots, adjustments, waste and alerts.
 */
import { Hono } from 'hono'
import { getDatabase } from '../db/connection'
import { generateId } from '../utils/id'
import { authenticate, requireOwnMerchant, requireRole } from '../middleware/auth'
import type { AuthContext } from '../middleware/auth'

export const inventory = new Hono()
const units = ['unit','kg','g','l','ml'] as const
const movementTypes = ['purchase','adjustment_in','adjustment_out','waste'] as const

inventory.get('/api/merchants/:id/inventory/items', authenticate, requireOwnMerchant, (c: AuthContext) => {
  const merchantId=c.req.param('id')!, db=getDatabase()
  const items=db.query(`SELECT i.*,
    COALESCE((SELECT SUM(m.quantity_delta) FROM inventory_movements m WHERE m.inventory_item_id=i.id),0) AS stock_on_hand,
    (SELECT MIN(l.expires_on) FROM inventory_lots l WHERE l.inventory_item_id=i.id AND l.quantity_remaining>0 AND l.expires_on IS NOT NULL) AS next_expiry
    FROM inventory_items i WHERE i.merchant_id=? AND i.is_active=1 ORDER BY i.name`).all(merchantId)
  return c.json({items})
})
inventory.post('/api/merchants/:id/inventory/items', authenticate, requireOwnMerchant, requireRole('owner','manager'), async (c: AuthContext) => {
  const merchantId=c.req.param('id')!, body=await c.req.json()
  const name=typeof body.name==='string'?body.name.trim():'', unit=typeof body.unit==='string'?body.unit:'unit'
  const minimum=Number(body.minimumStock??0)
  if(!name) return c.json({error:'name is required'},400)
  if(!(units as readonly string[]).includes(unit)) return c.json({error:'Invalid unit'},400)
  if(!Number.isFinite(minimum)||minimum<0) return c.json({error:'minimumStock must be >= 0'},400)
  const id=generateId('inv')
  getDatabase().query('INSERT INTO inventory_items (id,merchant_id,name,unit,minimum_stock,notes) VALUES (?,?,?,?,?,?)')
    .run(id,merchantId,name,unit,minimum,typeof body.notes==='string'?body.notes.trim():null)
  return c.json({id,name,unit,minimumStock:minimum},201)
})
inventory.patch('/api/merchants/:id/inventory/items/:itemId', authenticate, requireOwnMerchant, requireRole('owner','manager'), async (c: AuthContext) => {
  const merchantId=c.req.param('id')!, itemId=c.req.param('itemId')!, body=await c.req.json(), db=getDatabase()
  const current=db.query('SELECT name,unit,minimum_stock,notes FROM inventory_items WHERE id=? AND merchant_id=? AND is_active=1').get(itemId,merchantId) as any
  if(!current) return c.json({error:'Inventory item not found'},404)
  const name=typeof body.name==='string'?body.name.trim():current.name
  const unit=body.unit??current.unit, minimum=body.minimumStock===undefined?current.minimum_stock:Number(body.minimumStock)
  if(!name||!(units as readonly string[]).includes(unit)||!Number.isFinite(minimum)||minimum<0) return c.json({error:'Invalid item data'},400)
  db.query("UPDATE inventory_items SET name=?,unit=?,minimum_stock=?,notes=?,updated_at=datetime('now') WHERE id=?")
    .run(name,unit,minimum,body.notes===undefined?current.notes:body.notes,itemId)
  return c.json({ok:true})
})
inventory.post('/api/merchants/:id/inventory/movements', authenticate, requireOwnMerchant, requireRole('owner','manager'), async (c: AuthContext) => {
  const merchantId=c.req.param('id')!, body=await c.req.json(), db=getDatabase()
  const itemId=typeof body.itemId==='string'?body.itemId:'', type=typeof body.type==='string'?body.type:'', quantity=Number(body.quantity)
  if(!(movementTypes as readonly string[]).includes(type)) return c.json({error:'Invalid movement type'},400)
  if(!itemId||!Number.isFinite(quantity)||quantity<=0) return c.json({error:'itemId and positive quantity are required'},400)
  const item=db.query('SELECT id,unit FROM inventory_items WHERE id=? AND merchant_id=? AND is_active=1').get(itemId,merchantId) as any
  if(!item) return c.json({error:'Inventory item not found'},404)
  const delta=type==='purchase'||type==='adjustment_in'?quantity:-quantity
  const stock=db.query('SELECT COALESCE(SUM(quantity_delta),0) AS qty FROM inventory_movements WHERE inventory_item_id=?').get(itemId) as any
  if(stock.qty+delta < -0.000001) return c.json({error:'Insufficient stock'},409)
  const expires=typeof body.expiresOn==='string'&&body.expiresOn?body.expiresOn:null
  if(expires&&!/^\d{4}-\d{2}-\d{2}$/.test(expires)) return c.json({error:'expiresOn must be YYYY-MM-DD'},400)
  const id=generateId('imv'), lotId=type==='purchase'?generateId('lot'):null
  const tx=db.transaction(()=>{
    db.query('INSERT INTO inventory_movements (id,merchant_id,inventory_item_id,movement_type,quantity_delta,unit_cost,reference,notes) VALUES (?,?,?,?,?,?,?,?)')
      .run(id,merchantId,itemId,type,delta,body.unitCost===undefined?null:Number(body.unitCost),body.reference??null,body.notes??null)
    if(lotId) db.query('INSERT INTO inventory_lots (id,merchant_id,inventory_item_id,inventory_movement_id,quantity_received,quantity_remaining,expires_on,supplier_name) VALUES (?,?,?,?,?,?,?,?)')
      .run(lotId,merchantId,itemId,id,quantity,quantity,expires,body.supplierName??null)
    if(type==='waste'||type==='adjustment_out'){
      const lots=db.query('SELECT id,quantity_remaining FROM inventory_lots WHERE inventory_item_id=? AND quantity_remaining>0 ORDER BY CASE WHEN expires_on IS NULL THEN 1 ELSE 0 END,expires_on,created_at').all(itemId) as any[]
      let left=quantity
      for(const lot of lots){if(left<=0)break;const take=Math.min(left,lot.quantity_remaining);db.query('UPDATE inventory_lots SET quantity_remaining=quantity_remaining-? WHERE id=?').run(take,lot.id);left-=take}
    }
  })
  tx()
  return c.json({id,quantityDelta:delta,unit:item.unit},201)
})
inventory.get('/api/merchants/:id/inventory/movements', authenticate, requireOwnMerchant, (c: AuthContext) => {
  const rows=getDatabase().query(`SELECT m.*,i.name AS item_name,i.unit FROM inventory_movements m JOIN inventory_items i ON i.id=m.inventory_item_id WHERE m.merchant_id=? ORDER BY m.created_at DESC LIMIT 300`).all(c.req.param('id')!)
  return c.json({movements:rows})
})
inventory.get('/api/merchants/:id/inventory/alerts', authenticate, requireOwnMerchant, (c: AuthContext) => {
  const rows=getDatabase().query(`SELECT i.id,i.name,i.unit,i.minimum_stock,COALESCE(SUM(m.quantity_delta),0) AS stock_on_hand,
    (SELECT MIN(l.expires_on) FROM inventory_lots l WHERE l.inventory_item_id=i.id AND l.quantity_remaining>0 AND l.expires_on IS NOT NULL) AS next_expiry
    FROM inventory_items i LEFT JOIN inventory_movements m ON m.inventory_item_id=i.id
    WHERE i.merchant_id=? AND i.is_active=1 GROUP BY i.id
    HAVING stock_on_hand<=i.minimum_stock OR next_expiry<=date('now','+7 days') ORDER BY next_expiry`).all(c.req.param('id')!)
  return c.json({alerts:rows})
})


inventory.get('/api/merchants/:id/inventory/recipes/:menuItemId', authenticate, requireOwnMerchant, (c: AuthContext) => {
  const merchantId=c.req.param('id')!, menuItemId=c.req.param('menuItemId')!
  const db=getDatabase()
  const menuItem=db.query('SELECT id,name FROM menu_items WHERE id=? AND merchant_id=?').get(menuItemId,merchantId)
  if(!menuItem) return c.json({error:'Menu item not found'},404)
  const recipe=db.query(`SELECT r.id,r.inventory_item_id,r.quantity_per_menu_item,i.name,i.unit
    FROM inventory_recipes r JOIN inventory_items i ON i.id=r.inventory_item_id
    WHERE r.menu_item_id=? AND r.merchant_id=? ORDER BY i.name`).all(menuItemId,merchantId)
  return c.json({menuItem,recipe})
})
inventory.put('/api/merchants/:id/inventory/recipes/:menuItemId', authenticate, requireOwnMerchant, requireRole('owner','manager'), async (c: AuthContext) => {
  const merchantId=c.req.param('id')!, menuItemId=c.req.param('menuItemId')!, body=await c.req.json()
  if(!Array.isArray(body.ingredients)) return c.json({error:'ingredients array is required'},400)
  const db=getDatabase()
  const menuItem=db.query('SELECT id FROM menu_items WHERE id=? AND merchant_id=?').get(menuItemId,merchantId)
  if(!menuItem) return c.json({error:'Menu item not found'},404)
  const seen=new Set<string>()
  for(const row of body.ingredients){
    if(typeof row.inventoryItemId!=='string'||seen.has(row.inventoryItemId)||!Number.isFinite(Number(row.quantity))||Number(row.quantity)<=0)
      return c.json({error:'Each ingredient needs a unique inventoryItemId and positive quantity'},400)
    seen.add(row.inventoryItemId)
    const exists=db.query('SELECT id FROM inventory_items WHERE id=? AND merchant_id=? AND is_active=1').get(row.inventoryItemId,merchantId)
    if(!exists) return c.json({error:'An inventory item does not exist'},400)
  }
  const tx=db.transaction(()=>{
    db.query('DELETE FROM inventory_recipes WHERE menu_item_id=? AND merchant_id=?').run(menuItemId,merchantId)
    for(const row of body.ingredients) db.query('INSERT INTO inventory_recipes (id,merchant_id,menu_item_id,inventory_item_id,quantity_per_menu_item) VALUES (?,?,?,?,?)')
      .run(generateId('rcp'),merchantId,menuItemId,row.inventoryItemId,Number(row.quantity))
  })
  tx()
  return c.json({ok:true,ingredientCount:body.ingredients.length})
})
