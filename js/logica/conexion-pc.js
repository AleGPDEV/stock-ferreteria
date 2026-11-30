/* Laptop conectada a la PC principal: la laptop usa los datos de la PC (por el WiFi del local) para consultar y
 * editar productos, proveedores, estantes y etiquetas. No vende: la caja, las ventas y los usuarios son solo de la PC.
 *
 * La laptop guarda como siempre (calcularCambios), pero en vez de escribir su base manda a la PC solo lo que cambió,
 * con cómo estaba antes (cambiosParaPC). La PC lo junta con lo suyo campo por campo (aplicarCambiosDeLaptop): si la
 * laptop cambió el precio y en la caja se vendió el mismo producto, queda el precio nuevo y el stock de la venta.
 * El stock se suma como diferencia (la laptop sumó 5 → la PC suma 5 a lo que tiene ahora), nunca se pisa. */
'use strict';

const TABLAS_LAPTOP = ['productos', 'proveedores'];
/** De la configuración: lo de cada computadora (la impresora de etiquetas o de tickets de la laptop es otra). */
const CONFIG_LOCAL = ['ajustesEtiquetas', 'ajustesTicket', 'rollo7040'];
/** De la configuración que la laptop nunca cambia en la PC (numeración de ventas y cajas, clave de recuperación…). */
const CONFIG_SOLO_PC = ['numVenta', 'numCaja', 'recuperacion', 'ejemplo'];
/** Listas que solo crecen: se agregan las entradas nuevas en vez de reemplazar la lista. */
const CONFIG_AGREGAR = ['historialPrecios'];

const parsear = (j) => { try { return JSON.parse(j); } catch (e) { return null; } };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * (Laptop) Pasa los cambios de calcularCambios a lo que se manda a la PC, usando la foto de lo guardado para saber
 * cómo estaba cada cosa antes. Devuelve { productos, proveedores, movimientos, config, agregar, locales } o { error }.
 */
function cambiosParaPC(cambios, foto) {
  if (!cambios) return null;
  if (cambios.completo || !foto) return { error: 'En una computadora conectada a la PC principal no se puede reemplazar todo (restaurar una copia o borrar los datos). Hacelo en la PC.' };
  const r = { productos: { upsert: [], borrar: [] }, proveedores: { upsert: [], borrar: [] }, movimientos: [], config: {}, agregar: {}, locales: {} };
  for (const t of TABLAS_LAPTOP) {
    for (const f of (cambios.upsert && cambios.upsert[t]) || []) {
      const antes = foto[t] && foto[t].has(f.id) ? parsear(foto[t].get(f.id)) : null;
      r[t].upsert.push({ id: f.id, nuevo: parsear(f.datos), antes });
    }
    r[t].borrar = ((cambios.borrar && cambios.borrar[t]) || []).slice();
  }
  r.movimientos = ((cambios.upsert && cambios.upsert.movimientos) || []).map((f) => parsear(f.datos)).filter(Boolean);
  if (cambios.config != null) {
    const nueva = parsear(cambios.config) || {};
    const vieja = parsear(foto.config) || {};
    for (const k of new Set([...Object.keys(nueva), ...Object.keys(vieja)])) {
      if (igual(nueva[k], vieja[k])) continue;
      if (CONFIG_LOCAL.includes(k)) { r.locales[k] = nueva[k]; continue; }
      if (CONFIG_SOLO_PC.includes(k)) continue;
      if (CONFIG_AGREGAR.includes(k)) {
        const ya = new Set((Array.isArray(vieja[k]) ? vieja[k] : []).map((x) => JSON.stringify(x)));
        r.agregar[k] = (Array.isArray(nueva[k]) ? nueva[k] : []).filter((x) => !ya.has(JSON.stringify(x)));
        continue;
      }
      r.config[k] = nueva[k] === undefined ? null : nueva[k];
    }
  }
  return r;
}

