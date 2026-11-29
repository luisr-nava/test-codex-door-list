const messages: Record<number, string> = {
  400: "Revisá los datos de la portada e intentá nuevamente.",
  401: "Iniciá sesión para gestionar la portada.",
  404: "No encontramos el evento.",
  409: "El evento ya no tiene portada. Recargá la portada para continuar.",
  412: "La portada cambió. Recargala antes de volver a guardar.",
  413: "Elegí otra imagen de hasta 5 MB.",
  415: "Elegí otra imagen en formato JPEG, PNG o WebP estático.",
  422: "La imagen está dañada o incompleta. Elegí otra imagen.",
  428: "Recargá la portada para obtener la revisión actual.",
  503: "No pudimos procesar la portada. Volvé a intentarlo.",
};

export class EventCoverError extends Error {
  constructor(readonly status: number) {
    super(messages[status] ?? messages[503]);
  }
}
