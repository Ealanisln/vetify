/**
 * Changelog Parser Utility
 *
 * Parses CHANGELOG.md files following the Keep a Changelog format
 * and returns structured data for display in the UI.
 */

export interface ChangelogEntry {
  version: string;
  date: string;
  categories: {
    added?: string[];
    fixed?: string[];
    changed?: string[];
    security?: string[];
  };
}

/**
 * Parse a CHANGELOG.md content string into structured entries
 */
export function parseChangelog(content: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = [];

  // Split content by version headers
  // Match: ## [Version] - YYYY-MM-DD or ## [Version]
  const versionRegex = /^## \[([^\]]+)\](?: - (\d{4}-\d{2}-\d{2}))?/gm;

  // Find all version positions
  const versionMatches: { version: string; date: string; index: number }[] = [];
  let match;

  while ((match = versionRegex.exec(content)) !== null) {
    versionMatches.push({
      version: match[1],
      date: match[2] || '',
      index: match.index,
    });
  }

  // Parse each version section
  for (let i = 0; i < versionMatches.length; i++) {
    const current = versionMatches[i];
    const nextIndex = versionMatches[i + 1]?.index || content.length;
    const sectionContent = content.slice(current.index, nextIndex);

    const entry: ChangelogEntry = {
      version: current.version,
      date: current.date,
      categories: {},
    };

    // Parse each category (supports both English and Spanish headers)
    const categoryMappings: { key: keyof typeof entry.categories; patterns: string[] }[] = [
      { key: 'added', patterns: ['Added', 'Agregado'] },
      { key: 'fixed', patterns: ['Fixed', 'Corregido'] },
      { key: 'changed', patterns: ['Changed', 'Modificado', 'Cambiado'] },
      { key: 'security', patterns: ['Security', 'Seguridad'] },
    ];

    for (const { key, patterns } of categoryMappings) {
      for (const pattern of patterns) {
        const categoryRegex = new RegExp(
          `### ${pattern}\\n([\\s\\S]*?)(?=### |## |$)`,
          'i'
        );
        const categoryMatch = sectionContent.match(categoryRegex);

        if (categoryMatch) {
          const items = parseCategoryItems(categoryMatch[1]);
          if (items.length > 0) {
            entry.categories[key] = items;
            break; // Found this category, move to next
          }
        }
      }
    }

    // Only add entries that have at least one category
    if (Object.keys(entry.categories).length > 0) {
      entries.push(entry);
    }
  }

  return entries;
}

/**
 * Parse category items from markdown list
 * Handles nested lists by combining them with the parent item
 */
function parseCategoryItems(content: string): string[] {
  const lines = content.split('\n');
  const items: string[] = [];
  let currentItem = '';

  for (const line of lines) {
    const trimmed = line.trim();

    // Skip empty lines
    if (!trimmed) continue;

    // Check if it's a main list item (starts with -)
    if (trimmed.startsWith('- ')) {
      // Save previous item if exists
      if (currentItem) {
        items.push(currentItem.trim());
      }
      // Start new item
      currentItem = trimmed.slice(2);
    }
    // Check if it's a nested item (indented with spaces then -)
    else if (line.match(/^\s+- /)) {
      // Append to current item as sub-point
      const subItem = trimmed.slice(2);
      currentItem += `${SUB_ITEM_SEPARATOR}${subItem}`;
    }
  }

  // Don't forget the last item
  if (currentItem) {
    items.push(currentItem.trim());
  }

  return items;
}

const SUB_ITEM_SEPARATOR = ' | ';

/**
 * Split an item into its text and its nested sub-items. parseChangelog joins
 * them with " | "; the same characters inside a code span (`string | null`)
 * belong to the text and do not start a sub-item.
 */
export function splitChangelogItem(item: string): { text: string; subItems: string[] } {
  const parts: string[] = [];
  let current = '';
  let inCode = false;

  for (let i = 0; i < item.length; i++) {
    if (item[i] === '`') inCode = !inCode;

    if (!inCode && item.startsWith(SUB_ITEM_SEPARATOR, i)) {
      parts.push(current);
      current = '';
      i += SUB_ITEM_SEPARATOR.length - 1;
    } else {
      current += item[i];
    }
  }
  parts.push(current);

  return { text: parts[0], subItems: parts.slice(1) };
}

/**
 * A run of text inside a changelog item, with the inline markdown already
 * interpreted. The markers themselves are never part of `text`.
 */
export interface InlineSegment {
  text: string;
  bold?: boolean;
  code?: boolean;
  href?: string;
}

// Leftmost match wins, so asterisks inside a code span are never read as bold.
// Links only match http(s) targets; anything else stays as plain text.
// No lookbehind: this runs in the browser and Safari before 16.4 cannot parse it.
const INLINE_PATTERN =
  /`([^`]+)`|\*\*(\S(?:.*?\S)?)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

/**
 * Split a changelog item into segments for **bold**, `code` and [links](url).
 * Unbalanced markers are left as written.
 */
export function parseInlineMarkdown(text: string, inherited: { bold?: boolean } = {}): InlineSegment[] {
  const segments: InlineSegment[] = [];
  const plain = (value: string) => {
    if (value) segments.push({ text: value, ...inherited });
  };

  let lastIndex = 0;
  for (const match of text.matchAll(INLINE_PATTERN)) {
    const [whole, code, bold, linkText, href] = match;
    plain(text.slice(lastIndex, match.index));

    if (code !== undefined) {
      segments.push({ text: code, ...inherited, code: true });
    } else if (bold !== undefined) {
      segments.push(...parseInlineMarkdown(bold, { ...inherited, bold: true }));
    } else {
      segments.push({ text: linkText, ...inherited, href });
    }

    lastIndex = match.index + whole.length;
  }
  plain(text.slice(lastIndex));

  return segments;
}

/**
 * Format a date string to Spanish locale
 */
export function formatDateSpanish(dateStr: string): string {
  if (!dateStr) return '';

  try {
    // Add time to avoid timezone issues
    const date = new Date(dateStr + 'T12:00:00');
    return date.toLocaleDateString('es-ES', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

/**
 * Get changelog content (for server-side use)
 * This reads from a static string or could be extended to read from file
 */
export function getChangelogContent(): string {
  // This will be replaced with actual CHANGELOG.md content at build time
  // For now, we return the hardcoded content
  return CHANGELOG_CONTENT;
}

// --- CHANGELOG_CONTENT_START ---
const CHANGELOG_CONTENT = `# Registro de Cambios

Todos los cambios notables en este proyecto se documentarán en este archivo.

