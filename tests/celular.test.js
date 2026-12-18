// Pruebas de la conexión con la app del celular: el servidor de la PC y lo que la pantalla le contesta.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const app = require('../js/cargar-en-node.js');
const { crearServidorCelular, ipsLocales, datosVinculo } = require('../electron/servidor-celular.js');

function base() {
  const d = app.baseVacia();
  d.proveedores.push({ id: 'v1', nombre: 'Herramientas Sur' });
  d.productos.push(
    { id: 'a', codigo: 'MAR-16', barras: ['7790001112223'], nombre: 'Martillo 16 oz', categoria: 'Herramientas', unidad: 'unidad', proveedorId: 'v1', ubicacion: 'C-02', costo: 390, precio: 620, minimo: 4, stock: 10, codigosProv: [{ proveedorId: 'v1', codigo: 'HS-555' }] },
    { id: 'b', codigo: 'CAB-25', nombre: 'Cable 2,5 mm²', categoria: 'Electricidad', unidad: 'm', proveedorId: '', ubicacion: '', costo: 28, precio: 48, minimo: 100, stock: 300 },
    { id: 'c', codigo: 'P-0001', nombre: 'Arandela plana 8 mm', categoria: 'Bulonería', unidad: 'unidad', proveedorId: '', ubicacion: 'A-1', costo: 1, precio: 5, minimo: 0, stock: 500, moneda: 'USD' },
  );
  return d;
}

test('celular: busca por código propio, de barras y de proveedor, sin mandar el costo', () => {
  const d = base();
  for (const c of ['MAR-16', 'mar-16', '7790001112223', 'HS-555']) {
    const r = app.productoCelular(d, c);
    assert.equal(r.producto && r.producto.nombre, 'Martillo 16 oz', c);
    assert.equal('costo' in r.producto, false);
    assert.equal(r.producto.proveedor, 'Herramientas Sur');
    assert.deepEqual(r.producto.barras, ['7790001112223']);
  }
  assert.deepEqual(app.productoCelular(d, 'NO-EXISTE'), { producto: null });
  assert.deepEqual(app.productoCelular(d, ''), { producto: null });
  assert.equal(app.productoCelular(d, 'P-0001').producto.moneda, 'USD');
});

test('celular: busca por nombre con palabras en cualquier orden y sin tildes', () => {
  const d = base();
  assert.deepEqual(app.productosCelular(d, 'plana arandela').productos.map((p) => p.codigo), ['P-0001']);
  assert.deepEqual(app.productosCelular(d, 'BULONERIA').productos.map((p) => p.codigo), ['P-0001']);
  assert.deepEqual(app.productosCelular(d, 'a').productos, []); // muy corto
  assert.equal(app.productosCelular(d, 'm', 1).productos.length, 0);
  const todos = app.productosCelular(d, 'ma', 1);
  assert.equal(todos.productos.length, 1);
  assert.equal(todos.productos[0].nombre, 'Martillo 16 oz'); // primero el que empieza con lo escrito
  assert.ok(todos.productos.every((p) => !('costo' in p)));
});

test('celular: los estantes con su categoría', () => {
  const d = base();
  app.guardarEstante(d, { codigo: 'A-1', categoria: 'Bulonería' });
  const r = app.estantesCelular(d);
  const a1 = r.estantes.find((e) => e.codigo === 'A-1');
  assert.deepEqual({ codigo: a1.codigo, categoria: a1.categoria }, { codigo: 'A-1', categoria: 'Bulonería' });
  assert.match(a1.corto, /^U\d+$/); // el número de la etiqueta del estante
  assert.ok(r.estantes.some((e) => e.codigo === 'C-02'));
});

test('servidor: el QR lleva las direcciones, el token y el pcId', () => {
  const v = datosVinculo({ token: 'tk', pcId: 'id1' }, ['192.168.1.10', '10.0.0.5'], 8765);
  assert.deepEqual(v, { t: 'stock-ferreteria', v: 1, urls: ['http://192.168.1.10:8765', 'http://10.0.0.5:8765'], token: 'tk', pcId: 'id1' });
});

test('servidor: primero las direcciones de la red del local, sin las internas ni las virtuales', () => {
  const ips = ipsLocales({
    'vEthernet (WSL)': [{ family: 'IPv4', address: '172.20.0.1', internal: false }],
    lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.34', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
    Ethernet: [{ family: 'IPv4', address: '169.254.10.2', internal: false }],
  });
  assert.deepEqual(ips, ['192.168.1.34', '172.20.0.1']);
});

