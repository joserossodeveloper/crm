/** Explicación en español de los errores más comunes de la API de WhatsApp. */
const MESSAGES: Record<number, string> = {
  0: "Meta no reconoció el token de acceso. Genera uno nuevo y guárdalo en Ajustes > WhatsApp.",
  3: "El token no tiene los permisos necesarios (whatsapp_business_messaging y whatsapp_business_management).",
  4: "Se alcanzó el límite de llamadas a la API. Espera unos minutos.",
  10: "El token no tiene permiso para esta operación. Revisa los permisos del usuario del sistema.",
  100: "Meta rechazó un dato del mensaje. Revisa el identificador del número y el contenido.",
  190: "El token de acceso venció o fue revocado. Genera uno permanente y guárdalo en Ajustes > WhatsApp.",
  368: "Meta bloqueó temporalmente la cuenta por incumplir sus políticas.",
  80007: "Se alcanzó el límite de envíos de la cuenta de WhatsApp Business.",
  130429: "Se enviaron demasiados mensajes en poco tiempo. Espera un momento y reintenta.",
  130472: "Meta no entregó este mensaje de marketing porque el cliente participa en un experimento.",
  131000: "WhatsApp tuvo un error interno. Reintenta en unos minutos.",
  131005: "Acceso denegado: el token no tiene permiso para usar este número.",
  131008: "Falta un dato obligatorio en el mensaje.",
  131009: "Un dato del mensaje no es válido.",
  131016: "El servicio de WhatsApp no está disponible en este momento. Reintenta en unos minutos.",
  131021: "No puedes enviarte mensajes a tu propio número.",
  131026: "No se pudo entregar: es posible que este número no tenga WhatsApp o use una versión antigua.",
  131030: "El número no está en la lista de prueba. En modo de prueba solo puedes escribir a números autorizados en Meta.",
  131031: "La cuenta de WhatsApp Business está bloqueada.",
  131042: "Hay un problema con el método de pago de la cuenta de WhatsApp Business.",
  131045: "El número no está registrado en la API de WhatsApp. Regístralo en Ajustes > WhatsApp.",
  131047: "Pasaron más de 24 horas desde el último mensaje del cliente. Envía una plantilla para retomar la conversación.",
  131048: "Meta limitó los envíos de este número porque varios mensajes fueron marcados como spam.",
  131049: "Meta no entregó el mensaje para no saturar al cliente con marketing. Espera al menos 24 horas.",
  131051: "WhatsApp no admite este tipo de mensaje.",
  131052: "No se pudo descargar el archivo del cliente.",
  131053: "No se pudo subir el archivo. Revisa el formato y el tamaño.",
  131056: "Se enviaron demasiados mensajes seguidos a este cliente. Espera un momento.",
  131057: "La cuenta está en mantenimiento. Reintenta más tarde.",
  132000: "La cantidad de datos no coincide con las variables de la plantilla.",
  132001: "La plantilla no existe en ese idioma o todavía no está aprobada.",
  132005: "El texto de la plantilla es demasiado largo con los datos que escribiste.",
  132007: "El contenido de la plantilla incumple las políticas de WhatsApp.",
  132012: "El formato de un dato no coincide con la plantilla.",
  132015: "La plantilla está pausada por baja calidad.",
  132016: "La plantilla fue desactivada por baja calidad.",
  133005: "El PIN no coincide con el que ya tiene este número en Meta.",
  133008: "Se probaron demasiados PIN. Espera el tiempo que indique Meta antes de reintentar.",
  133010: "El número no está registrado en la API de WhatsApp. Regístralo en Ajustes > WhatsApp.",
  133015: "Meta todavía está liberando este número. Espera unos minutos y vuelve a intentarlo.",
  133016: "Se intentó registrar este número demasiadas veces. Espera 72 horas.",
};

export class WhatsAppError extends Error {
  constructor(
    message: string,
    public code?: number,
    /** Vale la pena reintentar: fue un problema temporal. */
    public temporary = false,
  ) {
    super(message);
    this.name = "WhatsAppError";
  }
}

type GraphError = {
  code?: number;
  title?: string;
  message?: string;
  error_data?: { details?: string };
};

export function explainError(err: GraphError | undefined): string {
  if (!err) return "WhatsApp rechazó el mensaje.";
  const known = err.code !== undefined ? MESSAGES[err.code] : undefined;
  const detail = err.error_data?.details ?? err.message ?? err.title;
  if (known) return err.code === 100 && detail ? `${known} Detalle: ${detail}` : known;
  return detail ? `WhatsApp respondió: ${detail}` : `WhatsApp rechazó el mensaje (código ${err.code ?? "desconocido"}).`;
}
