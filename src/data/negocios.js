/** Datos de cada negocio. Cambiar aquí el WhatsApp, el nombre o los avisos los cambia en toda la página. */
export const NEGOCIOS = {
  florella: {
    nombre: 'Florella',
    inicio: '/',
    whatsapp: '528113820017',
    telefono: '81 1382 0017',
    contacto: '',
    avisos: ['Servicio a Monterrey y área metropolitana', 'Envío express (2 hrs)', 'Envía desde cualquier parte'],
    entrega: 'Entrega en Monterrey y área metropolitana. Pide por WhatsApp.',
  },
  soloOfrendas: {
    nombre: 'Solo Ofrendas',
    inicio: '/solo-ofrendas',
    whatsapp: '528142547600',
    telefono: '81 4254 7600',
    contacto: 'Hola, necesito información sobre un arreglo funerario',
    avisos: ['Servicio a Monterrey y área metropolitana', 'Envío exprés: 1 hora · Estándar: 3 horas', '81-4254-7600'],
    entrega: 'Entrega en Monterrey y área metropolitana el mismo día, envío express de 1 a 3 horas. Pide por WhatsApp.',
  },
};

/** Negocio al que pertenece una ruta de la página. */
export const negocioDeRuta = (ruta) =>
  ruta.startsWith('/solo-ofrendas') ? NEGOCIOS.soloOfrendas : NEGOCIOS.florella;

/** Enlace de WhatsApp de un negocio, con mensaje opcional. */
export const enlaceWhatsapp = (negocio, texto = '') =>
  `https://wa.me/${negocio.whatsapp}${texto ? '?text=' + encodeURIComponent(texto) : ''}`;