function pedir(puerto, ruta, token, metodo = 'GET') {
  return new Promise((ok, mal) => {
    const req = http.request({ host: '127.0.0.1', port: puerto, path: ruta, method: metodo, headers: token ? { Authorization: `Bearer ${token}` } : {} }, (res) => {
      let t = '';
      res.on('data', (c) => { t += c; });
      res.on('end', () => ok({ status: res.statusCode, data: t ? JSON.parse(t) : null }));
    });
    req.on('error', mal);
    req.end();
  });
}

test('servidor: pide el token, contesta lo que dice la pantalla y no deja escribir', async () => {
  const d = base();
  let clave = { token: 'secreto-123', pcId: 'pc-1' };
  const preguntados = [];
  // Hace de pantalla: corre la función pedida sobre los datos de prueba
  const pantalla = { estadoParaCelular: () => ({ listo: true, productos: d.productos.length }), productoParaCelular: (c) => app.productoCelular(d, c), productosParaCelular: (q) => app.productosCelular(d, q), estantesParaCelular: () => app.estantesCelular(d), inventarioParaCelular: () => app.inventarioCelular(d) };
  const preguntar = async (js) => { preguntados.push(js); return Function(...Object.keys(pantalla), `return ${js}`)(...Object.values(pantalla)); };
  const s = crearServidorCelular({ clave: () => clave, preguntar, version: '9.9.9', puerto: 0, host: '127.0.0.1' });
  assert.equal(await s.iniciar(), null);
  const p = s.puerto;
  try {
    assert.equal((await pedir(p, '/api/estado')).status, 401);
    assert.equal((await pedir(p, '/api/estado', 'secreto-12X')).status, 401);
    assert.equal((await pedir(p, '/api/estado', 'otro')).status, 401);
    const e = await pedir(p, '/api/estado', 'secreto-123');
    assert.equal(e.status, 200);
    assert.deepEqual(e.data, { pcId: 'pc-1', nombre: 'Stock Ferretería', version: '9.9.9', listo: true, productos: 3, aviso: '' });
    const r = await pedir(p, '/api/producto?codigo=7790001112223', 'secreto-123');
    assert.equal(r.data.producto.codigo, 'MAR-16');
    const r2 = await pedir(p, `/api/productos?q=${encodeURIComponent('cable 2,5')}`, 'secreto-123');
    assert.deepEqual(r2.data.productos.map((x) => x.codigo), ['CAB-25']);
    assert.ok((await pedir(p, '/api/estantes', 'secreto-123')).data.estantes.length >= 2);
    const inv = (await pedir(p, '/api/inventario', 'secreto-123')).data;
    assert.equal(inv.productos.length, d.productos.length);
    assert.ok(Array.isArray(inv.estantes) && Array.isArray(inv.categorias));
    // Lo escrito por el celular no puede cerrar la llamada a la pantalla e inyectar código
    const malo = `x"); estadoParaCelular("`;
    await pedir(p, `/api/producto?codigo=${encodeURIComponent(malo)}`, 'secreto-123');
    assert.equal(preguntados.at(-1), `productoParaCelular(${JSON.stringify(malo)})`);
    assert.equal((await pedir(p, '/api/ventas', 'secreto-123', 'POST')).status, 404);
    assert.equal((await pedir(p, '/api/estado', 'secreto-123', 'DELETE')).status, 405);
    assert.equal((await pedir(p, '/api/ventas', 'secreto-123')).status, 404);
    assert.equal(s.ultimoPedido.ip, '127.0.0.1');
    // Código nuevo: el celular viejo queda afuera enseguida
    clave = { token: 'nuevo-456', pcId: 'pc-1' };
    assert.equal((await pedir(p, '/api/estado', 'secreto-123')).status, 401);
    assert.equal((await pedir(p, '/api/estado', 'nuevo-456')).status, 200);
  } finally {
    await s.detener();
  }
  assert.equal(s.activo, false);
});

test('servidor: si el programa no responde, el celular recibe el aviso y no datos viejos', async () => {
  const s = crearServidorCelular({ clave: () => ({ token: 't', pcId: 'p' }), preguntar: async () => ({ error: 'El programa no está abierto.', sinPrograma: true }), puerto: 0, host: '127.0.0.1' });
  await s.iniciar();
  try {
    const e = await pedir(s.puerto, '/api/estado', 't');
    assert.equal(e.status, 200);
    assert.equal(e.data.listo, false);
    assert.equal(e.data.aviso, 'El programa no está abierto.');
    const r = await pedir(s.puerto, '/api/producto?codigo=X', 't');
    assert.equal(r.status, 503);
    assert.equal(r.data.error, 'El programa no está abierto.');
  } finally { await s.detener(); }
});