El formato está basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/),
y este proyecto adhiere a [Versionado Semántico](https://semver.org/lang/es/).

## [No publicado]

## [1.17.0] - 2026-12-22

### Agregado
- **Entradas y salidas de efectivo.** En Caja se puede registrar una entrada o una salida de efectivo con monto y motivo, y el cierre las toma en cuenta. No se puede retirar más de lo que hay en la caja.
- **Forma de pago en Punto de Venta.** Al cobrar se elige efectivo, tarjeta de crédito, tarjeta de débito o transferencia.
- **Compras en la ficha del cliente.** La ficha muestra las últimas compras del cliente y permite reimprimir el ticket.
- **Acceso a Reportes por Ubicación.** Las clínicas con más de una ubicación tienen el enlace desde Reportes.

### Cambiado
- **Cierre de caja.** Al capturar el conteo se ve el faltante o el sobrante, se pide confirmación cuando hay diferencia y el resumen del cierre queda a la vista.
- **Una caja abierta por ubicación.** Para abrir otra caja en la misma ubicación hay que cerrar la anterior, así cada cierre cuenta solo su propio efectivo. La página de precios y el menú del panel ahora dicen "Una caja por sucursal" en el plan Profesional.
- **Aviso de caja cerrada.** Punto de Venta avisa desde el inicio que la caja está cerrada y ofrece abrirla.
- **Medición de anuncios solo en páginas públicas.** El panel y las páginas públicas de las clínicas ya no cargan el píxel de Meta.
- **Calendario en español.** El calendario de Citas empieza en lunes y sus textos están en español.
- **"Personal" en el menú.** La sección se llama igual en el menú y en la pantalla.

### Corregido
- **Ventas en efectivo por la tarde.** Una caja abierta acepta ventas hasta que se cierra. Antes podían rechazarse después de las 18:00, y los ingresos del día se reiniciaban a esa hora.
- **Existencias.** Ya no se puede vender más de lo que hay; el inventario no queda en negativo.
- **Conciliación de caja y turnos.** Cada venta en efectivo queda ligada a su caja y a su turno, y cada cierre suma solo sus propios movimientos.
- **Reportes.** Reportes por Ubicación vuelve a cargar y "Exportar Ingresos" descarga el archivo.
- **Fechas un día antes.** La confirmación de la reserva pública y el vencimiento de inventario muestran el día que se capturó.
- **Inventario.** Se corrigieron los totales de Movimientos, las unidades vendidas en Rotación y la pestaña Vencimientos; el formulario de edición incluye la unidad de medida y los ajustes registran quién los hizo.
- **Clientes y citas.** Un cliente sin mascotas ya no deja sin salida al crear su cita, y el botón "Reintentar mascotas" solo aparece cuando falló el alta de una mascota.
- **Contadores.** "Citas Programadas", "Total Consultas" y los horarios ocupados coinciden con lo que muestran sus listas.
- **Suscripción vencida.** Una suscripción pagada que venció ya no muestra el aviso de periodo de prueba ni la etiqueta "Plan Gratuito".
- **Página de precios.** Los planes Básico y Profesional muestran su lista de funciones.
- **Página de actualizaciones.** Las negritas, el código y los enlaces se muestran con formato.
- **Textos del panel.** Acentos, "Suscripción", singulares ("1 mascota") y títulos de cada sección.
- **Avisos flotantes.** El aviso de instalar la aplicación ya no aparece sobre los formularios y el botón de reportar error no tapa el botón de guardar.
- **Accesibilidad.** Los campos de los formularios tienen su etiqueta asociada y los resultados de búsqueda de Punto de Venta se pueden usar con el teclado.
- **Páginas públicas.** Se quitó el enlace al blog, se corrigieron títulos y el mapa del sitio, y una visita sin sesión ya no deja errores en la consola.

### Seguridad
- **Validaciones en el servidor.** Ventas, consultas y movimientos de caja verifican en el servidor que los datos correspondan a la clínica y al permiso de quien los registra.

## [1.16.0] - 2026-12-22

### Agregado
- **Aviso de solicitudes de reserva.** Cuando alguien pide una cita desde la página pública, el dueño y los administradores de la clínica reciben un correo con los datos. El inicio muestra las solicitudes pendientes, y se pueden marcar como atendidas o descartar.
- **Siete días para actualizar el pago.** Si falla el cobro de la suscripción, la clínica conserva el acceso durante 7 días. El inicio muestra la fecha límite y un botón para actualizar el método de pago.

### Cambiado
- **Elegir plan al terminar la prueba.** "Suscribirse Ahora" abre la página de precios con todos los planes, en lugar de ir directo al pago del plan Profesional.
- **Prueba gratis una sola vez.** Una clínica que ya tuvo su periodo de prueba no recibe otro al volver a suscribirse.

### Corregido
- **Cambio de plan.** El plan actual se cancela hasta que el nuevo queda activo. Abrir la página de pago y salir ya no afecta la suscripción.
- **Estado de la suscripción.** Los avisos de una suscripción anterior ya no cambian el estado de la actual.
- **Cancelaciones y cobros fallidos.** Cuando una suscripción se cancela o falla su cobro, la clínica refleja el cambio en cuanto Stripe lo avisa. Antes el aviso se recibía pero no se aplicaba.
- **Sucursales.** El panel ya no vuelve a pedir la lista de sucursales cada vez que se cambia de una a otra.

### Seguridad
- **Acceso del personal.** Quien se desactiva o se elimina del equipo pierde el acceso a la clínica de inmediato, y lo recupera si se reactiva o se vuelve a invitar. No se puede desactivar al dueño ni el registro propio.
- **Actualizaciones de seguridad.** Se actualizaron componentes del servidor a versiones con parches recientes.

## [1.15.1] - 2026-12-21

### Modificado
- **Editar y eliminar API keys.** Editar abre un formulario y eliminar pide confirmación dentro de la aplicación, en lugar de las ventanas del navegador. Los resultados y los errores se muestran como avisos en pantalla.

### Seguridad
- **Actualizaciones de seguridad.** Se actualizaron el framework de la aplicación, el procesamiento de imágenes y la generación de PDFs a versiones con los parches de seguridad más recientes.

## [1.15.0] - 2026-11-17

### Agregado
- **Historial de entregas de un webhook.** Desde la tarjeta de cada webhook se pueden ver sus entregas recientes, con el resultado y el código de respuesta de cada una.
- **Regenerar el secreto de un webhook.** Al editar un webhook se puede generar un secreto nuevo. Se pide confirmación porque el secreto anterior deja de funcionar de inmediato, y el nuevo se muestra una sola vez.

### Cambiado
- **Editar y eliminar webhooks.** Editar ahora abre un formulario completo, y eliminar pide confirmación dentro de la aplicación. Los resultados y los errores se muestran como avisos en pantalla.

### Corregido
- **El envío de prueba de un webhook actualiza su estado.** Después de probar un webhook, la tarjeta seguía diciendo "Sin entregas". Una prueba fallida cuenta como una entrega fallida.
- **Clientes similares y clientes archivados.** Al revisar una reserva pública, la lista de clientes parecidos ya no incluye clientes archivados.
- **Textos de webhooks.** Se corrigieron acentos, y las descripciones de los eventos ahora están en español.

## [1.14.0] - 2026-11-16

### Agregado
- **Webhooks en Configuración.** Las clínicas con plan Corporativo ya pueden configurar sus webhooks desde una pestaña nueva en Configuración.

### Corregido
- **Sucursal al crear una API key.** El selector de sucursal no aparecía; ahora se puede limitar una API key a una sucursal.
- **Citas de hoy y estadísticas en la zona horaria de la clínica.** La lista de "hoy" y los conteos de citas usaban la hora del navegador.
- **Reserva pública y clientes archivados.** La búsqueda de clientes y la creación de la reserva ya no toman en cuenta a clientes archivados; si los datos solo coinciden con uno archivado, se registra un cliente nuevo.
- **Indexación del sitio.** Los buscadores pueden rastrear el sitio tanto en \`vetify.pro\` como en \`www.vetify.pro\`.

## [1.13.0] - 2026-11-12

### Agregado
- **Seguimiento desde la historia clínica.** Un botón "Agendar seguimiento" abre el formulario de cita con el cliente, la mascota y el motivo ya llenos. Al guardar una historia nueva se abre su detalle.
- **Próxima aplicación de desparasitación y antipulgas.** Al registrar uno de estos tratamientos se puede indicar la siguiente fecha, y se crea un recordatorio para el dueño, igual que con las vacunas.
- **Productos del inventario en la historia clínica.** El campo de medicamento sugiere productos del inventario con su presentación y existencias. También se puede escribir texto libre.
- **Los correos a los clientes de la clínica se responden a la clínica.** Confirmaciones, recordatorios y cancelaciones de cita usan el correo público de la clínica como dirección de respuesta, o el de su administrador si no tiene uno.

### Corregido
- **Horarios de citas en la zona horaria de la clínica.** Los horarios disponibles se calculaban en UTC, así que una cita de las 9:00 podía bloquear el horario de las 15:00 y se podían empalmar citas. Ahora los horarios, la reserva pública, el calendario, los correos y "Próximas citas" usan la zona de la clínica.
- **Configuración de horarios.** "Sin comida" ya se guarda, las clínicas nuevas empiezan con una semana laboral por defecto, la duración por defecto se aplica sin pasos extra y se validan los rangos de horario.
- **Catálogo de servicios.** La reserva pública muestra los servicios de la clínica, los precios usan su moneda, los errores salen en español y eliminar un servicio con ventas lo desactiva sin hacerlo desaparecer de la lista.
- **Invitaciones al equipo.** Reinvitar después de que una invitación expiró ya funciona. Si el invitado abre el enlace con otra cuenta, puede cerrar sesión y entrar con la correcta, y quien ya pertenece a otra clínica recibe un mensaje claro en lugar de un error.
- **Correos que no se enviaban.** Algunos correos (aviso de alta, bienvenida, citas, reservas) se perdían porque la función terminaba antes de enviarlos.
- **El formulario de citas ya no se prellena con la hora actual.** Hay que elegir un horario, y las fechas pasadas muestran una advertencia.
- **Calendario.** Muestra todas las citas del rango (antes solo 10), arrastrar y redimensionar guarda el cambio, editar una cita ya no obliga a reprogramarla y se respeta el horario de la clínica.
- **Estados de las citas.** Una cita completada, cancelada o marcada como "no se presentó" ya no se puede cambiar, y cancelar dos veces ya no envía dos correos.
- **Choques de horario.** Se usa la duración real de cada cita. Dos citas sin veterinario asignado ya no se pueden empalmar.
- **Recordatorios de citas y vacunas.** Los recordatorios de cita apuntan al día siguiente en la hora de la clínica, y las vacunas con próxima dosis crean su recordatorio con la fecha real. Antes no se enviaba ninguno.
- **Registro de clínicas.** Los errores del registro ahora se muestran, se rechazan las direcciones reservadas, la prueba muestra los días reales y las direcciones de clínica ya no terminan en guion.
- **El plan anual se cobraba con el precio mensual.**
- **Clientes y mascotas.** El formulario combinado ya no dice "éxito" si la mascota falló, las unidades de peso son consistentes (\`kg\`/\`lbs\`), no se duplica el cliente al reintentar, la búsqueda ignora acentos y las mascotas de clientes archivados ya no aparecen en las listas.
- **Historia clínica.** La página de historia nueva y la de detalle funcionan, una etapa de vacuna vacía ya no bloquea el guardado, la fecha de visita es opcional y los signos vitales ya no se mezclan con el diagnóstico.
- **Reserva pública.** Ya no expone datos de otros clientes, la búsqueda pide teléfono completo más nombre o correo, las reservas anónimas no modifican clientes existentes y se limita el número de solicitudes.
- **Los planes ilimitados bloqueaban WhatsApp y cajas**, y la prueba no permitía enviar WhatsApp.
- **Fechas en los correos de prueba, cobro y retención** salían en UTC; ahora llevan zona horaria.
- **Enlaces en correos.** Algunos apuntaban a \`localhost\` o a \`undefined/…\`. Ahora todos usan el dominio de Vetify.
- **Aislamiento entre clínicas.** Las rutas de horarios y servicios aceptaban identificadores de otra clínica; ahora lo rechazan.
- **Las alertas de inventario bajo** usaban una consulta inválida, y la tarea diaria ahora reporta sus fallas.

## [1.12.1] - 2026-10-02

### Corregido
- **El botón "Comenzar gratis" de la página principal llevaba al inicio de sesión** en lugar del registro. Ahora abre el registro y hay un enlace aparte de "Iniciar sesión".
- **La ubicación elegida al registrar una mascota no se guardaba.** Ahora se guarda y se valida que pertenezca a la clínica.
- **Las clínicas sin ubicaciones veían "No hay ubicaciones activas disponibles"** al registrar una mascota; el selector ya no aparece cuando no hace falta.
- **El dashboard de una clínica nueva repetía cuatro veces la invitación a registrar la primera mascota.** Queda una sola, en la tarjeta de primeros pasos.
- **La insignia "Plan Gratuito" aparecía por un instante** durante la prueba al cargar el dashboard.
- **Los eventos del Meta Pixel se bloqueaban en el dashboard.** La política de seguridad de contenido (CSP) tenía tres copias desincronizadas; ahora se genera desde un solo lugar.
- La lista de mascotas ya no muestra un separador suelto ("• Macho") cuando falta la raza.
- Los correos internos de aviso enlazaban a un dominio inexistente; ahora llevan al panel de administración.

### Eliminado
- Pasos del onboarding anterior (\`Confirmation\`, \`PlanSelection\`) y el componente \`NoActivePlanBanner\`, que ya no se usaban.

## [1.12.0] - 2026-10-02

### Agregado
- **Correos de activación durante la prueba.** Bienvenida al crear la clínica, recordatorio al día 2 si todavía no hay mascotas registradas y un check-in al día 7. Antes, el primer correo que recibía una clínica en prueba llegaba hasta el día 27. Cada correo se envía una sola vez por clínica y solo a clínicas creadas en los últimos 10 días.
- **Guía de primer uso en el dashboard.** Las clínicas nuevas llegan a \`/dashboard?welcome=1\` con una tarjeta que las lleva a registrar su primera mascota; el formulario abre directo en "Crear Nuevo Cliente" y la tarjeta desaparece al registrar la primera mascota.

### Corregido
- **Seis tipos de correo no quedaban registrados en el historial de envíos.** Bienvenida, recordatorio, check-in, alerta de pago fallido, aviso de retención de datos y solicitud de testimonio se enviaban, pero el registro en \`EmailLog\` fallaba y Resend no podía actualizar su estado de entrega.
- **El onboarding mostraba la URL de la clínica como \`vetify.app/…\`**, un dominio que no es de Vetify; el pie de página público de las clínicas también enlazaba ahí. Ahora se usa el dominio real.
- **Las descripciones del sitio en buscadores anunciaban una prueba de 14 días**; la prueba es de 30.
- **La tarjeta "Uso del Plan" decía "Plan Básico" durante la prueba del plan Profesional.**
- **El aviso "Instalar Vetify" tapaba el botón para crear la clínica** en el onboarding.
- **Las rutas de API sin sesión redirigían al login** en lugar de responder \`401\`, lo que llenaba la consola de errores de CSP.
- Los enlaces de login y registro ya no se precargan, lo que generaba errores de CSP con Kinde.

## [1.11.1] - 2026-08-27

### Corregido
- **"Suscribirse Ahora" con trial vencido abría el checkout del plan Profesional aunque la clínica hubiera elegido Básico.** El plan se resolvía desde \`planName\`, que está vacío hasta que Stripe sincroniza una suscripción, y el valor por defecto era Profesional. Ahora se usa el plan elegido en el onboarding (\`planType\`) y \`planName\` solo como respaldo.
- **La suite semanal de pruebas E2E fallaba todos los lunes desde julio.** El proyecto móvil pedía WebKit en un runner que solo instala Chromium, y una prueba esperaba \`networkidle\` en la landing, que nunca se alcanza por las conexiones persistentes de PWA y analítica.

### Eliminado
- Componentes \`SubscriptionGuard\` sin uso (\`providers/\` y \`subscription/\`); el control de acceso por suscripción vive en el middleware y en \`FeatureGate\`.

## [1.11.0] - 2026-08-22

### Agregado
- **Cobro de suscripciones en moneda local (MXN, CLP, COP, USD).** Cada tenant tiene ahora \`countryCode\` y \`billingCurrency\`, fijados en el onboarding a partir de un select de país con geodetección (default México). El checkout de Stripe cobra en esa moneda con precios fijados por país (Básico MXN $599 / CLP $29.900 / COP $129.900 / USD $35; Profesional MXN $1,199 / CLP $59.900 / COP $259.900 / USD $69). Los tenants existentes quedaron en MX/MXN, que es lo que ya se les cobraba.
- **\`/precios\` en la moneda de cobro del visitante:** anónimo según el país de la IP, autenticado según la moneda del tenant.
- **Moneda de visualización por clínica.** Nueva sección "Moneda y Región" en Configuración (13 monedas de LATAM e impuesto incluido) y un \`CurrencyProvider\` en el dashboard: el POS, el carrito, el resumen y el ticket impreso se muestran en la moneda del tenant con su formato local (por ejemplo \`$25.000 CLP\`). Cambiar la moneda de visualización solo re-etiqueta importes, nunca los convierte.
- **Candado de moneda de cobro.** \`billingCurrency\` se expone como solo lectura en la configuración y ningún formulario puede modificarla; el cambio de moneda de cobro pasa por soporte, porque una suscripción de Stripe no puede cambiar de moneda en sitio.
- Módulo canónico de monedas (\`lib/currency.ts\`) y tabla de precios en unidades mínimas de Stripe (\`lib/payments/billing-prices.ts\`, CLP sin decimales), con el script \`pnpm stripe:currencies\` para sincronizar \`currency_options\` en el catálogo.

### Corregido
- **\`/api/pricing\` devolvía \`plans: []\` en producción.** Los product IDs válidos estaban fijados a los productos de test; ahora se resuelven en runtime según el modo de Stripe.
- **La cancelación desde el portal de Stripe nunca se reflejaba en la app.** Stripe mantiene la suscripción \`active\` con \`cancel_at_period_end\` hasta el fin del periodo y la UI solo reconocía \`CANCELED\`. Nuevo estado "Cancelación programada" con fecha de término, y sincronización inmediata al volver del portal (\`POST /api/stripe/sync-subscription\`); el portal regresa ahora a la pestaña de suscripción, que es donde ese sync efectivamente corre.
- **Correos de "trial expirado" a tenants vencidos hace meses.** El recordatorio solo se envía si el trial venció dentro de los últimos 30 días.
- **Las rutas de API protegidas por suscripción respondían 500 con trial vencido.** \`requireActiveSubscription\` redirigía dentro de un route handler; las rutas de mascotas, moneda e impuesto responden ahora \`403\` con \`code: SUBSCRIPTION_REQUIRED\`.
- El aviso "Instalar Vetify" (PWA) ya no tapa los botones de acción alineados a la derecha en escritorio.
- \`TenantSettings.currencyCode\` tenía default \`USD\` sin que ninguna pantalla lo leyera; se re-apuntó a \`MXN\` con backfill antes de que cualquier lector llegara a producción.

## [1.10.0] - 2026-08-07

### Corregido
- **Los emails del ciclo de vida del trial nunca se enviaban.** El query de \`processTrialLifecycleEmails\` omitía \`isTrialPeriod\`, por lo que el cálculo de días restantes regresaba \`null\` para todos los tenants y ningún aviso de expiración (T-3 días) ni de trial expirado llegó a enviarse — en ningún entorno. Se corrigió el query, se eliminó el cast que ocultaba el error de tipos y se agregaron tests de regresión con semántica real de \`select\` de Prisma.
- **La cadena de upgrade usaba planes retirados y precios de producción en desarrollo.** \`UpgradeModal\` → \`useUpgrade\` → \`POST /api/subscription/upgrade\` validaban los plan keys legacy (\`CLINICA\`/\`EMPRESA\`), impidiendo elegir Básico o Corporativo, y \`getPriceIdByPlan\` siempre resolvía price IDs live (errores "No such price" con llaves de test). El schema y la jerarquía ahora viven en \`lib/payments/upgrade-validation.ts\` (\`BASICO\` < \`PROFESIONAL\` < \`CORPORATIVO\`) y la resolución de precios detecta el modo de Stripe en runtime.
- **Los tenants en trial no podían contratar el Plan Básico.** \`/precios\` marcaba Básico como "Plan Actual" (deshabilitado) porque el trial lleva una \`TenantSubscription\` con ese plan. Un trial sin suscripción de Stripe ahora no tiene plan actual: los tres planes muestran su botón de contratación.
- **Conteo de días del trial con off-by-one.** Un trial que vence pasado mañana decía "1 día"; ahora se cuenta en días de calendario (\`differenceInCalendarDays\`). También se corrigió la concordancia "1 días restantes" → "1 día restante".

### Cambiado
- **Estado del plan unificado en todas las superficies.** Dashboard, configuración y precios derivaban el estado de campos distintos (un tenant en trial veía "Plan Básico", "Sin plan activo" y "Plan Actual" a la vez). Nuevo \`lib/subscription/display.ts\` con una sola semántica: nombre del plan si hay suscripción de Stripe, "Prueba gratuita"/"Prueba expirada" durante el trial, "Sin plan" en otro caso.
- **Redirección post-pago inmediata (sync-first).** El return handler de checkout ya no espera al webhook con polling (hasta ~20 s de pantalla en blanco tras pagar): verifica la base una vez y, si el webhook no ha llegado, ejecuta el mismo sync idempotente al instante (~2-3 s). El webhook sigue siendo la fuente de verdad asíncrona.

### Infraestructura
- **\`trialEndsAt\` se sincroniza con Stripe al cambiar la suscripción:** fecha real durante un trial gestionado por Stripe y limpieza del campo al convertir a plan de pago.
- **Se eliminó \`UpgradeModal\`** (huérfano, con props incompatibles entre sus dos consumidores); todas las superficies de upgrade dirigen a \`/precios\`.
- Las sesiones de checkout ahora llevan el \`planKey\` real en la metadata de Stripe (antes \`"unknown"\` cuando el cliente enviaba solo el price ID).
- El rate limiter registra fallas de Redis una sola vez por proceso (antes en cada request cuando Upstash era inalcanzable en desarrollo).

### Documentación
- Nueva sección "Local Payments & Cron Testing" en \`CLAUDE.md\`: cuenta sandbox de Stripe correcta, \`stripe listen\`, inyección de \`CRON_SECRET\` local y buzón de pruebas de Resend.

## [1.9.0] - 2026-07-03

### Agregado
- **Idempotencia en el webhook de Stripe (Fase B).** Nueva tabla \`StripeWebhookEvent\` (migración \`7\`) con el event id de Stripe como llave primaria, dando protección ante entregas duplicadas (at-least-once): los eventos redelivered se detectan por colisión en el INSERT y se omiten los efectos secundarios no idempotentes (comisiones de referidos, redención de promociones).
- **Logging estructurado y clasificación de errores en el webhook (Fases C y D).** Nuevo \`src/lib/logger.ts\` y \`src/lib/payments/webhook-errors.ts\`: los errores se clasifican como transitorios (responden 5xx para que Stripe reintente) o permanentes (responden 2xx y se registran), con llaves de idempotencia consistentes.
- **Health check de Stripe.** \`GET /api/health/stripe\` verifica conectividad con la API de Stripe, configuración de llaves/webhook secret y estado de la tabla de eventos.
- **Preflight de Stripe.** \`scripts/stripe-preflight.mjs\` valida la configuración de Stripe (llaves, productos, precios, webhook) antes de un deploy.

### Cambiado
- **Onboarding de un solo paso.** El registro ahora solo pide los datos de la clínica; la selección de plan se difiere al final del periodo de prueba.

### Infraestructura
- El onboarding de un solo paso fue motivado por un ~41% de abandono en el flujo de registro de dos pasos.

## [1.8.0] - 2026-06-02

### Seguridad
- **RLS hardening en producción.** Se habilitó Row Level Security en todas las tablas multi-tenant y se reemplazaron las políticas permisivas \`USING (true)\`. El advisor de seguridad de Supabase pasó de **15 ERRORs a 0**. La función \`user_tenant_id()\` ya no es ejecutable por los roles \`anon\`, \`authenticated\` ni \`PUBLIC\` (migraciones \`1\` y \`5\`). Las tablas de solo-service-role (\`SecurityAuditLog\`, \`AdminAuditLog\`, \`_prisma_migrations\`) quedan en default-deny (migraciones \`2\` y \`6\`).

### Infraestructura
- **Rebaseline de migraciones de Prisma.** Las 21 migraciones históricas se consolidaron en un set canónico (\`0_init\` + migraciones RLS \`1\`–\`6\`), alineando el historial del repositorio con el estado real de la base de datos de producción.
- **Reset del entorno de desarrollo.** Dev se reconstruye desde el set canónico con datos de producción anonimizados vía \`scripts/anonymize-dev.mjs\` (limpieza de PII + rotación de secretos, con guard anti-producción por hostname).

### Documentación
- \`docs/DB_RLS_AND_PG17_PLAN.md\`: tracker de migraciones/RLS/PG17 reconciliado con el estado verificado de producción (Fase 2 completa; Fase 3 — upgrade a PostgreSQL 17 — pendiente).

## [1.7.2] - 2026-05-22

### Corregido
- **fix(middleware):** excluir \`/api/version\`, \`/api/health\` y \`/api/cron/*\` del matcher de Kinde. Sin esto, \`withAuth\` redirige esos endpoints a \`/api/auth/login\` con 307, lo que rompía el script \`scripts/post-deploy.mjs\` introducido en v1.7.0 y cualquier herramienta de monitoreo externo. Los cron routes ya tienen su propia auth vía \`CRON_SECRET\`; version/health son intencionalmente públicos.

## [1.7.1] - 2026-05-22

### Corregido
- **fix(csp):** agregar \`https://glitchtip.alanis.dev\` al \`connect-src\` en \`next.config.js\` (la CSP real de las respuestas de prod, no la de \`src/lib/security/*\` que solo es informativa). Sin este cambio, los errores client-side de Sentry SDK quedaban bloqueados por CSP al hacer el cutover de DSN. Hotfix posterior a v1.7.0.

## [1.7.0] - 2026-05-22

### Agregado
- **Migración de tracking de errores a GlitchTip self-hosted** ([#193](https://github.com/Ealanisln/vetify/pull/193))
  - Cambio del backend de telemetría a \`glitchtip.alanis.dev\` (compatible con la API de Sentry; el SDK \`@sentry/nextjs\` no cambia)
  - \`next.config.js\`: nueva opción \`sentryUrl\` (vía \`SENTRY_URL\`) para subida de source maps a GlitchTip
  - CSP \`connect-src\` extendido a \`https://glitchtip.alanis.dev\` en \`security/index.ts\` e \`input-sanitization.ts\` (\`*.sentry.io\` permanece durante la transición)
  - \`.env.example\` documenta \`SENTRY_URL\` y el formato del DSN de GlitchTip
- **Flujo de validación post-deploy** ([#192](https://github.com/Ealanisln/vetify/pull/192))
  - \`scripts/post-deploy.mjs\`: script automatizado de verificación post-deploy
  - \`docs/post-deploy-manual-checklist.md\`: checklist manual de validación
  - Smoke tests semanales E2E (\`tests/e2e/weekly/weekly.smoke.spec.ts\`) con configuración dedicada (\`playwright.weekly.config.ts\`)
  - Checklist de Stripe separado por entorno: lógica de app (dev) vs configuración de cuenta (prod)

### Corregido
- **fix(security):** reemplazar ejemplo de bearer token en OpenAPI spec para satisfacer GitGuardian ([#191](https://github.com/Ealanisln/vetify/pull/191))
- **test(e2e):** eliminar \`waitForLoadState('networkidle')\` flaky en pruebas responsive de \`/actualizaciones\`

### Documentación
- Documentar URL de producción (\`https://www.vetify.pro\`) y proyecto de Vercel en \`CLAUDE.md\`
- \`.gitignore\`: ignorar artefactos de \`.gstack/\`

## [1.6.0] - 2026-05-03

### Agregado
- **Sistema de Retención de Datos (90 días)**
  - Nuevos campos \`retentionStartedAt\`, \`retentionExpiresAt\`, \`retentionWarningEmailSentAt\` en \`Tenant\` con índice parcial
  - Webhook de Stripe activa/limpia el reloj de retención de 90 días al cancelar/reactivar suscripción
  - Job \`purgeExpiredTenants\` con transacción y re-chequeo, snapshot de auditoría antes de purgar
  - Email de aviso T-7 (\`data-retention-warning\`) integrado al cron de tareas diarias
  - Nueva migración Prisma \`20260428000000_add_data_retention\`
  - Cobertura de tests unitarios e integración para \`purge\`, \`notify\` y webhook de Stripe

### Corregido
- **fix(seo):** emitir un \`<script>\` por cada esquema JSON-LD en lugar de un array (Sentry VETIFY-NEXTJS-1K)
- **fix(db):** commitear archivo de migración \`20260328000000_add_referral_system\` que no se había incluido al mergear el feature de referidos; la migración ya estaba aplicada en prod y dev

### Documentación
- \`docs/referral-pricing.md\`: niveles recomendados de comisión y descuento del programa de referidos

## [1.5.0] - 2026-04-29

### Agregado
- **Sistema de Referidos**
  - Programa completo de socios y comisiones por referidos
  - Panel de administración en \`/admin/referrals\` con listas, detalle, conversiones y formularios
  - Endpoints \`/api/admin/referrals/*\` y redirect público \`/api/ref/[code]\`
  - Notificaciones por email (\`referral-notifications\`) y eventos en webhooks de Stripe + checkout + onboarding
  - Documentación: \`docs/manual-referidos.md\`, \`docs/referral-system.md\`, \`docs/referral-pricing.md\`
  - Migración Prisma \`20260328000000_add_referral_system\`

- **Emails de Ciclo de Vida del Trial**
  - Notificación automática cuando el trial está por vencer (≤3 días, cooldown 24h)
  - Notificación automática cuando el trial ha expirado (cooldown 7 días)
  - Nuevos templates de email: \`trial-expiring\` y \`trial-expired\`
  - Migración Prisma para enum values \`TRIAL_EXPIRING\` y \`TRIAL_EXPIRED\`

- **Promociones Beta Tester**
  - Nuevo tipo de promoción \`FREE_TRIAL\` con días de trial dinámicos
  - Campos \`promotionType\`, \`trialDays\`, \`maxRedemptions\`, \`currentRedemptions\` en \`SystemPromotion\`

- **Alertas Automatizadas de Monitoreo**
  - Alertas automáticas por fallos de pago y errores críticos
  - Nuevo enum value \`PAYMENT_FAILED_ALERT\`

- **Página de Funcionalidades**
  - Nueva página \`/funcionalidades\` con componentes y tests

- **Persistencia de Audit Logs de Seguridad**
  - Logs de auditoría de seguridad ahora se persisten en base de datos

### Corregido
- **fix(appointments):** aceptar \`null\` en \`staffId\`/\`locationId\` al crear citas (POST \`/api/appointments\`); el formulario enviaba \`null\` cuando no había ubicación seleccionada y el schema de Zod sólo aceptaba \`string | undefined\`, devolviendo 400 "Datos inválidos" (Sentry VETIFY-NEXTJS-1M)
- **fix(appointments):** enriquecer mensajes de error del cliente con detalles de validación (\`field — message\`) para que Sentry y el toast del usuario sean diagnosticables
- **fix(cron):** ping diario a Redis para evitar archivado de Upstash por inactividad
- **fix(subscription):** reconocer trials gestionados por Stripe en control de acceso
- **fix(subscription):** detectar suscripciones pagadas expiradas en UI del cliente
- **fix(security):** validar \`subscriptionEndsAt\` para prevenir acceso con datos obsoletos
- **fix(payments):** usar IDs dinámicos de productos Stripe en portal del cliente
- **fix(payments):** mostrar fallos silenciosos de sincronización de suscripción tras checkout
- **fix(middleware):** permitir webhook de Stripe a través de auth, CSRF, y matcher
- **fix(pets):** extraer array de respuesta paginada de \`/api/customers\`
- **fix(security):** eliminar proxies abiertos, forzar auth de super admin, redactar secretos
- **fix(appointments):** re-habilitar botón de WhatsApp en QuickActions

### Eliminado
- Código de blog/Storyblok removido de la rama de desarrollo

### Testing
- Eliminación de flakiness en tests E2E
- 13 nuevas suites de tests de integración
- Umbrales de cobertura obligatorios
- Tests E2E Phase 4: admin smoke tests, registros médicos, teardown
- QA audit cleanup: corrección de tests engañosos, cobertura adicional

### Infraestructura
- Sincronización de enum \`EmailTemplate\` entre bases de datos de prod y dev
- Múltiples correcciones de CI: seed data, Playwright exclusions, auth-dependent E2E tests
- Actualización de README y CLAUDE.md para v1.4.0

---

## [1.4.0] - 2026-02-14

### Agregado
- **Rediseño de Landing Page**
  - Nuevas secciones: HeroSection, ProblemSection, SolutionSection, BenefitsSection, AudienceSection, ClosingSection
  - Diseño enfocado en clínicas veterinarias pequeñas
  - Tests unitarios y E2E completos para todas las secciones

- **Mejoras de UX Móvil**
  - Vista de día por defecto en calendario móvil
  - Modal de citas cerrable en orientación portrait/landscape
  - Rediseño del menú móvil con layout consistente
  - Corrección de backdrop cubriendo navbar

- **Internacionalización (i18n)**
  - Traducción de especies de mascotas al español en toda la UI
  - Traducción de posiciones de staff al español en formularios

### Corregido
- **fix(promotions):** cache con backoff de 5 minutos en errores de conexión a DB para evitar logs repetitivos cuando Supabase Supavisor falla transitoriamente
- **fix(appointments):** preservar estado de selección de horario al cambiar entre vistas
- **fix(mobile):** prevenir que el backdrop cubra la barra de navegación

### Infraestructura
- **ci:** cron job para mantener activa la DB de desarrollo en Supabase free tier (cada 5 días)

---

## [1.3.0] - 2026-01-24

### Agregado
- **Sistema de Gestión de API Keys para Planes Corporativos (VETIF-96, VETIF-97)**
  - Nueva interfaz de administración de API keys en configuración del tenant
  - Componentes: ApiKeyManagement, ApiKeyCard, CreateApiKeyModal, ApiKeyCreatedModal, ApiKeyScopes
  - Endpoints REST: \`/api/settings/api-keys\` y \`/api/settings/api-keys/[id]\`
  - Sistema de scopes granulares (lectura/escritura por recurso)
  - Generación segura de keys con hash SHA-256
  - Expiración configurable y revocación de keys
  - Exclusivo para planes Corporativos (B2B)

- **API Versionada v1 (VETIF-98)**
  - Endpoints RESTful bajo \`/api/v1/*\` con esquemas de respuesta consistentes
  - Recursos: appointments, customers, pets, inventory, locations, reports
  - Serializers compartidos para respuestas uniformes
  - Tipos TypeScript para todas las respuestas de API
  - Soporte para paginación, filtrado y ordenamiento
  - Autenticación via API Keys con validación de scopes

- **Sistema de Webhooks Salientes (VETIF-99)**
  - Configuración de webhooks por tenant en \`/api/settings/webhooks\`
  - Firma HMAC-SHA256 para verificación de autenticidad
  - Eventos soportados: pet.created, pet.updated, appointment.created, appointment.updated, appointment.cancelled, inventory.low_stock
  - Sistema de reintentos con backoff exponencial (3 intentos)
  - Logs de entregas con estado y tiempo de respuesta
  - UI de configuración: WebhookConfig, WebhookCard, CreateWebhookModal
  - Endpoint de prueba para verificar conectividad

- **Documentación OpenAPI 3.0 (VETIF-100)**
  - Especificación OpenAPI completa en \`/api/openapi.json\`
  - Swagger UI interactivo en \`/api/docs\`
  - Documentación de todos los endpoints v1
  - Esquemas de request/response con ejemplos
  - Autenticación documentada (API Key via header)

### Seguridad
- **Configuración GitGuardian**
  - Archivo \`.gitguardian.yaml\` para ignorar secretos de prueba en tests

### Testing
- **Suite de Testing Avanzada (VETIF-191)**
  - Tests de contrato para API keys, appointments, pets y subscriptions
  - Tests E2E para gestión de API keys
  - Tests de rendimiento: tiempos de respuesta de API y carga de páginas
  - Tests visuales para dashboard y páginas públicas
  - Tests móviles para API keys, dashboard y páginas públicas
  - Cobertura unitaria completa para componentes de API keys

- **Tests para Nuevas Funcionalidades**
  - Tests unitarios completos para API v1 (appointments, customers, inventory, locations, pets, reports)
  - Tests de integración para webhooks CRUD
  - Tests unitarios para webhook-delivery, webhook-events, webhook-signature
  - Tests E2E para configuración de webhooks

- **Weekly E2E Smoke Tests**
  - Suite de smoke tests semanal para flujos críticos de negocio (65 tests)
  - Tests P0 (críticos): Clientes, Mascotas - CRUD completo
  - Tests P1 (importantes): Citas, Inventario, Punto de Venta, Caja
  - Tests CRUD para prevenir fallos durante demos
  - GitHub Actions workflow para ejecución automática (domingos 6AM UTC)
  - Comandos: \`pnpm test:e2e:weekly\`, \`pnpm test:e2e:weekly:p0\`

---

## [1.2.1] - 2026-01-22

### Corregido
- **Error "Maximum update depth exceeded" en página de citas**
  - Memoización de handlers en AppointmentsPageClient para prevenir loops de re-render
  - Debounce en listener de visibilidad (500ms)
  - Funciones fallback estables en AppointmentStats y TodayAppointments
  - Corrección de mutación de array de citas al ordenar
  - Mejoras en useAppointmentsData con referencias de objeto estables
  - Botón de WhatsApp deshabilitado temporalmente por bug con HeadlessUI Menu

### Seguridad
- **Control de acceso en páginas protegidas**
  - Enforcement de verificación de suscripción en rutas protegidas

### Modificado
- **PWA: Dashboard como URL de inicio predeterminada**
  - Mejora en experiencia de instalación de PWA

---

## [1.2.0] - 2026-01-22

### Agregado
- **Carga de Fotos de Mascotas (VETIF-224)**
  - Subida de fotos de perfil para mascotas con integración Cloudinary
  - Componente ImageLightbox para visualización de fotos en detalle
  - Mejoras en componentes de UI: PetHeader, MedicalHistoryCard, TreatmentTimelineCard
  - Tests comprehensivos: unitarios, integración y E2E
- **Página Acerca de Nosotros (VETIF-41)**
  - Nueva página \`/acerca\` con información de la empresa
  - Sección de fundador con foto y biografía
  - Enlaces actualizados en footer
- **Prompt de Instalación PWA (InstallPrompt)**
  - Componente para facilitar instalación de PWA en dispositivos móviles
  - Hook \`usePWAInstall\` para detectar plataforma y estado de instalación
  - Variante iOS: Instrucciones paso a paso (Compartir → Agregar a inicio)
  - Variante Android/Chrome: Botón que activa diálogo nativo de instalación
  - Persistencia de dismissal en localStorage (7 días)
  - Delay de 3 segundos antes de mostrar para UX no intrusiva
- **Mejoras en Página de Marketing (VETIF-202)**
  - Nuevos screenshots de funcionalidades en secciones de marketing
  - Mejoras de diseño responsive
  - Corrección de recorte de imágenes en testimonios
- Tests completos para InstallPrompt (20 unit tests, 42 integration tests)
- Tests unitarios para componentes de marketing
- Documentación de integración con Storyblok CMS

### Corregido
- Llamadas redundantes a API en página de calendario de citas (VETIF-167)
- Recorte incorrecto de imágenes en sección de testimonios

### Rendimiento
- Optimización de tiempos de respuesta de API reduciendo overhead de autenticación (VETIF-168)
- Infraestructura SWR optimizada para citas con tests comprehensivos

---

## [1.1.0] - 2026-01-13

### Agregado
- **Sistema de Invitaciones de Staff**
  - Envío de invitaciones por email a nuevos miembros del equipo
  - Validación y aceptación de invitaciones con tokens seguros
  - Nuevo endpoint \`/api/invitations/*\` para gestión de invitaciones
  - Plantilla de email \`STAFF_INVITATION\` para notificaciones
- **Sistema de Permisos de Staff (RBAC)**
  - Control de acceso basado en roles con permisos granulares
  - Componente \`PermissionGate\` para protección de UI
  - Hook \`useStaffPermissions\` para verificación de permisos en cliente
  - Modos de solo lectura para roles no administrativos
  - Permisos para: ubicaciones, servicios, inventario, ventas, testimonios
- Página de Actualizaciones (\`/actualizaciones\`)
  - Vista de timeline con historial de versiones
  - Categorías con código de colores (Agregado, Corregido, Modificado, Seguridad)
  - Parser de CHANGELOG con soporte para español e inglés
  - Secciones colapsables por versión
  - Metadatos SEO y datos estructurados
- Botón Flotante de Reporte de Errores
  - Componente de botón fijo en la esquina inferior derecha del dashboard
  - Modal de formulario con campos: descripción, pasos para reproducir, comportamiento esperado
  - Soporte para captura de pantallas (hasta 3 imágenes)
  - Integración con Resend para envío de emails
  - Incluye información del navegador y URL actual automáticamente
- Sistema de Control de Versiones
  - Versión mostrada en el footer del sitio
  - Endpoint API \`/api/version\` para consultar versión
  - Utilidades de parsing y comparación de versiones
  - Versión inyectada en tiempo de build via next.config.js
- Sistema de Analíticas para Landing Page (VETIF-71)
  - Modelo \`LandingPageAnalytics\` para tracking anónimo
  - Eventos: PAGE_VIEW, FORM_START, FORM_SUBMIT, CONVERSION, BUTTON_CLICK, SCROLL_DEPTH
  - Dashboard de métricas de conversión con exportación CSV
  - Endpoint público \`/api/public/analytics\` para tracking
- Generador de Códigos QR para Páginas Públicas (VETIF-72)
  - Generación de QR en configuración del tenant
  - Exportación a PNG, SVG y PDF
  - Personalización de colores y tamaño
- Paginación en Endpoints de API (VETIF-168)
  - Paginación servidor para clientes, mascotas y ubicaciones
  - Mejora de rendimiento en listados grandes
- Tests E2E para Dashboard (VETIF-187)
  - Atributos data-testid en todos los componentes del dashboard
  - Tests automatizados para flujos críticos
  - Cobertura de tests: 102 unit suites (3242 tests), 55 integration suites (1144 tests)
- **Menú Desplegable de Tema**
  - Selector de tema con opciones: Claro, Oscuro, Sistema
  - Sincronización mejorada entre preferencia del sistema y selección manual
  - Icono dinámico que refleja el tema actual
- Protocolo de Testing y Auto-Fix documentado en CLAUDE.md
  - Guía de iteración para corrección automática de tests
  - Flujo TDD para corrección de bugs

### Corregido
- Prevención de creación duplicada de clientes al enviar formulario (doble clic)
- Espacio blanco en móvil iOS Safari debajo de testimonios
- Validación de API key en modo dry-run ahora se omite correctamente
- Desincronización de zona horaria en tests de disponibilidad pública
- Tests E2E actualizados para mayor estabilidad (analytics, team page, testimonials)
- Componente ClinicInfo no renderizaba en iOS (removidas animaciones whileInView)
- Layout de horarios y botón "Navegar" en página pública
- Layout responsive de ServiceManagement
- Menú móvil de PublicNavbar rediseñado (mejor UX)
- Texto de botones Hero se cortaba en móvil
- Widget "Plan Actual" mostraba '0' en lugar del nombre del plan (VETIF-169)
- Problemas de CORS y renderizado en exportación de QR a PNG/PDF
- Timing de animaciones en tests de página de equipo
- URLs hardcodeadas en layout de clínica (ahora usa getBaseUrl())
- Imports no usados en componentes de analíticas
- Permisos de creación de citas ahora respetan roles (VETERINARIAN, ADMIN, RECEPTIONIST)
- Valores por defecto de paginación y permisos de caja para staff
- Títulos de posiciones en página pública de equipo ahora se muestran en español (VETERINARIAN → Veterinario/a, etc.)
- Campo de foto ahora disponible al crear nuevo personal (antes solo en edición)
- Badge "Acceso activo" en lista de personal ya no se expande a todo el ancho

### Modificado
- Middleware actualizado para excluir rutas de invitaciones de autenticación
- Unificación de correos electrónicos del sistema a español (soporte@, contacto@vetify.pro)
- Generador QR simplificado removiendo opción de logo

### Seguridad
- Restricción de acceso a página de configuración solo para roles administrativos (MANAGER, ADMINISTRATOR)
- Verificación de permisos en endpoints de appointments, inventory y staff
- Tokens de invitación con expiración y validación

---

## [1.0.0] - 2026-01-06

### Agregado
- Página Pública de Servicios para sitios web de clínicas
  - Ruta dinámica \`/[clinicSlug]/servicios\` mostrando todos los servicios activos
  - Servicios agrupados por categoría con traducciones en español
  - Diseño de cuadrícula responsive con animaciones Framer Motion
  - Estilos adaptables al tema con soporte para modo oscuro
  - Metadatos SEO y datos estructurados de breadcrumb
- Página Pública de Equipo para sitios web de clínicas
  - Ruta dinámica \`/[clinicSlug]/equipo\` mostrando los miembros del staff
  - Fotos del personal subidas vía Cloudinary
  - Visibilidad configurable del staff (bandera showOnPublicPage)
  - Visualización de biografía profesional y especialidades
- Sistema Completo de Testimonios
  - Formulario de envío de testimonios de clientes
  - Panel de administración para gestión de testimonios (aprobar/rechazar/destacar)
  - Sección pública de testimonios en páginas de clínicas
  - Sistema de calificación con estrellas (1-5 estrellas)
  - Plantilla de email para solicitar testimonios
- Gestión de fotos del personal
  - Integración con Cloudinary para fotos de perfil del staff
  - Carga de fotos en el modal de configuración del staff

### Corregido
- Botón de compartir no ocupaba todo el ancho en móvil en la sección hero
- Posición del menú del staff en la barra de navegación pública

### Seguridad
- Actualizado jspdf para corregir vulnerabilidad crítica (CVE-2024-XXXXX)

---

## [Anterior] - 2025-12-17

### Agregado
- Sistema de autenticación API v1 (VETIF-36)
  - Autenticación con API key usando claves hasheadas SHA-256
  - API keys con alcance por ubicación para control de acceso multi-sucursal
  - Permisos granulares (read:pets, write:appointments, etc.)
  - Límite de tasa configurable por API key (predeterminado 1000 req/hora)
  - Utilidades de gestión de API keys con generación segura de claves
- Seguimiento de ventas por ubicación (VETIF-95)
  - Agregado locationId al modelo Sale para reportes por sucursal
  - Filtrado basado en ubicación en consultas de ventas
  - Índices de rendimiento para consultas de ventas por ubicación
- Infraestructura de testing completa con GitHub Actions CI
  - Pruebas unitarias con Jest (49 suites, 1600+ pruebas)
  - Pruebas de integración para rutas API (40+ suites, 600+ pruebas)
  - Pruebas E2E con Playwright (490 pruebas en Chrome, Firefox, Safari)
  - Reportes de cobertura con umbrales configurables
  - Hooks pre-commit para lint-staged y pruebas unitarias
- Cobertura extendida de pruebas de integración (Fase 2 de iniciativa de testing)
  - Pruebas de API de Facturación y Precios Admin (VETIF-94)
  - Pruebas de integración de checkout y webhook de Stripe (VETIF-93)
  - Pruebas de API de Suscripción incluyendo upgrades/downgrades (VETIF-92)
  - Pruebas de API de Configuración y Onboarding (VETIF-61)
  - Pruebas unitarias de hooks para useErrorHandler y useThemeAware (VETIF-60)
- Sistema de notificaciones por email para citas
  - Plantillas de notificación configurables
  - Soporte para recordatorios y confirmaciones de citas
  - Nuevos tipos de plantillas de email en enum de base de datos
- Soporte de modo oscuro para páginas públicas de tenants
  - Estilos adaptables al tema para páginas de cara al cliente
  - Experiencia consistente de modo oscuro en todas las vistas
- Preferencias de notificación en configuración
  - Configuración de notificaciones por email y push personalizable por usuario
  - Controles de toggle por tipo de notificación
- Soporte de ubicación en gestión de inventario
  - Asignación de ubicación de sucursal para artículos de inventario
  - Campo de ubicación de almacenamiento para colocación precisa de artículos
  - Filtrado basado en ubicación en vistas de inventario

### Corregido
- Inconsistencias de bordes en modo oscuro en componentes del dashboard
- Fallo al guardar horarios de atención con locationId nulo
- Estilos del modal de inventario y soporte correcto del campo de ubicación
- Alineación de tarjetas de estadísticas en el dashboard de inventario
- Manejo de desbordamiento de tabla de inventario para diseño correcto

### Modificado
- Umbral de cobertura reducido a 5% (estableciendo línea base inicial)
- Hooks pre-commit ahora ejecutan pruebas unitarias solo en archivos modificados
- Índices de rendimiento agregados a tablas consultadas frecuentemente

### Seguridad
- Agregado modelo Email Log para registro de auditoría de notificaciones enviadas
- Índices de rendimiento mejoran tiempos de respuesta de consultas
- Reemplazado paquete xlsx con exceljs para corregir vulnerabilidades de alta severidad
  - Resuelto GHSA-4r6h-8v6p-xvw6: Prototype Pollution
  - Resuelto GHSA-5pgg-2g8v-p4x9: ReDoS
`;
// --- CHANGELOG_CONTENT_END ---
