/* Laptop conectada a la PC principal (ver js/logica/conexion-pc.js).
 * - En la PC: Herramientas → «Conectar una laptop…» muestra la dirección y un código de 6 números (vale 10 minutos).
 *   La PC atiende a la laptop por el mismo canal que al celular, y cada pedido pasa por esta pantalla
 *   (versionParaLaptop, datosParaLaptop, cambiosDesdeLaptop), que es la dueña de los datos.
 * - En la laptop: Herramientas → «Conectar a la PC principal…». Desde ahí usa los datos de la PC: cada pocos
 *   segundos pregunta si hubo cambios y, si los hubo, los trae. No vende. */
'use strict';

/* ---------- En la PC: lo que pide la laptop ---------- */
const sinDatosParaLaptop = () => (datosDanados ? { error: 'Los datos de la PC principal están dañados: hay que arreglarlos en la PC.', noListo: true } : null);
function versionParaLaptop() { return sinDatosParaLaptop() || { version: versionDatos }; }
function datosParaLaptop() { return sinDatosParaLaptop() || { version: versionDatos, datos: datosDeLaPCParaLaptop(db) }; }
function cambiosDesdeLaptop(c) {
  const no = sinDatosParaLaptop();
  if (no) return no;
  if (conectadaAPC()) return { error: 'Esa computadora también está conectada a otra PC. Conectá la laptop a la PC principal.' };
  const r = aplicarCambiosDeLaptop(db, c);
  if (r.error) return r;
  if (r.cambios) {
    if (!guardar()) return { error: `La PC principal no pudo guardar: ${errorGuardado}` };
    redibujarCuandoSePueda();
  }
  return { ok: true, version: versionDatos, cambios: r.cambios };
}

/** Redibuja la pantalla con los datos nuevos; si hay una ventana abierta (alguien está editando), al cerrarla. */
let redibujoPendiente = false;
function redibujarCuandoSePueda() {
  if (!sesion) return;
  if (document.querySelector('dialog[open]')) { redibujoPendiente = true; return; }
  render();
}

/* ---------- En la PC: «Conectar una laptop» ---------- */
async function abrirConectarLaptop() {
  if (!sesion || !esAdmin()) { aviso('Para conectar una laptop, entrá como administrador.'); return; }
  if (conectadaAPC()) { aviso('Esta computadora está conectada a otra PC: la laptop se conecta a la PC principal.'); return; }
  $('#lap-err').textContent = '';
  $('#lap-codigo').textContent = '······';
  $('#lap-direcciones').textContent = '';
  $('#dlg-laptop').showModal();
  await nuevoCodigoLaptop();
}
let finCodigoLaptop = null;
async function nuevoCodigoLaptop() {
  let r;
  try { r = await window.almacen.codigoLaptop(); } catch (e) { r = { error: String(e.message || e) }; }
  if (!r || r.error || !r.codigo) { $('#lap-err').textContent = (r && r.error) || 'No se pudo preparar la conexión.'; return; }
  $('#lap-codigo').textContent = `${r.codigo.slice(0, 3)} ${r.codigo.slice(3)}`;
  $('#lap-direcciones').innerHTML = r.ips.length
    ? r.ips.map((ip, i) => `<li><span class="mono">${esc(ip)}</span>${i === 0 && r.ips.length > 1 ? ' <span class="muted">(probá primero esta)</span>' : ''}</li>`).join('')
    : '<li>No encontré la dirección de esta PC en la red. Fijate que esté conectada al WiFi o al cable del local.</li>';
  finCodigoLaptop = r.vence;
  pintarVenceLaptop();
}
function pintarVenceLaptop() {
  if (!$('#dlg-laptop').open || !finCodigoLaptop) return;
  const min = Math.max(0, Math.ceil((finCodigoLaptop - Date.now()) / 60000));
  $('#lap-vence').textContent = min ? `Vale ${plural(min, 'minuto', 'minutos')} más y para una sola laptop.` : 'Este código ya venció: tocá «Otro código».';
  setTimeout(pintarVenceLaptop, 15000);
}

/* ---------- En la laptop: conectarse, ver si hay cambios, traerlos ---------- */
function abrirConectarPC() {
  if (conectadaAPC()) { aviso(`Esta computadora ya está conectada a la PC principal (${conectadaAPC().url.replace(/^http:\/\//, '')}). Para desconectarla: Herramientas → «Desconectar de la PC principal».`); return; }
  $('#cpc-err').textContent = '';
  $('#cpc-codigo').value = '';
  $('#dlg-conectar-pc').showModal();
  $('#cpc-direccion').focus();
}