test('servidor: avisa si el puerto está ocupado', async () => {
  const a = crearServidorCelular({ clave: () => ({ token: 't', pcId: 'p' }), preguntar: async () => ({}), puerto: 0, host: '127.0.0.1' });
  await a.iniciar();
  const b = crearServidorCelular({ clave: () => ({ token: 't', pcId: 'p' }), preguntar: async () => ({}), puerto: a.puerto, host: '127.0.0.1' });
  try { assert.match(await b.iniciar(), /lo está usando otro programa/); } finally { await a.detener(); }
});

/* ---------- Fase 2: el celular guarda en la PC ---------- */

test('celular: producto nuevo, idempotente y marcado para revisar, sin costo', () => {
  const d = base();
  app.guardarEstante(d, { codigo: 'A-1', categoria: 'Bulonería' });
  const x = { idCelular: 'cel-1', equipo: 'c1', codigo: 'C1-0001', nombre: 'Tuerca  8 mm', precio: 3, cantidad: 40, ubicacion: 'a-1', costo: 999, proveedor: 'herramientas sur', hace: 1000 };
  const r = app.altaDesdeCelularEn(d, x);
  assert.equal(r.error, undefined);
  assert.equal(r.existia, false);
  const p = d.productos.find((q) => q.codigo === 'C1-0001');
  assert.equal(p.nombre, 'Tuerca 8 mm');
  assert.equal(p.costo, 0);
  assert.equal(p.categoria, 'Bulonería'); // la del estante
  assert.equal(p.ubicacion, 'A-1');
  assert.equal(p.proveedorId, 'v1');
  assert.equal(p.stock, 40);
  assert.equal(p.revisar, true);
  assert.equal(p.creadoPor, 'Celular C1');
  assert.equal(d.movimientos.at(-1).usuario, 'Celular C1');
  // Se cortó el WiFi y el celular reintenta: no se duplica
  const r2 = app.altaDesdeCelularEn(d, x);
  assert.equal(r2.existia, true);
  assert.equal(d.productos.filter((q) => q.codigo === 'C1-0001').length, 1);
  assert.equal(p.stock, 40);
  // El mismo celular corrige el precio y la cantidad antes de que lo revisen
  app.altaDesdeCelularEn(d, { ...x, precio: 4, cantidad: 45 });
  assert.equal(p.precio, 4);
  assert.equal(p.stock, 45);
  // Después de que el administrador lo revisó, el celular ya no cambia sus datos (sí el conteo)
  delete p.revisar;
  app.altaDesdeCelularEn(d, { ...x, nombre: 'Otro nombre', precio: 1, cantidad: 44 });
  assert.equal(p.nombre, 'Tuerca 8 mm');
  assert.equal(p.precio, 4);
  assert.equal(p.stock, 44);
});

test('celular: un producto nuevo con un código que ya existe no pisa al otro', () => {
  const d = base();
  const r = app.altaDesdeCelularEn(d, { idCelular: 'z', equipo: 'C1', codigo: '7790001112223', nombre: 'Otra cosa', precio: 10 });
  assert.match(r.error, /ya es de «Martillo 16 oz»/);
  assert.equal(r.producto.codigo, 'MAR-16');
  assert.equal(d.productos.length, 3);
  assert.match(app.altaDesdeCelularEn(d, { idCelular: 'z', equipo: 'C1', codigo: 'C1-9', nombre: 'X', precio: 10, ubicacion: 'NO-EXISTE' }).error, /no está en el programa/);
  assert.match(app.altaDesdeCelularEn(d, { idCelular: 'z', equipo: '', codigo: 'C1-9', nombre: 'X', precio: 10 }).error, /nombre del celular/);
  assert.match(app.altaDesdeCelularEn(d, { idCelular: 'z', equipo: 'C1', codigo: 'C1-9', nombre: 'X', precio: 0 }).error, /precio/);
});

