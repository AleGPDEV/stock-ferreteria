// Laptop conectada a la PC principal: cómo la laptop habla con la PC por el WiFi del local.
// La PC atiende en el mismo puerto que la app del celular (servidor-celular.js), con el mismo código secreto.
// Lo que se guarda en la laptop (conexion-pc.json en su carpeta de datos): { urls, token, pcId }.
// Usa solo http de Node, sin dependencias.
const http = require('http');
const fs = require('fs');
const os = require('os');

const PUERTO = 8765;

/** «192.168.1.20», «192.168.1.20:8765» o «http://192.168.1.20» → «http://192.168.1.20:8765» (o null si no se entiende). */
function urlDeDireccion(texto) {
  const t = String(texto || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const m = /^([a-z0-9.-]+)(?::(\d{2,5}))?$/i.exec(t);
  if (!m) return null;
  return `http://${m[1]}:${m[2] || PUERTO}`;
}

/** Un pedido a la PC. Devuelve { estado, datos } (JSON) o { estado, bytes } (binario). Tira un Error si no hay conexión. */
function pedir(url, metodo, ruta, { token = '', cuerpo = null, espera = 8000, binario = false } = {}) {
  return new Promise((ok, mal) => {
    let u;
    try { u = new URL(ruta, url); } catch (e) { mal(new Error('La dirección de la PC no es válida.')); return; }
    const texto = cuerpo == null ? null : Buffer.from(JSON.stringify(cuerpo));
    const req = http.request(u, {
      method: metodo,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(texto ? { 'Content-Type': 'application/json', 'Content-Length': texto.length } : {}) },
    }, (res) => {
      const partes = [];
      res.on('data', (c) => partes.push(c));
      res.on('end', () => {
        const todo = Buffer.concat(partes);
        if (binario && res.statusCode === 200) { ok({ estado: res.statusCode, bytes: todo }); return; }
        let datos = null;
        try { datos = JSON.parse(todo.toString('utf8') || 'null'); } catch (e) { datos = null; }
        ok({ estado: res.statusCode, datos });
      });
      res.on('error', mal);
    });
    // Para llegar a la PC, pocos segundos (si está apagada se avisa enseguida); una vez conectada, lo que haga falta
    req.setTimeout(Math.min(espera, 4000));
    req.on('socket', (s) => s.once('connect', () => req.setTimeout(espera)));
    req.on('timeout', () => req.destroy(new Error('La PC principal no contestó a tiempo.')));
    req.on('error', (e) => mal(new Error(e && e.code === 'ECONNREFUSED'
      ? 'La PC principal no acepta la conexión: fijate que el programa esté abierto.'
      : e && /EHOSTUNREACH|ENETUNREACH|ETIMEDOUT/.test(e.code || '') ? 'No se llega a la PC principal: fijate que las dos estén en el mismo WiFi.'
        : (e && e.message) || 'No se pudo conectar con la PC principal.')));
    if (texto) req.write(texto);
    req.end();
  });
}
const mensajeDe = (r, porDefecto) => (r && r.datos && r.datos.error) || porDefecto || `La PC principal contestó con un error (${r && r.estado}).`;

/** Con la dirección y el código de 6 números que muestra la PC: devuelve { urls, token, pcId } o tira un Error. */
async function vincularConPC(direccion, codigo) {
  const url = urlDeDireccion(direccion);
  if (!url) throw new Error('Esa dirección no se entiende. Escribila como la muestra la PC (por ejemplo 192.168.1.20).');
  const r = await pedir(url, 'POST', '/api/escritorio/vincular', { cuerpo: { codigo: String(codigo || '').replace(/\D/g, ''), equipo: os.hostname() } });
  if (r.estado === 404) throw new Error('La PC principal tiene una versión vieja del programa: actualizala primero.');
  if (r.estado !== 200 || !r.datos || !r.datos.token) throw new Error(mensajeDe(r, 'No se pudo conectar.'));
  const urls = [url, ...(Array.isArray(r.datos.urls) ? r.datos.urls : [])].filter((x, i, a) => a.indexOf(x) === i);
  return { urls, token: r.datos.token, pcId: r.datos.pcId };
}

/**
 * La conexión guardada en la laptop. archivo: dónde está conexion-pc.json.
 * Si la PC cambió de dirección (el WiFi le dio otra), prueba las otras que tenía y se queda con la que responde
 * con el mismo pcId.
 */
function crearConexionPC(archivo) {
  let conf = null;
  try {
    const c = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    if (c && Array.isArray(c.urls) && c.urls.length && c.token) conf = c;
  } catch (e) { conf = null; }
  let ultimaVersion = null;

  async function conPC(metodo, ruta, opc = {}) {
    let ultimoError = null;
    for (const url of conf.urls) {
      try {
        const r = await pedir(url, metodo, ruta, { ...opc, token: conf.token });
        if (r.estado === 401) throw Object.assign(new Error('La PC principal ya no reconoce a esta computadora: conectala de nuevo (Herramientas → Conectar a la PC principal).'), { final: true });
        if (url !== conf.urls[0]) { conf.urls = [url, ...conf.urls.filter((x) => x !== url)]; guardar(); }
        return r;
      } catch (e) {
        if (e.final) throw e;
        ultimoError = e;
      }
    }
    throw ultimoError || new Error('No se pudo conectar con la PC principal.');
  }
  function guardar() {
    try { fs.writeFileSync(archivo, JSON.stringify(conf)); } catch (e) { /* se vuelve a probar la próxima */ }
  }

  return {
    get activa() { return !!conf; },
    get url() { return conf ? conf.urls[0] : ''; },
    /** Todos los datos de la PC (texto JSON, sin ventas ni cajas). */
    async datos() {
      const r = await conPC('GET', '/api/escritorio/datos', { espera: 60000 });
      if (r.estado !== 200 || !r.datos || typeof r.datos.datos !== 'string') throw new Error(mensajeDe(r));
      ultimaVersion = r.datos.version;
      return r.datos.datos;
    },
    /** Manda los cambios. Tira un Error con el motivo si no se guardaron. */
    async enviar(cambios) {
      const r = await conPC('POST', '/api/escritorio/cambios', { cuerpo: cambios, espera: 10000 });
      if (r.estado !== 200 || !r.datos || !r.datos.ok) throw new Error(mensajeDe(r));
      ultimaVersion = r.datos.version;
    },
    /** ¿Hubo cambios en la PC desde la última vez que se trajeron o se mandaron? */
    async revisar() {
      const r = await conPC('GET', '/api/escritorio/version', { espera: 5000 });
      if (r.estado !== 200 || !r.datos) throw new Error(mensajeDe(r));
      return { cambio: r.datos.version !== ultimaVersion };
    },
    async foto(nombre) {
      const r = await conPC('GET', `/api/escritorio/foto?n=${encodeURIComponent(nombre)}`, { binario: true, espera: 20000 });
      return r.estado === 200 ? r.bytes : null;
    },
    async subirFoto(nombre, bytes) {
      const r = await conPC('POST', '/api/escritorio/foto', { cuerpo: { nombre, imagen: Buffer.from(bytes).toString('base64') }, espera: 30000 });
      if (r.estado !== 200) throw new Error(mensajeDe(r, 'La PC principal no guardó la foto.'));
    },
  };
}

module.exports = { crearConexionPC, vincularConPC, urlDeDireccion, pedir };
