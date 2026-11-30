// Puente seguro entre la página y el disco. La página solo ve window.almacen.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('almacen', {
  escritorio: true,
  leer: () => ipcRenderer.sendSync('almacen:leer'),
  // Guarda solo lo que cambió (ver calcularCambios en js/base/datos-y-guardado.js). Devuelve un error o null.
  cambios: (c) => ipcRenderer.sendSync('almacen:cambios', c),
  info: () => ipcRenderer.sendSync('almacen:info'),
  abrirRespaldos: () => ipcRenderer.invoke('almacen:abrirRespaldos'),
  elegirCarpetaExtra: () => ipcRenderer.invoke('almacen:elegirCarpetaExtra'),
  quitarCarpetaExtra: () => ipcRenderer.invoke('almacen:quitarCarpetaExtra'),
  respaldarAhora: () => ipcRenderer.invoke('almacen:respaldarAhora'),
  guardarFoto: (nombre, bytes) => ipcRenderer.invoke('fotos:guardar', nombre, bytes),
  // «Descargar copia» con las fotos adentro (se elige dónde guardarla)
  copiaCompleta: () => ipcRenderer.invoke('almacen:copiaCompleta'),
  // Después de restaurar: traer las fotos de la copia (adentro del archivo o en la carpeta Fotos de al lado)
  traerFotosDeCopia: (file) => {
    let ruta = null;
    try { ruta = file && webUtils && webUtils.getPathForFile ? webUtils.getPathForFile(file) : null; } catch (e) { ruta = null; }
    return ipcRenderer.invoke('fotos:traerDeCopia', ruta || null);
  },
  impresoras: () => ipcRenderer.invoke('etiquetadora:impresoras'),
  // El ticket directo a la impresora de tickets elegida en Configuración (sin el cuadro de Windows)
  imprimirDirecto: (impresora) => ipcRenderer.invoke('imprimir:directo', impresora),
  imprimirEtiquetadora: (impresora, tspl) => ipcRenderer.invoke('etiquetadora:imprimir', impresora, tspl),
  abrirHerramienta: (nombre) => ipcRenderer.send('herramienta:abrir', nombre),
  // App del celular por WiFi: estado, prender/apagar, código nuevo, y el menú Herramientas → Vincular celular
  celular: () => ipcRenderer.invoke('celular:info'),
  activarCelular: () => ipcRenderer.invoke('celular:activar'),
  desactivarCelular: () => ipcRenderer.invoke('celular:desactivar'),
  nuevoCodigoCelular: () => ipcRenderer.invoke('celular:nuevoCodigo'),
  alAbrirCelular: (fn) => { ipcRenderer.on('celular:abrir', () => fn()); },
  // Si el respaldo del día falla (no se pudo escribir o quedó mal), la PC avisa
  // Si el chequeo diario encuentra el archivo de la base dañado, la PC avisa (se muestra la pantalla de datos dañados)
  alDanarBase: (fn) => { ipcRenderer.on('base:danada', (e, info) => fn(info)); },
  alFallarRespaldo: (fn) => { ipcRenderer.on('respaldo:fallo', (e, estado) => fn(estado)); },
  // Registro de errores (registro.log): anotar desde la pantalla y copiar el informe para soporte
  anotar: (nivel, area, mensaje, detalle) => ipcRenderer.send('registro:anotar', nivel, area, mensaje, detalle),
  copiarInforme: () => ipcRenderer.invoke('registro:copiarInforme'),
  reparar: () => ipcRenderer.sendSync('almacen:reparar'),
  // Laptop conectada a la PC principal (ver js/pantallas/conexion-pc.js)
  versionPC: () => ipcRenderer.invoke('pc:version'),
  vincularPC: (direccion, codigo) => ipcRenderer.invoke('pc:vincular', String(direccion || ''), String(codigo || '')),
  desconectarPC: () => ipcRenderer.invoke('pc:desconectar'),
  codigoLaptop: () => ipcRenderer.invoke('laptop:codigo'),
  alAbrirConectarPC: (fn) => { ipcRenderer.on('pc:abrirConectar', () => fn()); },
  alAbrirConectarLaptop: (fn) => { ipcRenderer.on('laptop:abrir', () => fn()); },
  alFotosListas: (fn) => { ipcRenderer.on('fotos:listas', () => fn()); },
  marcarDanada: () => ipcRenderer.sendSync('almacen:marcarDanada'),
});