test('celular: el conteo suma lo que se vendió después de contar (no se pierden ventas)', () => {
  const d = base();
  const martillo = d.productos[0]; // stock 10
  // Se contaron 8 hace 10 minutos; después se vendieron 2 en la caja
  const hace10 = new Date(Date.now() - 10 * 60000).toISOString();
  d.movimientos.push({ id: 'v', fecha: new Date(Date.now() - 5 * 60000).toISOString(), tipo: 'salida', productoId: 'a', cantidad: -2, stockAntes: 12, stockDespues: 10 });
  assert.equal(app.stockDesdeConteo(d, 'a', 8, hace10), 6);
  const r = app.conteoDesdeCelularEn(d, { conteoId: 'k1', equipo: 'C1', codigo: '7790001112223', contado: 8, hace: 10 * 60000 });
  assert.equal(r.error, undefined);
  assert.equal(martillo.stock, 6);
  assert.equal(d.movimientos.at(-1).conteoId, 'k1');
  assert.equal(d.movimientos.at(-1).usuario, 'Celular C1');
  // El celular sigue contando (cada escaneo suma 1) y corrige el mismo conteo: no se cuenta dos veces
  app.conteoDesdeCelularEn(d, { conteoId: 'k1', equipo: 'C1', codigo: 'MAR-16', contado: 9, hace: 10 * 60000 });
  assert.equal(martillo.stock, 7);
  // Reintento igual: no cambia nada
  const movs = d.movimientos.length;
  app.conteoDesdeCelularEn(d, { conteoId: 'k1', equipo: 'C1', codigo: 'MAR-16', contado: 9, hace: 10 * 60000 });
  assert.equal(martillo.stock, 7);
  assert.equal(d.movimientos.length, movs);
  // Sin cantidad: no toca el stock, pero sí el estante y el código de barras nuevo
  app.guardarEstante(d, { codigo: 'B-2', categoria: 'Herramientas' });
  app.conteoDesdeCelularEn(d, { conteoId: 'k2', equipo: 'C1', codigo: 'MAR-16', ubicacion: 'B-2', barra: '7790009998887' });
  assert.equal(martillo.stock, 7);
  assert.equal(martillo.ubicacion, 'B-2');
  assert.ok(martillo.barras.includes('7790009998887'));
  // Nunca el precio ni el nombre de un producto que ya existía
  app.conteoDesdeCelularEn(d, { conteoId: 'k3', equipo: 'C1', codigo: 'MAR-16', nombre: 'X', precio: 1 });
  assert.equal(martillo.precio, 620);
  assert.equal(martillo.nombre, 'Martillo 16 oz');
  assert.match(app.conteoDesdeCelularEn(d, { conteoId: 'k4', equipo: 'C1', codigo: 'NADA' }).error, /ya no está/);
  assert.match(app.conteoDesdeCelularEn(d, { conteoId: 'k4', equipo: 'C1', codigo: 'MAR-16', contado: 1e7 }).error, /demasiado/);
});

test('celular: la hora del conteo es la de la PC (no importa el reloj del celular)', () => {
  const ahora = Date.parse('2026-11-19T15:00:00Z');
  assert.equal(app.contadoElDesde(60000, ahora), '2026-11-19T14:59:00.000Z');
  assert.equal(app.contadoElDesde(-5, ahora), '2026-11-19T15:00:00.000Z');
  assert.equal(app.contadoElDesde(1e12, ahora), '2026-11-12T15:00:00.000Z'); // como mucho una semana
});

test('celular: código libre del celular', () => {
  const d = base();
  assert.deepEqual(app.codigoLibreCelular(d, 'c1'), { codigo: 'C1-0001' });
  d.productos.push({ id: 'z', codigo: 'C1-0007', nombre: 'x', stock: 0 });
  assert.deepEqual(app.codigoLibreCelular(d, 'C1'), { codigo: 'C1-0008' });
  assert.match(app.codigoLibreCelular(d, 'P').error, /nombre de este celular/);
});

function mandar(puerto, ruta, token, cuerpo) {
  return new Promise((ok, mal) => {
    const t = typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo);
    const req = http.request({ host: '127.0.0.1', port: puerto, path: ruta, method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(t) } }, (res) => {
      let s = '';
      res.on('data', (c) => { s += c; });
      res.on('end', () => ok({ status: res.statusCode, data: s ? JSON.parse(s) : null }));
    });
    req.on('error', mal);
    req.end(t);
  });
}

