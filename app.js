// app.js - Lógica de UI, pre-permiso y consumo de geo-helper.js
// Sin async/await: solo Promesas con .then() / .catch().

// ---------- Estado de la app ----------
var ubicacionActual = null;   // Resultado del GPS (objeto normalizado del helper)
var zonaManual = null;        // Resultado del Plan B
var accionPendiente = null;   // 'reporte' o 'sucursales' (qué pidió el usuario)

// Sucursales ficticias para el ejemplo de reutilización
var SUCURSALES = [
  { nombre: 'Sucursal Centro CDMX', lat: 19.4326, lon: -99.1332, zona: 'cdmx' },
  { nombre: 'Sucursal Guadalajara', lat: 20.6597, lon: -103.3496, zona: 'gdl' },
  { nombre: 'Sucursal Monterrey', lat: 25.6866, lon: -100.3161, zona: 'mty' },
  { nombre: 'Sucursal Puebla', lat: 19.0414, lon: -98.2063, zona: 'pue' },
  { nombre: 'Sucursal Querétaro', lat: 20.5888, lon: -100.3899, zona: 'qro' },
  { nombre: 'Sucursal Mérida', lat: 20.9674, lon: -89.5926, zona: 'mer' },
  { nombre: 'Sucursal Tijuana', lat: 32.5149, lon: -117.0382, zona: 'tij' }
];

// ---------- Utilidades de UI ----------
function $(id) { return document.getElementById(id); }
function mostrar(id) { $(id).classList.remove('oculto'); }
function ocultar(id) { $(id).classList.add('oculto'); }

function mostrarCargando(texto) {
  $('texto-cargando').textContent = texto;
  ocultar('mensaje-error');
  mostrar('cargando');
}

function ocultarCargando() { ocultar('cargando'); }

function mostrarMensajeError(texto) {
  $('mensaje-error').textContent = 'Aviso: ' + texto;
  mostrar('mensaje-error');
}

function detectarPlataforma() {
  var ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'escritorio';
}

function esPwaInstalada() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function actualizarEstadoPermiso() {
  return consultarEstadoPermisoGeo().then(function (estado) {
    var textos = { granted: 'concedido', denied: 'bloqueado', prompt: 'sin decidir' };
    $('estado-permiso').textContent = textos[estado] || estado;
    return estado;
  });
}

// ---------- Paso 1: Flujo de Pre-Permiso ----------
function iniciarFlujoUbicacion(accion) {
  accionPendiente = accion;
  ocultar('mensaje-error');

  consultarEstadoPermisoGeo().then(function (estado) {
    if (estado === 'granted') {
      // Ya hay permiso: lectura directa
      ejecutarLectura();
    } else if (estado === 'denied') {
      // Bloqueado: JS no puede reabrir el diálogo → Plan B + cómo reactivarlo
      ocultar('tarjeta-prepermiso');
      mostrarMensajeError('El permiso de ubicación está bloqueado para este sitio.');
      habilitarSelectorManualZona(true);
    } else {
      // 'prompt': explicación contextual antes del diálogo nativo
      ocultar('selector-manual');
      mostrar('tarjeta-prepermiso');
      $('btn-confirmar').focus();
    }
  });
}

// ---------- Paso 2: Activación bajo demanda (siempre desde un clic) ----------
function ejecutarLectura() {
  ocultar('tarjeta-prepermiso');
  if (accionPendiente === 'sucursales') {
    buscarSucursalesCercanas();
  } else {
    enviarReporteConUbicacion({ descripcion: $('descripcion').value.trim() });
  }
}

// Consumidor 1: Adjuntar coordenadas a un reporte técnico (alta precisión)
function enviarReporteConUbicacion(datosFormulario) {
  mostrarCargando('Obteniendo coordenadas…');

  // En equipos sin GPS, enableHighAccuracy:true suele terminar en TIMEOUT;
  // damos más tiempo en escritorio.
  var timeout = detectarPlataforma() === 'escritorio' ? 12000 : 7000;

  return obtenerUbicacionActual({ enableHighAccuracy: true, timeout: timeout })
    .then(function (ubicacion) {
      ubicacionActual = ubicacion;
      zonaManual = null;
      var paqueteCompleto = Object.assign({}, datosFormulario, { coordenadas: ubicacion });
      console.log('Paquete listo para enviar o encolar en IndexedDB:', paqueteCompleto);
      renderizarResultadoUbicacion(ubicacion);
      ocultar('selector-manual');
    })
    .catch(function (error) {
      console.warn('[Geo] Fallback activado:', error.message);
      mostrarMensajeError(error.message);
      habilitarSelectorManualZona(error.code === 1); // Plan B sin bloquear al usuario
    })
    .then(function () {
      ocultarCargando();
      actualizarEstadoPermiso();
    });
}