/** ¿Hay algo para mandar a la PC? (los cambios de la laptop pueden ser solo de cosas que no viajan: usuarios, cajas…) */
const hayParaPC = (c) => !!c && (TABLAS_LAPTOP.some((t) => c[t].upsert.length || c[t].borrar.length) || c.movimientos.length
  || Object.keys(c.config).length || Object.values(c.agregar).some((l) => l.length));

/**
 * (PC) Junta en d los cambios que mandó la laptop. Cada producto o proveedor se cambia solo en los campos que la
 * laptop tocó; el stock, como diferencia. Uno que la PC borró mientras tanto no vuelve. Devuelve { cambios } (cuántas
 * cosas cambió) o { error }.
 */
function aplicarCambiosDeLaptop(d, c) {
  if (!c || typeof c !== 'object') return { error: 'El pedido no se entiende.' };
  let cambios = 0;
  for (const t of TABLAS_LAPTOP) {
    const parte = c[t] || {};
    const lista = Array.isArray(d[t]) ? d[t] : (d[t] = []);
    for (const u of Array.isArray(parte.upsert) ? parte.upsert : []) {
      const nuevo = u && u.nuevo;
      if (!nuevo || typeof nuevo !== 'object' || nuevo.id == null || nuevo.id !== u.id) continue;
      const actual = lista.find((x) => x.id === u.id);
      const antes = u.antes && typeof u.antes === 'object' ? u.antes : null;
      if (!actual) {
        if (!antes) { lista.push(nuevo); cambios++; } // nuevo de la laptop (si ya existía y la PC lo borró, no vuelve)
        continue;
      }
      for (const k of new Set([...Object.keys(nuevo), ...Object.keys(antes || {})])) {
        if (k === 'id' || (antes && igual(nuevo[k], antes[k]))) continue;
        if (k === 'stock' && antes && Number.isFinite(Number(nuevo.stock)) && Number.isFinite(Number(antes.stock))) {
          const dif = Number(nuevo.stock) - Number(antes.stock);
          actual.stock = Math.round(((Number(actual.stock) || 0) + dif) * 1000) / 1000;
        } else if (k in nuevo) actual[k] = nuevo[k];
        else delete actual[k];
      }
      cambios++;
    }
    for (const id of Array.isArray(parte.borrar) ? parte.borrar : []) {
      const i = lista.findIndex((x) => x.id === id);
      if (i >= 0) { lista.splice(i, 1); cambios++; }
    }
  }
  const movs = Array.isArray(d.movimientos) ? d.movimientos : (d.movimientos = []);
  const yaMov = new Set(movs.map((m) => m.id));
  for (const m of Array.isArray(c.movimientos) ? c.movimientos : []) {
    if (!m || typeof m !== 'object' || m.id == null || yaMov.has(m.id)) continue;
    movs.push(m); yaMov.add(m.id); cambios++;
  }
  for (const [k, v] of Object.entries(c.config && typeof c.config === 'object' ? c.config : {})) {
    if (CONFIG_LOCAL.includes(k) || CONFIG_SOLO_PC.includes(k) || ['productos', 'proveedores', 'usuarios', 'ventas', 'movimientos', 'cajas'].includes(k)) continue;
    if (v === null) delete d[k]; else d[k] = v;
    cambios++;
  }
  for (const [k, lista] of Object.entries(c.agregar && typeof c.agregar === 'object' ? c.agregar : {})) {
    if (!CONFIG_AGREGAR.includes(k) || !Array.isArray(lista)) continue;
    if (!Array.isArray(d[k])) d[k] = [];
    const ya = new Set(d[k].map((x) => JSON.stringify(x)));
    for (const x of lista) if (!ya.has(JSON.stringify(x))) { d[k].push(x); cambios++; }
  }
  return { cambios };
}

/** (PC) Los datos que se mandan a la laptop: todo menos ventas y cajas (la laptop no vende). */
function datosDeLaPCParaLaptop(d) {
  const copia = {};
  for (const [k, v] of Object.entries(d)) copia[k] = v;
  copia.ventas = [];
  copia.cajas = [];
  return JSON.stringify(copia);
}