test('servidor: el celular guarda en la PC (alta, conteo, estante) y los errores llegan con su motivo', async () => {
  const d = base();
  const P = {
    productoDesdeCelular: (x) => app.altaDesdeCelularEn(d, x), conteoDesdeCelular: (x) => app.conteoDesdeCelularEn(d, x),
    codigoLibreParaCelular: (e) => app.codigoLibreCelular(d, e), estadoParaCelular: () => ({ listo: true, productos: d.productos.length }),
  };
  const llamadas = [];
  const preguntar = async (js) => { llamadas.push(js); return Function(...Object.keys(P), `return ${js}`)(...Object.values(P)); };
  const s = crearServidorCelular({ clave: () => ({ token: 't', pcId: 'p' }), preguntar, puerto: 0, host: '127.0.0.1' });
  await s.iniciar();
  try {
    const c = await pedir(s.puerto, '/api/codigo-libre?equipo=C2', 't');
    assert.deepEqual(c.data, { codigo: 'C2-0001' });
    // Los estantes se crean solo en la PC: el celular ya no puede crearlos
    const e = await mandar(s.puerto, '/api/estantes', 't', { codigo: 'Q-7', categoria: 'Otra' });
    assert.equal(e.status, 404);
    assert.ok(!app.estantesCelular(d).estantes.some((x) => x.codigo === 'Q-7'));
    assert.equal(typeof app.estanteDesdeCelularEn, 'undefined');
    app.guardarEstante(d, { codigo: 'Z-1', categoria: 'Jardín' }); // creado en la PC
    const a = await mandar(s.puerto, '/api/productos', 't', { idCelular: 'i1', equipo: 'C2', codigo: 'C2-0001', nombre: 'Manguera', precio: 300, cantidad: 2, ubicacion: 'Z-1', costo: 5 });
    assert.equal(a.status, 200);
    assert.equal(a.data.producto.categoria, 'Jardín');
    assert.equal(d.productos.find((p) => p.codigo === 'C2-0001').costo, 0); // el costo ni siquiera pasa
    assert.ok(!llamadas.at(-1).includes('costo'));
    const k = await mandar(s.puerto, '/api/conteos', 't', { conteoId: 'k', equipo: 'C2', codigo: 'MAR-16', contado: 3, hace: 0 });
    assert.equal(k.status, 200);
    assert.equal(k.data.producto.stock, 3);
    const mal = await mandar(s.puerto, '/api/productos', 't', { idCelular: 'i2', equipo: 'C2', codigo: 'MAR-16', nombre: 'X', precio: 1 });
    assert.equal(mal.status, 422);
    assert.match(mal.data.error, /ya es de/);
    assert.equal((await mandar(s.puerto, '/api/productos', 't', 'esto no es json')).status, 400);
    assert.equal((await mandar(s.puerto, '/api/productos', 'otro', {})).status, 401);
    assert.equal((await mandar(s.puerto, '/api/productos', 't', { nombre: 'x'.repeat(40000) })).status, 400);
  } finally { await s.detener(); }
});

/* ---------- Fotos sacadas con el celular ---------- */

// Un JPEG mínimo de verdad (1×1 px)
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');

test('celular: la foto se le asigna al producto (por código o por id) y avisa si reemplaza otra', () => {
  const d = base();
  const r = app.fotoDesdeCelularEn(d, { equipo: 'C1', codigo: '7790001112223', foto: 'cel-1-abc.jpg' });
  assert.equal(r.error, undefined);
  assert.equal(d.productos[0].foto, 'cel-1-abc.jpg');
  assert.equal(r.producto.foto, true);
  assert.equal(r.reemplazo, false);
  assert.equal(app.fotoDesdeCelularEn(d, { equipo: 'C1', productoId: 'a', foto: 'cel-2-abc.jpg' }).reemplazo, true);
  assert.match(app.fotoDesdeCelularEn(d, { equipo: 'C1', codigo: 'NADA', foto: 'x.jpg' }).error, /ya no está/);
  assert.match(app.fotoDesdeCelularEn(d, { equipo: 'C1', codigo: 'MAR-16', foto: '../malo.jpg' }).error, /no es válida/);
  assert.equal(app.productoCelular(d, 'CAB-25').producto.foto, false);
});