let revisandoPC = false;
let pcResponde = true;
async function revisarPC() {
  if (revisandoPC || !conectadaAPC() || (datosDanados && datosDanados.error !== 'pc')) return;
  revisandoPC = true;
  try {
    const r = await window.almacen.versionPC();
    marcarConexionPC(!(r && r.error));
    if (!r || r.error) return;
    // Si quedó algo sin guardar porque la PC no respondía, primero se manda
    if (errorGuardado && !guardar()) return;
    if (datosDanados) { location.reload(); return; } // la PC volvió: se arranca de nuevo con sus datos
    if (r.cambio) {
      if (document.querySelector('dialog[open]')) redibujoPendiente = 'recargar';
      else recargarDesdePC();
    }
  } catch (e) {
    marcarConexionPC(false);
  } finally {
    revisandoPC = false;
  }
}
function recargarDesdePC() {
  let raw;
  try { raw = window.almacen.leer(); } catch (e) { raw = null; }
  if (typeof raw !== 'string') { marcarConexionPC(false); return; }
  let datos;
  try { datos = JSON.parse(raw); } catch (e) { return; }
  if (!datos || !Array.isArray(datos.productos)) return;
  db = Object.assign(baseVacia(), datos);
  fotoGuardada = fotoDe(db);
  if (sesion) render();
}
function marcarConexionPC(ok) {
  pcResponde = ok;
  const el = $('#conexion-pc');
  if (!el) return;
  el.classList.toggle('sin-pc', !ok);
  $('#conexion-pc-estado').textContent = ok ? 'Conectada a la PC principal' : 'Sin conexión con la PC principal';
}

/** La laptop no pudo traer los datos de la PC al abrir. */
function mostrarSinPC() {
  const i = datosDanados || {};
  sesion = null;
  $$('dialog[open]').forEach((d) => d.close());
  $('#login').hidden = true;
  $('#sinpc-direccion').textContent = (conectadaAPC() && conectadaAPC().url.replace(/^http:\/\//, '')) || '';
  $('#sinpc-detalle').textContent = i.detalle || '';
  $('#sin-pc').hidden = false;
}

function iniciarConexionPC() {
  if (!escritorio() || !window.almacen.versionPC) return;
  const c = conectadaAPC();
  document.body.classList.toggle('conectada-pc', !!c);
  window.almacen.alAbrirConectarPC(abrirConectarPC);
  window.almacen.alAbrirConectarLaptop(abrirConectarLaptop);
  $('#lap-otro').addEventListener('click', nuevoCodigoLaptop);
  $('#form-conectar-pc').addEventListener('submit', async (e) => {
    e.preventDefault();
    const direccion = $('#cpc-direccion').value.trim();
    const codigo = $('#cpc-codigo').value.replace(/\D/g, '');
    if (!direccion) { $('#cpc-err').textContent = 'Escribí la dirección que muestra la PC principal.'; return; }
    if (codigo.length !== 6) { $('#cpc-err').textContent = 'El código tiene 6 números.'; return; }
    $('#cpc-err').textContent = 'Conectando…';
    $('#cpc-conectar').disabled = true;
    let r;
    try { r = await window.almacen.vincularPC(direccion, codigo); } catch (err) { r = { error: String(err.message || err) }; }
    $('#cpc-conectar').disabled = false;
    if (!r || r.error) { $('#cpc-err').textContent = (r && r.error) || 'No se pudo conectar.'; return; }
    $('#cpc-err').textContent = 'Listo: el programa se vuelve a abrir conectado a la PC principal.';
  });
  $('#sinpc-reintentar').addEventListener('click', () => location.reload());
  $('#sinpc-desconectar').addEventListener('click', () => window.almacen.desconectarPC());
  // Al cerrar una ventana, lo que quedó pendiente (cambios que llegaron mientras se editaba)
  document.addEventListener('close', () => {
    if (!redibujoPendiente || document.querySelector('dialog[open]')) return;
    const recargar = redibujoPendiente === 'recargar';
    redibujoPendiente = false;
    if (recargar) recargarDesdePC(); else if (sesion) render();
  }, true);
  if (!c) return;
  $('#conexion-pc').hidden = false;
  $('#conexion-pc-dir').textContent = c.url.replace(/^http:\/\//, '').replace(/:\d+$/, '');
  window.almacen.alFotosListas(() => { if (sesion && !document.querySelector('dialog[open]')) render(); });
  setInterval(revisarPC, 4000);
}
