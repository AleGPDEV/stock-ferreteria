// Laptop conectada a la PC principal: qué cambios viajan y cómo los junta la PC (js/logica/conexion-pc.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../js/cargar-en-node.js');

const copia = (x) => JSON.parse(JSON.stringify(x));
function base() {
  const d = app.baseVacia();
  d.productos = [
    { id: 'a', codigo: 'A', nombre: 'Alicate', precio: 1, stock: 10, categoria: '' },
    { id: 'b', codigo: 'B', nombre: 'Broca', precio: 50, stock: 3 },
  ];
  d.movimientos = [{ id: 'm1', fecha: '2026-11-01T10:00:00Z', productoId: 'a', cantidad: 10 }];
  d.categorias = ['Herramientas manuales'];
  d.historialPrecios = [{ id: 'h1', productoId: 'a', antes: 2, despues: 1 }];
  d.ajustesEtiquetas = { impresora: 'Xprinter PC', oscuridad: 8 };
  d.numVenta = 12;
  return d;
}
/** Lo que haría la laptop: cargar los datos de la PC, cambiar algo y calcular qué mandar. */
function editarEnLaptop(pc, cambiar) {
  const laptop = JSON.parse(app.datosDeLaPCParaLaptop(pc));
  const foto = app.fotoDe(laptop);
  cambiar(laptop);
  const r = app.calcularCambios(foto, laptop);
  return r ? app.cambiosParaPC(r.cambios, foto) : null;
}

test('la PC manda todo menos ventas y cajas', () => {
  const pc = base();
  pc.ventas = [{ id: 'v1', total: 10, items: [] }];
  pc.cajas = [{ id: 'c1' }];
  const l = JSON.parse(app.datosDeLaPCParaLaptop(pc));
  assert.deepEqual([l.ventas, l.cajas], [[], []]);
  assert.equal(l.productos.length, 2);
  assert.equal(pc.ventas.length, 1, 'no toca los datos de la PC');
});

test('el precio que cambió la laptop se aplica; el stock que vendió la PC se respeta', () => {
  const pc = base();
  const c = editarEnLaptop(pc, (l) => { l.productos[0].precio = 450; l.productos[0].categoria = 'Herramientas manuales'; });
  pc.productos[0].stock = 8; // mientras tanto, en la caja se vendieron 2
  const r = app.aplicarCambiosDeLaptop(pc, copia(c));
  assert.ok(r.cambios > 0);
  assert.deepEqual([pc.productos[0].precio, pc.productos[0].stock, pc.productos[0].categoria], [450, 8, 'Herramientas manuales']);
});

test('el stock se suma como diferencia (laptop suma 5, la caja vendió 2)', () => {
  const pc = base();
  const c = editarEnLaptop(pc, (l) => {
    l.productos[0].stock += 5;
    l.movimientos.push({ id: 'm2', fecha: '2026-11-02T10:00:00Z', productoId: 'a', cantidad: 5 });
  });
  pc.productos[0].stock -= 2;
  app.aplicarCambiosDeLaptop(pc, copia(c));
  assert.equal(pc.productos[0].stock, 13);
  assert.deepEqual(pc.movimientos.map((m) => m.id), ['m1', 'm2']);
  // Mandar lo mismo dos veces (se cortó el WiFi y se reintentó) no duplica el movimiento
  app.aplicarCambiosDeLaptop(pc, copia({ ...c, productos: { upsert: [], borrar: [] } }));
  assert.equal(pc.movimientos.length, 2);
});

test('producto nuevo y borrado desde la laptop; uno borrado en la PC no vuelve', () => {
  const pc = base();
  const c = editarEnLaptop(pc, (l) => {
    l.productos.push({ id: 'z', codigo: 'Z', nombre: 'Nuevo', precio: 10, stock: 1 });
    l.productos = l.productos.filter((p) => p.id !== 'b');
    l.productos[0].precio = 99;
  });
  pc.productos = pc.productos.filter((p) => p.id !== 'a'); // la PC borró «a» mientras tanto
  app.aplicarCambiosDeLaptop(pc, copia(c));
  assert.deepEqual(pc.productos.map((p) => p.id), ['z']);
});

test('configuración: categorías viajan; impresora, numeración y clave no; historial de precios se agrega', () => {
  const pc = base();
  const c = editarEnLaptop(pc, (l) => {
    l.categorias = ['Herramientas manuales', 'Sanitaria'];
    l.ajustesEtiquetas = { impresora: 'Otra de la laptop', oscuridad: 12 };
    l.numVenta = 999;
    l.historialPrecios.push({ id: 'h2', productoId: 'b', antes: 50, despues: 60 });
  });
  assert.deepEqual(c.locales.ajustesEtiquetas, { impresora: 'Otra de la laptop', oscuridad: 12 });
  pc.historialPrecios.push({ id: 'h-pc', productoId: 'a', antes: 1, despues: 3 }); // la PC también cambió un precio
  app.aplicarCambiosDeLaptop(pc, copia(c));
  assert.deepEqual(pc.categorias, ['Herramientas manuales', 'Sanitaria']);
  assert.equal(pc.ajustesEtiquetas.impresora, 'Xprinter PC');
  assert.equal(pc.numVenta, 12);
  assert.deepEqual(pc.historialPrecios.map((h) => h.id), ['h1', 'h-pc', 'h2']);
});