// Consumidor 2: Lectura rápida de baja precisión para la sucursal más cercana
function buscarSucursalesCercanas() {
  mostrarCargando('Buscando la sucursal más cercana…');

  return obtenerUbicacionActual({ enableHighAccuracy: false, maximumAge: 60000 })
    .then(function (ubicacion) {
      console.log('Filtrando sucursales cerca de ' + ubicacion.latitud + ', ' + ubicacion.longitud);
      ubicacionActual = ubicacion;
      zonaManual = null;
      renderizarResultadoUbicacion(ubicacion);
      var cercana = sucursalMasCercana(ubicacion.latitud, ubicacion.longitud);
      $('res-dispositivo').textContent += ' · Sucursal más cercana: ' + cercana.nombre +
        ' (' + cercana.distanciaKm.toFixed(1) + ' km)';
      ocultar('selector-manual');
    })
    .catch(function (error) {
      console.warn('[Geo] Fallback activado:', error.message);
      mostrarMensajeError(error.message);
      habilitarSelectorManualZona(error.code === 1);
    })
    .then(function () {
      ocultarCargando();
      actualizarEstadoPermiso();
    });
}

// Distancia Haversine en km
function distanciaKm(lat1, lon1, lat2, lon2) {
  var R = 6371;
  var rad = Math.PI / 180;
  var dLat = (lat2 - lat1) * rad;
  var dLon = (lon2 - lon1) * rad;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function sucursalMasCercana(lat, lon) {
  return SUCURSALES
    .map(function (s) { return Object.assign({}, s, { distanciaKm: distanciaKm(lat, lon, s.lat, s.lon) }); })
    .sort(function (a, b) { return a.distanciaKm - b.distanciaKm; })[0];
}

// ---------- Indicador de calidad de señal (coords.accuracy) ----------
function renderizarResultadoUbicacion(ubicacion) {
  var calidad = clasificarPrecision(ubicacion.precisionMetros);
  var badge = $('badge-precision');
  badge.textContent = calidad.etiqueta;
  badge.className = 'badge ' + calidad.nivel;

  $('res-lat').textContent = ubicacion.latitud.toFixed(6);
  $('res-lon').textContent = ubicacion.longitud.toFixed(6);
  $('res-precision').textContent = '± ' + ubicacion.precisionMetros.toLocaleString('es-MX') + ' m';
  $('res-fuente').textContent = describirFuente(ubicacion.precisionMetros);
  $('res-hora').textContent = new Date(ubicacion.timestamp).toLocaleTimeString('es-MX');

  // Medidor visual: 0 m = barra llena, ≥1000 m = barra mínima (escala logarítmica)
  var pct = Math.max(5, Math.min(100, 100 - (Math.log10(Math.max(1, ubicacion.precisionMetros)) / 3) * 100));
  var barra = $('medidor-barra');
  barra.style.width = pct + '%';
  barra.className = calidad.nivel;

  var plataforma = { ios: 'iPhone / iOS', android: 'Android', escritorio: 'Laptop / Escritorio' }[detectarPlataforma()];
  $('res-dispositivo').textContent = 'Dispositivo detectado: ' + plataforma + (esPwaInstalada() ? ' (PWA instalada)' : ' (navegador)');

  $('res-mapa').href = 'https://www.openstreetmap.org/?mlat=' + ubicacion.latitud +
    '&mlon=' + ubicacion.longitud + '#map=17/' + ubicacion.latitud + '/' + ubicacion.longitud;

  mostrar('resultado');
}

function describirFuente(metros) {
  if (metros < 30) return 'Chip GPS / GNSS';
  if (metros <= 300) return 'Triangulación Wi-Fi o red celular';
  return 'Dirección IP (muy aproximada)';
}

// ---------- Paso 3: Plan B obligatorio ----------
function habilitarSelectorManualZona(permisoBloqueado) {
  var instrucciones = $('instrucciones-reactivar');
  if (permisoBloqueado) {
    instrucciones.textContent = instruccionesReactivarPermiso();
    mostrar('instrucciones-reactivar');
  } else {
    ocultar('instrucciones-reactivar');
  }
  mostrar('selector-manual');
  $('zona').focus();
}

function instruccionesReactivarPermiso() {
  var plataforma = detectarPlataforma();
  if (plataforma === 'ios') {
    return 'Para reactivarlo en iPhone: Ajustes › Privacidad y seguridad › Localización › Safari (o la PWA instalada) › "Al usar la app". ' +
      'Recuerda: Safari y la PWA de pantalla de inicio guardan permisos por separado.';
  }
  if (plataforma === 'android') {
    return 'Para reactivarlo en Android: toca el ícono de candado junto a la dirección › Permisos › Ubicación › Permitir. ' +
      'Verifica también que la Ubicación del teléfono esté encendida.';
  }
  return 'Para reactivarlo: haz clic en el ícono de candado (o de ajustes) a la izquierda de la barra de direcciones › Ubicación › Permitir, y recarga la página.';
}

function guardarZonaManual() {
  var select = $('zona');
  var direccion = $('direccion').value.trim();
  if (!select.value && !direccion) {
    mostrarMensajeError('Selecciona una zona o escribe una dirección.');
    return;
  }
  if (select.value === 'otra' && !direccion) {
    mostrarMensajeError('Escribe la dirección para la opción "Otra".');
    return;
  }
  ocultar('mensaje-error');
  zonaManual = {
    zona: select.value ? select.options[select.selectedIndex].text : null,
    direccion: direccion || null,
    origen: 'manual'
  };
  ubicacionActual = null;
  ocultar('resultado');

  var extra = '';
  var sucursal = SUCURSALES.filter(function (s) { return s.zona === select.value; })[0];
  if (accionPendiente === 'sucursales' && sucursal) extra = '\nSucursal asignada: ' + sucursal.nombre;

  $('paquete').textContent = 'Zona manual registrada: ' + (zonaManual.zona || '') +
    (zonaManual.direccion ? ' — ' + zonaManual.direccion : '') + extra;
}

// ---------- Paquete del reporte ----------
function generarPaquete() {
  var paquete = {
    descripcion: $('descripcion').value.trim() || '(sin descripción)',
    fecha: new Date().toISOString(),
    ubicacion: ubicacionActual
      ? Object.assign({ origen: 'geolocation', calidad: clasificarPrecision(ubicacionActual.precisionMetros).etiqueta }, ubicacionActual)
      : zonaManual
  };
  $('paquete').textContent = paquete.ubicacion
    ? JSON.stringify(paquete, null, 2)
    : 'Primero adjunta tu ubicación o elige una zona manual.';
}

// ---------- Eventos (la geolocalización SOLO se dispara desde clics) ----------
document.addEventListener('DOMContentLoaded', function () {
  // Nota: aquí NO se llama a getCurrentPosition (regla del gesto de usuario en iOS)
  actualizarEstadoPermiso();

  $('btn-adjuntar').addEventListener('click', function () { iniciarFlujoUbicacion('reporte'); });
  $('btn-sucursales').addEventListener('click', function () { iniciarFlujoUbicacion('sucursales'); });
  $('btn-confirmar').addEventListener('click', ejecutarLectura);
  $('btn-ahora-no').addEventListener('click', function () {
    ocultar('tarjeta-prepermiso');
    habilitarSelectorManualZona(false);
  });
  $('btn-guardar-zona').addEventListener('click', guardarZonaManual);
  $('btn-reintentar').addEventListener('click', function () { iniciarFlujoUbicacion(accionPendiente || 'reporte'); });
  $('btn-enviar').addEventListener('click', generarPaquete);

  // Estado de red (útil para demostrar el App Shell offline)
  function actualizarRed() { $('estado-red').textContent = navigator.onLine ? 'en línea' : 'sin conexión'; }
  window.addEventListener('online', actualizarRed);
  window.addEventListener('offline', actualizarRed);
  actualizarRed();
});

// ---------- Registro del Service Worker ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js')
      .then(function (reg) { console.log('[SW] Registrado con alcance:', reg.scope); })
      .catch(function (err) { console.error('[SW] Error al registrar:', err); });
  });
}