test('servidor: recibe la foto, la guarda y la asigna; si el producto no está, la borra', async () => {
  const d = base();
  const guardadas = new Map();
  const borradas = [];
  const P = { fotoDesdeCelular: (x) => app.fotoDesdeCelularEn(d, x) };
  const preguntar = async (js) => Function(...Object.keys(P), `return ${js}`)(...Object.values(P));
  const s = crearServidorCelular({
    clave: () => ({ token: 't', pcId: 'p' }), preguntar, puerto: 0, host: '127.0.0.1',
    guardarFoto: (nombre, bytes) => { guardadas.set(nombre, bytes); return { nombre }; },
    borrarFoto: (nombre) => borradas.push(nombre),
  });
  await s.iniciar();
  try {
    const ok = await mandar(s.puerto, '/api/fotos', 't', { equipo: 'C1', codigo: 'MAR-16', imagen: JPEG.toString('base64') });
    assert.equal(ok.status, 200);
    const nombre = d.productos[0].foto;
    assert.match(nombre, /^cel-\d+-[0-9a-f]{6}\.jpg$/);
    assert.deepEqual(guardadas.get(nombre), JPEG);
    // Con el encabezado data:… también
    assert.equal((await mandar(s.puerto, '/api/fotos', 't', { equipo: 'C1', codigo: 'CAB-25', imagen: 'data:image/jpeg;base64,' + JPEG.toString('base64') })).status, 200);
    // Producto que no existe: la foto no queda tirada
    const no = await mandar(s.puerto, '/api/fotos', 't', { equipo: 'C1', codigo: 'NADA', imagen: JPEG.toString('base64') });
    assert.equal(no.status, 422);
    assert.equal(borradas.length, 1);
    // Lo que no es un JPEG no se guarda
    assert.equal((await mandar(s.puerto, '/api/fotos', 't', { equipo: 'C1', codigo: 'MAR-16', imagen: Buffer.from('<svg></svg>'.repeat(20)).toString('base64') })).status, 400);
    assert.equal((await mandar(s.puerto, '/api/fotos', 't', { equipo: 'C1', codigo: 'MAR-16', imagen: 'no es base64 !!' })).status, 400);
    assert.equal(guardadas.size, 3);
    assert.equal((await mandar(s.puerto, '/api/fotos', 'otro', { imagen: JPEG.toString('base64') })).status, 401);
    // Las fotos nuevas del celular vienen en WebP: se guardan como .webp
    const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(200, 7)]);
    const w = await mandar(s.puerto, '/api/fotos', 't', { equipo: 'C1', codigo: 'MAR-16', imagen: 'data:image/webp;base64,' + WEBP.toString('base64') });
    assert.equal(w.status, 200);
    assert.match(d.productos[0].foto, /^cel-\d+-[0-9a-f]{6}\.webp$/);
    assert.deepEqual(guardadas.get(d.productos[0].foto), WEBP);
  } finally { await s.detener(); }
});

/* ---------- Cambiar de estante desde el celular ---------- */

test('celular: cambiar de estante con la etiqueta del estante (número corto, «UBIC» o nombre)', () => {
  const d = base();
  app.guardarEstante(d, { codigo: 'A-1', categoria: 'Bulonería' });
  app.guardarEstante(d, { codigo: 'D-4', categoria: 'Sanitaria' });
  const corto = app.estantesCelular(d).estantes.find((e) => e.codigo === 'D-4').corto;
  assert.match(corto, /^U\d+$/);
  // Por el número corto de la etiqueta
  let r = app.moverDesdeCelularEn(d, { equipo: 'C1', codigo: '7790001112223', estante: corto });
  assert.equal(r.error, undefined);
  assert.deepEqual([r.antes, r.ahora], ['C-02', 'D-4']);
  assert.equal(d.productos[0].ubicacion, 'D-4');
  assert.equal(r.producto.ubicacion, 'D-4');
  // Por «UBIC nombre» (etiquetas viejas) y por el nombre
  assert.equal(app.moverDesdeCelularEn(d, { equipo: 'C1', codigo: 'MAR-16', estante: 'UBIC A-1' }).ahora, 'A-1');
  assert.equal(app.moverDesdeCelularEn(d, { equipo: 'C1', codigo: 'MAR-16', estante: 'd-4' }).ahora, 'D-4');
  // Al mismo estante: no cambia nada
  assert.equal(app.moverDesdeCelularEn(d, { equipo: 'C1', codigo: 'MAR-16', estante: 'D-4' }).sinCambio, true);
  // Errores: un producto en lugar del estante, un estante que no existe, un producto que no está
  assert.match(app.moverDesdeCelularEn(d, { equipo: 'C1', codigo: 'MAR-16', estante: 'CAB-25' }).error, /Eso es un producto/);
  assert.match(app.moverDesdeCelularEn(d, { equipo: 'C1', codigo: 'MAR-16', estante: 'Z-99' }).error, /no está en el programa/);
  assert.match(app.moverDesdeCelularEn(d, { equipo: 'C1', codigo: 'NADA', estante: 'D-4' }).error, /ya no está/);
  assert.equal(d.productos[0].ubicacion, 'D-4');
});

