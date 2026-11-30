// geo-helper.js - Módulo reutilizable de geolocalización en Vanilla JS
// Reglas: sin librerías externas y sin async/await. Toda la asincronía
// se construye con new Promise() y se consume con .then() / .catch().

// Umbral (en metros) para considerar una lectura como "GPS de alta precisión"
var UMBRAL_PRECISION_ALTA = 30;

// Traduce los códigos numéricos nativos (1, 2, 3) a mensajes claros
function traducirErrorGeolocalizacion(error) {
  switch (error.code) {
    case 1: // error.PERMISSION_DENIED
      return 'Permiso de ubicación denegado. Puedes ingresar tu zona manualmente.';
    case 2: // error.POSITION_UNAVAILABLE
      return 'No fue posible determinar tu ubicación (señal GPS o Wi-Fi no disponible).';
    case 3: // error.TIMEOUT
      return 'Se agotó el tiempo de espera intentando obtener las coordenadas.';
    default:
      return 'Ocurrió un error inesperado al consultar la ubicación.';
  }
}

// Lectura única de la posición, encapsulada en una Promesa.
// Siempre resuelve con la misma estructura normalizada.
function obtenerUbicacionActual(opcionesPersonalizadas) {
  var opciones = Object.assign(
    {
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 30000 // Acepta una lectura reciente de hasta 30 segundos
    },
    opcionesPersonalizadas
  );

  return new Promise(function (resolve, reject) {
    if (!('geolocation' in navigator)) {
      var sinSoporte = new Error('Este navegador no soporta la API de Geolocalización.');
      sinSoporte.code = 0;
      reject(sinSoporte);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      function (posicion) {
        resolve({
          latitud: posicion.coords.latitude,
          longitud: posicion.coords.longitude,
          precisionMetros: Math.round(posicion.coords.accuracy),
          altitud: posicion.coords.altitude,     // null si no hay chip GNSS
          velocidad: posicion.coords.speed,      // null si no hay chip GNSS
          timestamp: posicion.timestamp
        });
      },
      function (error) {
        var errorTraducido = new Error(traducirErrorGeolocalizacion(error));
        errorTraducido.code = error.code; // Conserva el código original (1, 2 o 3)
        reject(errorTraducido);
      },
      opciones
    );
  });
}

// Consulta previa del estado del permiso con la Permissions API.
// Resuelve con 'granted', 'denied' o 'prompt'. Si la API no existe
// (o falla, p. ej. Safari antiguo), asume 'prompt' para no bloquear el flujo.
function consultarEstadoPermisoGeo() {
  if (!('permissions' in navigator) || !navigator.permissions.query) {
    return Promise.resolve('prompt');
  }

  return navigator.permissions.query({ name: 'geolocation' })
    .then(function (resultado) { return resultado.state; })
    .catch(function () { return 'prompt'; });
}

// Clasifica la calidad de la lectura según coords.accuracy
function clasificarPrecision(precisionMetros) {
  if (precisionMetros < UMBRAL_PRECISION_ALTA) {
    return { nivel: 'alta', etiqueta: 'Precisión GPS Alta' };
  }
  return { nivel: 'aproximada', etiqueta: 'Ubicación Aproximada (Wi-Fi / IP)' };
}
