// The API resolves the tenant's category mapping. Legacy menus retain their existing route.
export function isJuiceItem(item) {
  if (item?.productionStation) return item.productionStation === 'juicer';
  return String(item?.category || '').trim().toLowerCase() === 'juices';
}

// Trusted SQL aliases only; category values stay in the database, never SQL text.
export function stationSQL(alias = 'menu_items') {
  if (!/^[a-z_]+$/.test(alias)) throw new Error('Invalid menu alias');
  // With the Juicer module switched off (settings.juicer_module), juice goes to the Chef instead.
  return `CASE WHEN NOT COALESCE((SELECT st.juicer_module FROM settings st WHERE st.id=1),TRUE) THEN 'kitchen' ELSE COALESCE((SELECT cr.station FROM menu_category_routes cr WHERE cr.category_key=lower(btrim(${alias}.category))), CASE WHEN lower(btrim(${alias}.category))='juices' THEN 'juicer' ELSE 'kitchen' END) END AS "productionStation"`;
}
