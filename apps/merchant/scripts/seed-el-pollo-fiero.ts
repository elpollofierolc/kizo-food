/**
 * El Pollo Fiero initial menu.
 *
 * Run after database migrations and after the merchant account exists:
 *   bun run db:seed:pollo-fiero
 *
 * Safe to re-run: stable IDs + UPSERTs prevent duplicate categories/items.
 * Only prices explicitly confirmed by the owner are included.
 */
import { getDatabase } from '../src/db/connection'

const db = getDatabase()

const merchant = db.query<{ id: string }, []>(
  "SELECT id FROM merchants WHERE slug = 'el-pollo-fiero' OR business_name = 'El Pollo Fiero' ORDER BY CASE WHEN slug = 'el-pollo-fiero' THEN 0 ELSE 1 END LIMIT 1"
).get()

if (!merchant) {
  console.error('El Pollo Fiero merchant account was not found. Create or rename the merchant account to El Pollo Fiero first. No data was changed.')
  process.exit(1)
}

const merchantId = merchant.id

const seed = db.transaction(() => {
  db.run(
    "UPDATE merchants SET business_name = ?, updated_at = datetime('now') WHERE id = ?",
    ['El Pollo Fiero', merchantId]
  )

  const categories = [
    { id: 'epf_cat_colaciones', name: 'Colaciones', sort: 1 },
    { id: 'epf_cat_bebidas', name: 'Bebidas', sort: 2 },
  ]

  for (const category of categories) {
    db.run(
      `INSERT INTO menu_categories
        (id, merchant_id, name, sort_order, available_online, available_in_store)
       VALUES (?, ?, ?, ?, 1, 1)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name, sort_order = excluded.sort_order`,
      [category.id, merchantId, category.name, category.sort]
    )
  }

  const colaciones = [
    { id: 'epf_item_colacion_pollo', name: 'Colación 1/4 pollo' },
    { id: 'epf_item_colacion_costillar', name: 'Colación costillar' },
    { id: 'epf_item_colacion_chuleta', name: 'Colación chuleta' },
    { id: 'epf_item_colacion_lomito', name: 'Colación lomito' },
  ]

  for (const [sort, item] of colaciones.entries()) {
    db.run(
      `INSERT INTO menu_items
        (id, merchant_id, category_id, name, description, price_cents, price_type, is_available, available_online, sort_order)
       VALUES (?, ?, 'epf_cat_colaciones', ?, ?, 600000, 'FIXED', 1, 1, ?)
       ON CONFLICT(id) DO UPDATE SET
         category_id = excluded.category_id, name = excluded.name,
         description = excluded.description, price_cents = excluded.price_cents,
         price_type = excluded.price_type, is_available = 1,
         available_online = 1, sort_order = excluded.sort_order`,
      [item.id, merchantId, item.name, 'Incluye elección de 1 o 2 agregados.', sort]
    )
  }

  db.run(
    `INSERT INTO modifier_groups
      (id, merchant_id, name, min_required, max_allowed, is_mandatory, input_order)
     VALUES ('epf_mg_agregados', ?, 'Elige 1 o 2 agregados', 1, 2, 1, 1)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name, min_required = 1, max_allowed = 2,
       is_mandatory = 1`,
    [merchantId]
  )

  const agregados = [
    { id: 'epf_mod_mayo', name: 'Mayo' },
    { id: 'epf_mod_arroz', name: 'Arroz' },
    { id: 'epf_mod_papas_fritas', name: 'Papas fritas' },
  ]

  for (const [sort, modifier] of agregados.entries()) {
    db.run(
      `INSERT INTO modifiers (id, group_id, name, price_cents, is_available, sort_order)
       VALUES (?, 'epf_mg_agregados', ?, 0, 1, ?)
       ON CONFLICT(id) DO UPDATE SET
         group_id = excluded.group_id, name = excluded.name,
         price_cents = 0, is_available = 1, sort_order = excluded.sort_order`,
      [modifier.id, modifier.name, sort]
    )
  }

  for (const item of colaciones) {
    db.run(
      `INSERT INTO menu_item_modifier_groups (item_id, group_id, sort_order)
       VALUES (?, 'epf_mg_agregados', 1)
       ON CONFLICT(item_id, group_id) DO UPDATE SET sort_order = 1`,
      [item.id]
    )
  }

  const bebidas = [
    { id: 'epf_item_coca_cola_15l', name: 'Coca-Cola 1,5 L', price: 250000 },
    { id: 'epf_item_fanta_500cc', name: 'Fanta 500 cc', price: 140000 },
    { id: 'epf_item_sprite_lata', name: 'Sprite lata', price: 120000 },
  ]

  for (const [sort, item] of bebidas.entries()) {
    db.run(
      `INSERT INTO menu_items
        (id, merchant_id, category_id, name, price_cents, price_type, is_available, available_online, sort_order)
       VALUES (?, ?, 'epf_cat_bebidas', ?, ?, 'FIXED', 1, 1, ?)
       ON CONFLICT(id) DO UPDATE SET
         category_id = excluded.category_id, name = excluded.name,
         price_cents = excluded.price_cents, price_type = 'FIXED',
         is_available = 1, available_online = 1, sort_order = excluded.sort_order`,
      [item.id, merchantId, item.name, item.price, sort]
    )
  }
})

seed()
console.log('El Pollo Fiero menu installed: 4 colaciones, 3 add-ons and 3 drinks.')
process.exit(0)