test('servidor: POST /api/mover cambia el estante en la PC', async () => {
  const d = base();
  app.guardarEstante(d, { codigo: 'D-4', categoria: 'Sanitaria' });
  const P = { moverDesdeCelular: (x) => app.moverDesdeCelularEn(d, x) };
  const preguntar = async (js) => Function(...Object.keys(P), `return ${js}`)(...Object.values(P));
  const s = crearServidorCelular({ clave: () => ({ token: 't', pcId: 'p' }), preguntar, puerto: 0, host: '127.0.0.1' });
  await s.iniciar();
  try {
    const ok = await mandar(s.puerto, '/api/mover', 't', { equipo: 'C1', codigo: 'MAR-16', estante: 'UBIC D-4' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.ahora, 'D-4');
    assert.equal(d.productos[0].ubicacion, 'D-4');
    const mal = await mandar(s.puerto, '/api/mover', 't', { equipo: 'C1', codigo: 'MAR-16', estante: 'MAR-16' });
    assert.equal(mal.status, 422);
    assert.equal(mal.data.noEsEstante, true);
  } finally { await s.detener(); }
});

test('inventario del celular: todos los productos, sin la foto, con «revisar», y las categorías', () => {
  const d = base();
  d.productos[0].fotoData = 'data:image/jpeg;base64,AAAA';
  d.productos[1].revisar = true;
  d.productos[2].categoria = 'Electricidad';
  const r = app.inventarioCelular(d);
  assert.equal(r.productos.length, d.productos.length);
  const de = (id) => r.productos.find((x) => x.codigo === d.productos[id].codigo);
  assert.equal(de(0).foto, true);
  assert.ok(!JSON.stringify(r).includes('AAAA'), 'la foto en sí no viaja');
  assert.equal(de(1).revisar, true);
  assert.equal(de(0).revisar, false);
  assert.ok(r.categorias.includes('Electricidad'));
  const nombres = r.productos.map((x) => x.nombre);
  assert.deepEqual(nombres, nombres.slice().sort((a, b) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' })));
});

test('celular: categorías y subcategorías del programa, al cargar y al corregir un producto', () => {
  const d = base();
  app.crearCategoria(d, 'Herramientas manuales');
  app.crearSubcategoria(d, 'Herramientas manuales', 'Pinzas y alicates');
  const lista = app.estantesCelular(d).categorias;
  assert.deepEqual(lista.find((c) => c.nombre === 'Herramientas manuales').subcategorias, ['Pinzas y alicates']);
  // Producto nuevo con categoría y subcategoría (escritas distinto: quedan como en la lista)
  const r = app.altaDesdeCelularEn(d, { idCelular: 'cel-sub-1', equipo: 'C1', codigo: 'C1-0900', nombre: 'Pinza', precio: 300, categoria: 'herramientas MANUALES', subcategoria: 'pinzas y alicates' });
  assert.ok(r.producto, r.error);
  assert.deepEqual([r.producto.categoria, r.producto.subcategoria], ['Herramientas manuales', 'Pinzas y alicates']);
  // Una que no existe: error (celular nuevo); un celular viejo (sin subcategoría) puede escribir una nueva
  assert.match(app.altaDesdeCelularEn(d, { idCelular: 'cel-sub-2', equipo: 'C1', codigo: 'C1-0901', nombre: 'X', precio: 1, categoria: 'Inventada', subcategoria: '' }).error, /no está en el programa/);
  assert.match(app.altaDesdeCelularEn(d, { idCelular: 'cel-sub-3', equipo: 'C1', codigo: 'C1-0902', nombre: 'X', precio: 1, categoria: 'Herramientas manuales', subcategoria: 'No existe' }).error, /no tiene la subcategoría/);
  assert.equal(app.altaDesdeCelularEn(d, { idCelular: 'cel-sub-4', equipo: 'C1', codigo: 'C1-0903', nombre: 'Y', precio: 1, categoria: 'Inventada' }).producto.categoria, 'Inventada');
  // Producto que ya estaba: sin el campo no se toca; con el campo se cambia; vacío la saca
  const p = d.productos[0];
  p.categoria = 'Vieja'; p.subcategoria = 'Algo';
  app.conteoDesdeCelularEn(d, { conteoId: 'k1', equipo: 'C1', productoId: p.id, contado: null });
  assert.deepEqual([p.categoria, p.subcategoria], ['Vieja', 'Algo']);
  app.conteoDesdeCelularEn(d, { conteoId: 'k2', equipo: 'C1', productoId: p.id, contado: null, categoria: 'Herramientas manuales', subcategoria: 'Pinzas y alicates' });
  assert.deepEqual([p.categoria, p.subcategoria], ['Herramientas manuales', 'Pinzas y alicates']);
  app.conteoDesdeCelularEn(d, { conteoId: 'k3', equipo: 'C1', productoId: p.id, contado: null, categoria: 'Herramientas manuales', subcategoria: '' });
  assert.deepEqual([p.categoria, p.subcategoria], ['Herramientas manuales', undefined]);
  app.conteoDesdeCelularEn(d, { conteoId: 'k4', equipo: 'C1', productoId: p.id, contado: null, categoria: '', subcategoria: '' });
  assert.deepEqual([p.categoria, p.subcategoria], ['', undefined]);
});

test('celular: modificar todo de un producto que ya está en el programa (solo lo que se cambió)', () => {
  const d = base();
  d.proveedores = [{ id: 'pv1', nombre: 'Ferrosur' }];
  const p = d.productos[0];
  const antes = { nombre: p.nombre, unidad: p.unidad, minimo: p.minimo };
  assert.deepEqual(app.estantesCelular(d).proveedores, ['Ferrosur']);
  // Datos viejos en el celular pero sin «editados»: no se pisa nada
  app.conteoDesdeCelularEn(d, { conteoId: 'e1', equipo: 'C1', productoId: p.id, contado: null, nombre: 'Viejo', precio: 1, unidad: 'kg', editados: [] });
  assert.deepEqual({ nombre: p.nombre, unidad: p.unidad, minimo: p.minimo }, antes);
  // Lo cambiado se guarda; el precio queda en el historial
  const hist = (d.historialPrecios || []).length;
  const r = app.conteoDesdeCelularEn(d, { conteoId: 'e2', equipo: 'C1', productoId: p.id, contado: null, nombre: '  Nombre   nuevo ', precio: 456.5, moneda: 'UYU', unidad: 'caja', minimo: 3, proveedor: 'ferrosur', editados: ['nombre', 'precio', 'unidad', 'minimo', 'proveedor'] });
  assert.ok(r.producto, r.error);
  assert.deepEqual([p.nombre, p.precio, p.unidad, p.minimo, p.proveedorId], ['Nombre nuevo', 456.5, 'caja', 3, 'pv1']);
  assert.equal((d.historialPrecios || []).length, hist + 1);
  assert.equal(r.producto.proveedor, 'Ferrosur');
  // Errores: no cambia nada
  assert.match(app.conteoDesdeCelularEn(d, { conteoId: 'e3', equipo: 'C1', productoId: p.id, contado: null, precio: 0, nombre: 'X', editados: ['precio', 'nombre'] }).error, /precio/);
  assert.equal(p.nombre, 'Nombre nuevo');
  assert.match(app.conteoDesdeCelularEn(d, { conteoId: 'e4', equipo: 'C1', productoId: p.id, contado: null, proveedor: 'Otro', editados: ['proveedor'] }).error, /no está en el programa/);
  // Sin proveedor
  app.conteoDesdeCelularEn(d, { conteoId: 'e5', equipo: 'C1', productoId: p.id, contado: null, proveedor: '', editados: ['proveedor'] });
  assert.equal(p.proveedorId, '');
});

test('celular: corregir un producto propio ya revisado en la PC cambia solo lo editado', () => {
  const d = base();
  const r = app.altaDesdeCelularEn(d, { idCelular: 'cel-rv', equipo: 'C1', codigo: 'C1-0950', nombre: 'Clavo', precio: 10 });
  const p = d.productos.find((x) => x.id === r.productoId);
  delete p.revisar; p.nombre = 'Clavo 2"'; // lo revisó el administrador
  app.altaDesdeCelularEn(d, { idCelular: 'cel-rv', equipo: 'C1', codigo: 'C1-0950', nombre: 'Clavo', precio: 15, editados: ['precio'] });
  assert.deepEqual([p.nombre, p.precio], ['Clavo 2"', 15]);
});