test('usuarios y cajas no viajan; reemplazar todo no se puede desde la laptop', () => {
  const pc = base();
  pc.usuarios = [{ id: 'u1', nombre: 'Ale', rol: 'admin', pin: 'x' }];
  const c = editarEnLaptop(pc, (l) => { l.usuarios[0].nombre = 'Otro'; });
  assert.equal(app.hayParaPC(c), false);
  assert.match(app.cambiosParaPC({ completo: true }, null).error, /reemplazar todo/);
  // Un pedido raro no rompe nada
  assert.deepEqual(app.aplicarCambiosDeLaptop(pc, { productos: { upsert: [{ id: 'a', nuevo: { id: 'otro' } }, null] }, config: { ventas: [], numCaja: 5 } }), { cambios: 0 });
  assert.equal(pc.productos[0].id, 'a');
});

/* ---------- La laptop habla con el servidor de la PC (electron/conexion-pc.js ↔ servidor-celular.js) ---------- */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { crearServidorCelular } = require('../electron/servidor-celular.js');
const { crearConexionPC, vincularConPC, urlDeDireccion } = require('../electron/conexion-pc.js');

test('dirección de la PC: con o sin puerto ni http', () => {
  assert.equal(urlDeDireccion('192.168.1.20'), 'http://192.168.1.20:8765');
  assert.equal(urlDeDireccion(' http://192.168.1.20:9000/ '), 'http://192.168.1.20:9000');
  assert.equal(urlDeDireccion('no es una dirección'), null);
});

test('laptop ↔ PC: vincular con código, traer datos, mandar cambios, ver cambios, fotos', async () => {
  const pc = base();
  let version = 1;
  // Hace de pantalla de la PC (lo mismo que js/pantallas/conexion-pc.js, sobre los datos de prueba)
  const pantalla = {
    versionParaLaptop: () => ({ version }),
    datosParaLaptop: () => ({ version, datos: app.datosDeLaPCParaLaptop(pc) }),
    cambiosDesdeLaptop: (c) => { const r = app.aplicarCambiosDeLaptop(pc, c); if (r.cambios) version++; return { ok: true, version, cambios: r.cambios }; },
  };
  const preguntar = async (js) => Function(...Object.keys(pantalla), `return ${js}`)(...Object.values(pantalla));
  let codigo = { codigo: '123456', vence: Date.now() + 60000 };
  const fotos = new Map([['abc.jpg', Buffer.alloc(200, 7)]]);
  const s = crearServidorCelular({
    clave: () => ({ token: 'tok-secreto', pcId: 'pc-9' }), preguntar, puerto: 0, host: '127.0.0.1',
    vincularLaptop: (c) => (codigo && c === codigo.codigo && Date.now() < codigo.vence ? ((codigo = null), { token: 'tok-secreto', pcId: 'pc-9', urls: [] }) : null),
    leerFoto: (n) => fotos.get(n) || null,
    guardarFoto: (n, b) => { fotos.set(n, b); return { nombre: n }; },
  });
  assert.equal(await s.iniciar(), null);
  const dir = `127.0.0.1:${s.puerto}`;
  const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'conexion-')), 'conexion-pc.json');
  try {
    await assert.rejects(vincularConPC(dir, '000000'), /no es correcto/);
    const conf = await vincularConPC(dir, '123456');
    assert.equal(conf.token, 'tok-secreto');
    await assert.rejects(vincularConPC(dir, '123456'), /no es correcto/, 'el código sirve una sola vez');
    fs.writeFileSync(archivo, JSON.stringify(conf));
    const c = crearConexionPC(archivo);
    assert.equal(c.activa, true);
    const datos = JSON.parse(await c.datos());
    assert.equal(datos.productos.length, pc.productos.length);
    assert.deepEqual(await c.revisar(), { cambio: false });
    // La laptop cambia un precio
    const foto = app.fotoDe(datos);
    datos.productos[0].precio = 321;
    await c.enviar(app.cambiosParaPC(app.calcularCambios(foto, datos).cambios, foto));
    assert.equal(pc.productos[0].precio, 321);
    assert.deepEqual(await c.revisar(), { cambio: false }, 'su propio cambio no cuenta como cambio de la PC');
    version++; // la PC cambió algo
    assert.deepEqual(await c.revisar(), { cambio: true });
    // Fotos
    assert.equal((await c.foto('abc.jpg')).length, 200);
    assert.equal(await c.foto('no-esta.jpg'), null);
    await c.subirFoto('nueva-1.webp', Buffer.alloc(300, 1));
    assert.equal(fotos.get('nueva-1.webp').length, 300);
    // Con otro código secreto (la PC hizo «Código nuevo»), la laptop tiene que conectarse de nuevo
    const otra = crearConexionPC(archivo);
    fs.writeFileSync(archivo, JSON.stringify({ ...conf, token: 'otro' }));
    await assert.rejects(crearConexionPC(archivo).datos(), /conectala de nuevo/);
    assert.ok(otra);
  } finally {
    await s.detener();
  }
});

test('vincular: demasiados intentos con el código equivocado se bloquean', async () => {
  const s = crearServidorCelular({ clave: () => ({ token: 't', pcId: 'p' }), preguntar: async () => ({}), puerto: 0, host: '127.0.0.1', vincularLaptop: () => null });
  await s.iniciar();
  try {
    let ultimo;
    for (let i = 0; i < 9; i++) { try { await vincularConPC(`127.0.0.1:${s.puerto}`, '111111'); } catch (e) { ultimo = e.message; } }
    assert.match(ultimo, /Demasiados intentos/);
  } finally {
    await s.detener();
  }
});
