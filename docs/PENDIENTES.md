# Pendientes de Vetify

Lista viva de lo que falta. Lo más importante va arriba. Cuando algo se cierre, se marca con `[x]`, se anota la fecha y el PR, y se mueve a "Cerrados".

Última actualización: 22/Dic/2026 (v1.16.0 en prod; las tandas 10 y 11 salen con v1.17.0)

## Seguridad (revisión de prod del 3/Dic)

- [x] **Next.js atrasado en parches de seguridad.** Prod corría `next` 15.5.9; `pnpm audit` reportaba un bypass del middleware (ahí vive la auth) y un RCE en el optimizador de imágenes vía `sharp`. Subido a 15.5.29 con `sharp` 0.35.6 y Node `>=20.9.0`. `pnpm audit --prod` bajó de 247 avisos (7 críticos) a 209 (4 críticos). _PR #281, en prod con v1.15.1 desde el 21/Dic._
- [ ] **Rate limiting apagado en prod.** `/api/health` reporta Redis `not_configured`: faltan `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` en Vercel prod, así que el middleware no limita ninguna ruta de API. Es configuración, sin código. Lo hace Emmanuel.
- [x] **`jsrsasign` (crítico, 6 avisos).** Fijado en 11.1.5. El login no estaba expuesto por esto: `@kinde/jwt-validator` trae su propia copia de la librería y solo la carga si falta WebCrypto. _PR #291, 21/Dic._
- [x] **`jspdf` 4.0.0 (crítico).** Inyección de HTML al abrir el PDF en una ventana nueva; la app solo descarga los PDFs, así que no usaba esa ruta. Subido a 4.2.1: el reporte de sucursal, el comparativo y el QR salen idénticos a los de 4.0.0. _PR #284, en prod con v1.15.1 desde el 21/Dic._
- [x] **Avisos `high` en SDKs de servidor.** Se quitó `square`, `react-email` pasó a dependencias de desarrollo y se actualizaron las transitivas. Con #291, `pnpm audit --prod` bajó de 177 avisos (3 críticos) a 63 (2 críticos). _PR #287, 21/Dic._
- [ ] **Aviso de seguridad privado en borrador (GHSA-939h-xrv6-xg8v), de la revisión de Caja del 21/Dic.** El detalle vive solo en el aviso, no en este repo ni en issues públicos. Toca dinero y autorización: requiere el visto bueno de Emmanuel antes de cambiar código.
- [ ] **Avisos que quedan (63: 2 críticos y 28 `high`).** Revisar cuáles son alcanzables. Uno de los pasos conocidos es subir Sentry a 10.75 o posterior.

## Prioridad 0: no negociable

- [ ] **Configuración inicial de una clínica: horarios, servicios y equipo.** Tiene que funcionar perfecto, de punta a punta.
  - **Por qué:** el 12/Nov le ofrecimos por correo al MVZ de Animal Medical Centre una llamada de 15 minutos "para dejarte todo configurado (horarios, servicios, tu equipo)". Si algo falla en vivo, perdemos al primer usuario que llegó a crear una cita.
  - **Horarios:** `src/components/settings/BusinessHoursSettings.tsx`. Guardar y editar los horarios, y verificar que se reflejen en los slots de `AppointmentForm` y en la reserva pública (`src/components/public/QuickBooking.tsx`).
  - **Servicios:** `src/components/settings/ServiceManagement.tsx` y `ServiceModal.tsx`. Crear, editar, desactivar y borrar servicios, con precios en la moneda del tenant, y verificar que aparezcan al agendar.
  - **Equipo:** `src/app/dashboard/staff/new`, `src/app/dashboard/staff/[id]` y `src/app/api/invitations/{send,validate,accept}`. Revisar que el correo de invitación llegue, que el invitado pueda aceptar (con o sin cuenta de Kinde), que quede ligado al tenant correcto con su rol y que respete los límites del plan.
  - **Hecho cuando:** existe un E2E de Playwright que cubre los tres flujos y pasa en CI, y el flujo completo se probó a mano en producción con un tenant de prueba antes de la llamada.
  - **Avance (12/Nov):** el E2E existe y pasa en CI (`tests/e2e/clinic-setup/clinic-setup.spec.ts`, PR #255). #255 ya está en prod (v1.13.0). Falta la prueba manual en prod con un tenant de prueba.
  - **Estado en prod (12/Nov):** Animal Medical Centre tiene 0 servicios, 0 horarios guardados y 0 sucursales; en la llamada todo se configura desde cero. En toda la vida de prod solo hay 2 invitaciones de equipo.
  - **Auditoría de código (12/Nov).** Los marcados con ✔ los verifiqué contra el código; el resto viene de la auditoría y está trazado, pero falta confirmarlo con tests.

    **Horarios (bloquean la llamada)**
    - [x] ✔ **Zona horaria.** Los slots se generan en UTC (`src/lib/appointments/availability.ts`, `api/appointments/availability`, `api/public/availability`) y se mandan sin zona (`formatLocalDateTime`). El navegador los toma como hora de México, así que una cita de las 9:00 bloquea el slot de las 15:00 y se pueden empalmar citas. Además, "hoy" esconde los horarios de las siguientes ~6 horas. `TenantSettings.timezone` se crea como `'UTC'` (`src/lib/tenant.ts:182`). _Resuelto en el PR de P0 (12/Nov)._
    - [x] **"Sin comida" no se guarda.** La UI manda `undefined`, Prisma lo ignora y al recargar vuelve la hora de comida. Hay que mandar `null`. _Resuelto en el PR de P0 (12/Nov)._
    - [x] **Los tenants nuevos no tienen filas de horario** hasta que el dueño abre la pestaña Horarios. Mientras tanto, la agenda y la reserva pública muestran todos los días como "no laborable". _Resuelto en el PR de P0 (12/Nov)._
    - [x] **La "Duración de cita" por defecto no hace nada** si no se da "Aplicar a todos los días". _Resuelto en el PR de P0 (12/Nov)._
    - [x] **Seguridad (IDOR):** el PUT de horarios actualiza por `id` sin filtrar por `tenantId`. _Resuelto en el PR de P0 (12/Nov)._
    - [x] Menores: comida sin hora de fin, cierres a la media hora, duración de 45 min, citas que se pasan del cierre, sin validación de rangos, el calendario ignora los horarios guardados. _Validación de rangos, comida sin fin y cierres a la media hora en #247; el calendario lee los horarios guardados desde #248._

    **Servicios**
    - [x] **La reserva pública ignora el catálogo.** `QuickBooking.tsx` lee el JSON viejo `publicServices` y no la tabla `Service`. _Resuelto en el PR de P0 (12/Nov)._
    - [ ] **Las citas no usan servicios** (no hay `serviceId`). Es un hueco de producto: decírselo claro en la llamada o agregar el selector.
    - [x] Chicos: el error de nombre duplicado no se muestra, vaciar precio o duración da error en inglés, "Eliminar" un servicio con ventas lo desactiva pero la UI lo desaparece, el precio ignora la moneda del tenant, el tope de 99,999 sigue en el código, y BOARDING y HOSPITALIZATION se muestran con la misma etiqueta. _Resuelto en el PR de P0 (12/Nov)._

    **Equipo**
    - [x] ✔ **Reinvitar tras expirar falla siempre.** `TenantInvitation.staffId` es `@unique` y `generateStaffInvitation` revoca la invitación y luego crea otra con el mismo `staffId`. El toast muestra el error de Prisma en inglés. _Resuelto en el PR de P0 (12/Nov)._
    - [x] **Aceptar con otro correo es un callejón sin salida.** Da 403 sin opción de cerrar sesión, y al ir a `/dashboard` el invitado termina creando su propia clínica. Para la llamada: abrir el link en incógnito. _Resuelto en el PR de P0 (12/Nov)._
    - [x] **Un invitado que ya tiene clínica** recibe un 500 genérico. _Resuelto en el PR de P0 (12/Nov)._
    - [ ] Menores: no se aplica el límite de staff del plan, ~~desactivar a alguien no le quita el acceso~~ (#295), no se puede cancelar una invitación, las invitaciones expiradas siguen como "pendientes" y los nombres de rol en el correo no coinciden con la app. _En el PR de P0: las invitaciones expiradas ya se marcan como expiradas y los roles del correo coinciden con la app. El resto queda en "Decisiones pendientes"._
    - ✔ Héctor sí ve "Agregar Personal": su staff es "Administrador", activo y ligado.

    **Tests:** ~~los de integración de servicios e invitaciones solo prueban `prismaMock`~~ ahora llaman las rutas reales (#252). ~~Los E2E de settings buscan test IDs que no existen~~ ya están alineados (#255).

## Prioridad 0-B: auditoría de flujos indispensables (12/Nov)

El detalle completo está en `docs/AUDITORIA-FLUJOS-2026-11.md`. Aquí solo va lo que más le duele a una clínica real.

**Se puede arreglar ya:** ✅ resuelto en el PR de la tanda 2 (`fix/p0b-indispensable-flows`, 12/Nov). Incluye:
- Onboarding: el error ahora se muestra, hay slugs reservados, el slug ya no cambia por respuestas viejas, el trial muestra los días reales y los slugs ya no quedan con guiones en las orillas.
- Plan anual: `annual` ahora se mapea a `yearly`.
- Clientes y mascotas: falso éxito, unidades de peso, cliente duplicado al reintentar, selector de dueño, errores en español, límites de mascotas, ubicación del cliente y búsqueda sin acentos.
- Calendario: carga todas las citas, arrastrar funciona, editar sin reprogramar, horario real de la clínica y la tarjeta de "Próximas citas".
- Correos y crons: recordatorios de cita, horas en la zona de la clínica, alertas de inventario, el cron reporta sus fallas, "trial vencido" a tiempo y firma de Resend.
- Historia clínica: recordatorios de vacunas, el formulario de historia nueva, el detalle, "Etapa" vacía, chips, línea de tiempo y signos vitales.
- Reserva pública: sin exposición de datos, búsqueda segura, sin cambios a clientes existentes y límite de peticiones.

**Tanda 3 (no requería decisión):** mergeada el 12/Nov y en prod con v1.13.0.
- [x] Citas: transiciones de estado inválidas y cancelación doble. _PR #251._
- [x] Citas: choques con la duración real; sin staff, choca con cualquier cita que se empalme en la clínica. _PR #251._
- [x] Calendario en la zona de la clínica (`@fullcalendar/luxon3`). _PR #254._
- [x] `updateCustomer` parcial y `locationId`. _PR #249._
- [x] `validatePlanAction` con `-1` (ilimitado). También arregla que el trial dejaba WhatsApp en `-1` crudo y no se podía mandar. _PR #249._
- [x] `/api/v1/pets` acepta `lb` como alias y guarda `lbs`. _PR #249._
- [x] Mascotas de clientes archivados fuera de las listas. _PR #249._
- [x] Fechas con zona en correos de trial, cobro y retención. _PR #253._
- [x] URL base única (`src/lib/app-url.ts`, cae a `www`) y reply-to de la clínica en correos a clientes. _PR #253._
- [x] Historia clínica: próxima aplicación, "Agendar seguimiento", fecha opcional y selector de inventario. _PR #250._
- [x] Consulta muerta de `CONFIRMED` en `api/public/availability`. _PR #251._

**Tanda 4 (no requería decisión):** mergeada el 13/Nov y en prod con v1.14.0 desde el 16/Nov.
- [x] La lista de "hoy" y las estadísticas de citas en la zona de la clínica. La pantalla de inicio del dashboard no calcula cortes por día, así que no aplica. _PR #261._
- [x] La búsqueda pública de clientes ya no encuentra clientes archivados. _PR #259._
- [x] `robots.ts` acepta la apex y `www`. _PR #259._
- [x] E2E: fixture de veterinario sin rol de admin (los 8 tests de acceso por rol ya corren) y clínica con plan CORPORATIVO (`api-keys.spec.ts` sin `if (isVisible)`). _PR #262._
- [x] Los tests de Stripe usan una llave falsa si no hay una configurada; el pre-commit ya no falla en worktrees. _PR #260._

**Tanda 5 (no requería decisión):** mergeada el 16/Nov y en prod con v1.14.0 desde el 16/Nov.
- [x] La UI de webhooks ya está montada, en su propia pestaña de settings (`?tab=webhooks`) y con el mismo candado de plan que las API keys. _PR #267._
- [x] El selector de sucursal ya aparece al crear una API key. _PR #264._
- [x] La reserva pública ya no liga clientes archivados, ni por teléfono ni por correo; si solo coincide con uno archivado, crea un cliente nuevo. _PR #266._
- [x] `postinstall` con `prisma generate`. La causa: el repo fija `pnpm@10.20.0`, que ignora el build script de `@prisma/client`. _PR #265._

**Tanda 6 (no requería decisión):** mergeada el 17/Nov y en prod con v1.15.0 desde el 17/Nov.
- [x] Webhooks: UI para regenerar el secreto (con confirmación) y para ver los logs de entrega. Los 4 specs de `tests/e2e/settings/webhooks.spec.ts` ya corren sin `test.fixme`. _PR #275._
- [x] El ping de prueba de un webhook ya actualiza `lastDeliveryAt`, `lastSuccessAt` y `consecutiveFailures`. Un ping fallido sí suma al contador de fallas consecutivas; el ping nunca desactiva el webhook por sí solo. _PR #273._
- [x] Textos de webhooks con acentos, descripciones de `WEBHOOK_EVENTS` en español, y editar y borrar en modales propios en lugar de `prompt()`, `alert()` y `confirm()`. _PR #275._
- [x] La lista de clientes similares (`findSimilarCustomers`) ya no incluye archivados. _PR #272._
- [x] E2E en local: el servidor que levanta Playwright recibe las variables de Upstash en blanco. Si ya hay un dev server arriba en el puerto, Playwright lo reutiliza y el blanco no aplica. _PR #274._
- [x] Un test de unit fallaba a veces en el pre-commit. Se encontraron dos tests que dependían del orden (`useCurrentLocation.test.ts` y `usePushNotifications.test.ts`: mocks que se quedaban de un test a otro y llamadas sin esperar). El hook ahora solo corre los tests relacionados con lo que cambió y, si falla, guarda el output en `<git-dir>/pre-commit-jest-failures.log`. No es seguro que fuera la falla de #264 y #266: lo más probable es que fuera presión de recursos, antes del tope de 2 workers de #279. _PR #282, 10/Dic._
- [x] `ApiKeyManagement` ya no usa `alert()`, `confirm()` ni `prompt()`: modales `EditApiKeyModal` y `DeleteApiKeyDialog` y toasts, como en #275. _PR #280, 10/Dic._

**Tanda 7 (no requería decisión):** mergeada el 10/Dic (#281, #280, #282) y en prod con v1.15.1 desde el 21/Dic. Lo que salió de su revisión:
- [x] Tests unitarios faltantes en #280: cerrar el modal sin cambiar el nombre, Escape con una petición en curso y el texto del botón "Desactivar" después de un error. _PR #290, 21/Dic._
- [x] `useCurrentLocation` vuelve a pedir `/api/locations` cada vez que cambia la sucursal, porque `fetchLocations` depende de `currentLocation` (`src/hooks/useCurrentLocation.ts:107`). Una petición de más; no rompe nada. _PR #288, 21/Dic._
- [x] Tests sensibles a carga que pueden fallar en CI con la máquina ocupada: `__tests__/unit/lib/auth.test.ts:234` (menos de 1 ms), `__tests__/unit/api/reports/location.test.ts:386-404` (1,000 iteraciones en menos de 10 ms) y `__tests__/unit/performance/performance.test.ts` (50-200 ms). _PR #290, 21/Dic._
- [x] El pre-commit reescribe `.env.local` con URLs de localhost (`scripts/env-config.mjs localhost`) en cada commit. En los worktrees no importa porque está en `.gitignore`, pero sorprende. _PR #289, 21/Dic. `pnpm test:integration` todavía lo reescribe._

**Requiere decisión (💳 cobro/permisos, 🗄 esquema):**
- [x] 💳 Cambiar de plan cancela la suscripción antes de cobrar la nueva. _PR #294, 21/Dic._
- [x] 💳 Los eventos de una suscripción vieja pisan a la actual. _PR #294, 21/Dic._
- [x] 💳 "Suscribirse Ahora" siempre cobra Profesional. _Ahora lleva a `/precios`. PR #292, 21/Dic._
- [x] 💳 No hay periodo de gracia para PAST_DUE. _7 días desde el cobro fallido, con aviso en el inicio. PR #292, 21/Dic._
- [x] 💳 Promociones aplicadas dos veces, y 30 días extra al volver a suscribirse. _PR #294, 21/Dic._
- [ ] 💳 El acceso solo se valida en algunas rutas, las API keys siguen después de vencer y no hay permisos por rol en las rutas clínicas.
- [ ] 🗄 `Staff.email` es único entre clínicas, y eso impide el alta de algunas personas.
- [x] **Reserva pública: nadie en la clínica se enteraba de las solicitudes.** Ahora llega un correo al dueño y a los administradores, y el inicio muestra las pendientes con botones para atender o descartar. _PR #293, 21/Dic._
- [ ] **6 clínicas tienen el slug terminado en guion** (por ejemplo `kvet-`), por un nombre con espacio al final. Ya no pasa en altas nuevas. Corregirlas rompería los links que ya hayan compartido: decidir si se avisa y se cambia.
- [x] El correo de "trial vencido" llegaba 6 días tarde. _Ya estaba resuelto desde el 12/Nov (commit 3000384)._

**Tandas 8 y 9 (21/Dic):** #287 a #295, salen con v1.16.0. Lo que salió de su revisión:
- [ ] 💳 `/api/checkout` acepta a cualquier persona del equipo; restringirlo a administradores.
- [ ] 💳 Al cambiar de plan no se devuelven ni se descuentan los días que quedaban del plan anterior.
- [ ] 💳 Si falla el cobro, la clínica solo ve el aviso en el inicio; no recibe correo.
- [ ] 💳 Si falla el cobro de un cambio de plan a mitad del periodo, los 7 días cuentan desde que empezó el periodo y pueden ya haberse cumplido.
- [ ] 🗄 El dueño es el `User` con la cuenta más antigua. Si un invitado ya tenía cuenta antes, la protección del dueño le toca a él. Se corrige con un `Tenant.ownerId`.
- [ ] Las API keys que creó alguien dado de baja siguen funcionando.
- [ ] El correo de solicitudes de reserva no se puede apagar, y no hay tope diario por clínica.
- [ ] Marcar una solicitud como atendida no crea la cita; hay que agendarla a mano.
- [ ] `OnboardingForm.errors.test.tsx` falló una vez con la máquina cargada.

**Prueba en el sandbox de Stripe (21/Dic):** el sandbox manda los eventos en la versión 2025-05-28.basil de la API, que ya no trae el periodo en la suscripción ni la suscripción en la factura.
- [x] 💳 Cancelar o fallar un cobro no cambiaba el estado de la clínica: seguía ACTIVE y los 7 días de gracia nunca empezaban. El webhook ya consulta la suscripción con la versión fija del cliente (`2024-06-20`). _PR #298._
- [x] 💳 `invoice.payment_succeeded` no hacía nada: ni sincronizaba, ni avisaba del pago nuevo, ni registraba la comisión de referidos. _PR #298._
- [x] 💳 Los avisos de pago a Vetify nunca salían: buscaban al dueño con `Staff.role`, una columna que no existe. _PR #298._
- [ ] Los correos de aviso a Vetify sí salen, pero no se guardan en `EmailLog`: falla la llave foránea de `tenantId` (`src/lib/notifications/notification-logger.ts`).
- [ ] Revisar en el dashboard de Stripe qué versión de la API tiene el endpoint live del webhook. Con el PR #298 el webhook acepta las dos formas; es para saber cuál recibe producción.

**Tandas 10 y 11 (22/Dic):** #329 a #336, salen con v1.17.0. Cierran los hallazgos de los repasos del 21/Dic y de la pasada pública del 22/Dic (#324 a #328, PR #332). Nada se probó en navegador; cada PR trae su lista de verificación manual. Lo que quedó abierto:
- [ ] **Probar el registro de una clínica nueva** antes o justo después del deploy: el banner de bienvenida aparece una vez, los eventos `CompleteRegistration` y `StartTrial` llegan a Meta y el panel no carga el píxel. El registro ahora sale con navegación completa (PR #334).
- [ ] 💳 Decidir: una sola caja abierta por ubicación (PR #329) contra "Múltiples cajas por sucursal" que ofrece Profesional en precios. Conservar varias cajas pide un selector de caja en Punto de Venta.
- [ ] 💳 Decidir: tarjeta y transferencia se pueden cobrar con la caja cerrada, y las transferencias no entran en ningún total de Caja (PR #330).
- [ ] 💳 Decidir: quién puede registrar una salida de efectivo (hoy cualquier rol con permiso de ventas) y qué se hace con el "Cajero Responsable" en planes sin turnos (PR #336).
- [ ] 💳 La venta en efectivo no reserva la caja mientras se cierra: una venta confirmada en ese instante puede quedar fuera del esperado. El cierre y los movimientos ya lo hacen (PR #336).
- [ ] Punto de Venta: aviso en el carrito cuando la cantidad pasa de la existencia (el servidor ya la rechaza, #313), formato de montos y encabezado del ticket impreso (#317).
- [x] Punto de Venta: "Procesar Venta" deshabilitado sin explicación cuando falta el cliente; ahora un texto junto al botón pide elegir un cliente o pulsar "Venta General". _#317, prueba en navegador del 22/Dic, rama `fix/w12-caja-pos-details`._
- [x] Caja: la columna "Txns" ahora dice "Movimientos" (ventas más entradas y salidas de efectivo del turno) en el historial de turnos y en tres tablas de Reportes de Caja. _#317, prueba en navegador del 22/Dic, rama `fix/w12-caja-pos-details`._
- [ ] Inventario: "Responsable" en los movimientos de venta y valor del inventario con existencias negativas (#321).
- [x] Fechas un día antes en el periodo personalizado de Reportes de Caja (cambiaba el rango consultado). El rango ya se arma con el día de la clínica, también en "Hoy", "Esta semana", "Este mes" y "Mes pasado", que después de las 18:00 de México sumaban el día siguiente; el desglose por hora del detalle de turno y el CSV usan la hora y el día de la clínica _22/Dic, rama `fix/w12-caja-reports-clinic-day`, sin PR todavía._
- [ ] Fechas un día antes en las promociones del panel de administración. Caja → Turnos ya quedó (PR #340).
- [ ] Accesibilidad: enlaces con botón anidado en la ficha del cliente, los avisos de mejora de plan y la landing; foco al elegir un resultado en Punto de Venta.
- [x] Accesibilidad: los modales "Iniciar Turno", "Terminar Turno" y "Entregar Turno" cierran con Escape, su X se llama "Cerrar" y se anuncian como diálogo; las 15 etiquetas de "Agregar Producto" (y "Sucursal") quedaron ligadas a su campo. _Prueba en navegador del 22/Dic, rama `fix/w12-caja-pos-details`._
- [ ] Vercel: `NEXT_PUBLIC_BASE_URL` apunta al dominio sin `www` (URLs canónicas, Open Graph y `robots.txt`); revisar el `Cache-Control` de `/api/pricing` en producción.
- [ ] Los specs de E2E que visitan `/blog` ya no aplican.
- [ ] Una clínica vencida no puede ni consultar sus datos: decidir si entra en modo lectura (viene de #301).

**Repaso del flujo principal (21/Dic):** en `development.vetify.pro` con una clínica de prueba, antes de v1.16.0. Renovar la suscripción, crear cliente, mascota, cita y consulta funcionan. La venta no se completó porque la caja estaba cerrada; Caja tiene su revisión aparte. Lo que salió, cada uno con su issue:
- [ ] La consulta queda a nombre de otro miembro del personal, no de quien la registra. El formulario ya muestra a nombre de quién se guarda (PR #331); la ruta ya atribuía a quien tiene la sesión, falta revisar en la base de desarrollo a qué registro de personal está ligada la cuenta de la clínica de prueba. _#299._
- [x] Meta Pixel se carga dentro del panel, duplica su ID e intenta enviar formularios (la CSP lo bloquea). _#300, PR #334, 22/Dic._
- [x] 💳 Una suscripción pagada vencida muestra el aviso de periodo de prueba; además, con el plan vencido no se puede ni consultar datos. _#301, PR #334, 22/Dic._
- [x] "Crear Cita para este cliente" no tiene salida si el cliente no tiene mascota. _#302, PR #331, 22/Dic._
- [x] Punto de Venta no avisa que la caja está cerrada hasta procesar la venta. _#303, PR #330, 22/Dic._
- [x] Tras crear un cliente sin mascotas el botón dice "Reintentar mascotas". _#304, PR #331, 22/Dic._
- [x] Contadores que no coinciden con las listas: citas programadas del inicio, total de consultas, horarios "ocupados". _#305, PR #331, 22/Dic._
- [x] Textos sin acentos, "Subscripción", plurales ("1 mascotas") y nombres inconsistentes (Equipo/Personal). _#306, PR #334 y #335, 22/Dic._
- [x] El aviso de instalar la app y el botón de reportar error tapan contenido; etiqueta "Plan Gratuito" con plan vencido. _#307, PR #334, 22/Dic._
- [x] Error de hidratación de React en la pantalla de Equipo. _#308, PR #334, 22/Dic._
- [x] Accesibilidad: campos sin etiqueta, resultados que no son botones, calendario en inglés. _#309, PR #335, 22/Dic._
- [ ] `__tests__/unit/lib/auth.test.ts` prueba funciones que no existen en `src/lib/auth.ts`: reescribirlo o borrarlo.

**Revisión de Caja y Punto de Venta (21/Dic):** en `development.vetify.pro` con la misma clínica de prueba. El flujo básico funciona completo: abrir caja, vender en efectivo, ticket, cerrar (exacto y con diferencia) y bloqueo al vender con caja cerrada. Ningún hallazgo lo introduce v1.16.0. Lo que salió, en el orden en que conviene atenderlo:
- [x] La venta en efectivo exige una caja abierta "hoy" en UTC: fallaría después de las 18:00 de México si la caja se abrió antes (`src/lib/sales.ts:293-308`). Visto en código, falta reproducirlo. _#312, PR #329, 22/Dic._
- [x] Se puede vender más de lo que hay y el stock queda negativo. _#313, PR #329, 22/Dic._
- [x] El cierre no muestra la diferencia ni pide confirmación; un faltante solo se ve en la pestaña Gestión. _#315, PR #330, 22/Dic._
- [x] No hay forma de registrar entradas ni salidas de efectivo; un retiro sale como faltante al cerrar. Función faltante. _#314, PR #336, 22/Dic._
- [x] Con turnos o varias cajas la conciliación sale mal: la venta no se liga al turno y el esperado del cierre se calcula por ubicación, no por caja. Hoy no se nota porque nadie puede entrar a Turnos. **Va antes que #311.** _#316, PR #329, 22/Dic._
- [ ] 💳 Turnos y Reportes de Caja responden 403 en todos los planes. Confirmado en prod el 21/Dic: ningún plan trae `features.shiftManagement` y los tres tienen `maxCashRegisters` en 1, aunque la página de precios ofrece turnos y cajas ilimitadas en Profesional. Se corrige actualizando el registro del plan, **después de #316**. Falta decidir si mientras tanto se ajusta el texto de precios. Corregido en la base de desarrollo el 22/Dic; en producción se aplica después del deploy de v1.17.0. _#311._
- [x] Menores: ventas en la ficha del cliente, 500 en vez de 400 en el API de caja, cajero responsable que se descarta, "Cajas del Día" con todo el historial, tarjetas que tardan 30 s, desborde a 375 px, `alert()` nativo, formato de montos y encabezado en el ticket impreso. _#317, PR #336, 22/Dic._
- [ ] Falta probar: turnos y entrega de turno (dependen de #311), segunda caja en la misma ubicación, venta después de las 18:00 con caja abierta antes, e impresión en impresora física.

**Repaso de inventario, equipo, reserva pública y exportaciones (21/Dic):** misma clínica de prueba. Funcionan: alta y edición de producto, alta de personal e invitación, validación de correo repetido, página pública, solicitud de cita (llega al Dashboard y crea al cliente), exportar Resumen, Clientes y Servicios en CSV, y el código QR en PDF, PNG y SVG. Modo oscuro limpio en 12 pantallas, en escritorio y a 375 px. Lo que salió:
- [x] Reportes por Ubicación no carga: filtra citas con un estado que no existe (`src/lib/reports-location.ts:420`) y muestra el error de la base. Bloquea el PDF por ubicación y el comparativo. _#318, PR #333, 22/Dic._
- [x] "Exportar Ingresos" no descarga nada: `TypeError` en `AdvancedReportsSection.tsx`. _#319, PR #333, 22/Dic._
- [x] La confirmación de la reserva pública y el vencimiento en inventario muestran un día antes del capturado. _#320, PR #333, 22/Dic._
- [x] Inventario: signos y neto mal en Movimientos, "Vendido (90d)" negativo, pestaña Vencimientos vacía con un producto por vencer, y otros menores. _#321, PR #333, 22/Dic._
- [ ] Falta probar: el correo de invitación y aceptar la invitación (no hay acceso al buzón), el PDF por ubicación (depende de #318), el PDF de Reportes de Caja (depende de #311) y gestos táctiles en un teléfono real.

**La red de pruebas:**
- [x] Sesión de prueba para E2E. En lugar de `/api/test-auth`, el job de E2E apunta `KINDE_ISSUER_URL` a un issuer falso en `127.0.0.1` que firma los tokens; el código de auth de la app no cambia. Guardas: `TEST_AUTH_ENABLED`, sin `VERCEL`/`VERCEL_ENV` y un secreto aleatorio por corrida. _PR #255._
- [x] `data-testid` alineados en los specs de settings y sin los `if (isVisible)`. _PR #255._
- [x] Tests de integración de servicios, invitaciones y horarios contra las rutas reales. Encontró y arregló que `POST`/`PUT /api/services` aceptaban un `locationId` de otra clínica. _PR #252._

**Decisiones que salieron de la tanda 3:**
- [ ] Dos citas sin veterinario asignado ya no se pueden empalmar (#251). Bien para clínicas de un vet; una clínica con varios tendría que asignar uno para agendar a la misma hora.
- [ ] El API v1 responde 409 al borrar una cita ya cancelada, en vez de 204 (#251). Se dejó así para no cambiar el contrato.
- [ ] El API v1 ahora responde `lbs` donde antes respondía `lb` (#249). ¿Hacer un backfill de `lb` a `lbs` en los datos? Requiere migración.
- [ ] Reply-to de correos a clientes: primero `publicEmail` y luego el administrador más antiguo (#253).
- [ ] Las alertas de cobro (le llegan a Vetify) van en hora de CDMX (#253).
- [ ] Al guardar una historia clínica ahora se abre su detalle en lugar de la lista (#250).
- [ ] Las rutas de servicios solo piden sesión: cualquier rol puede editar el catálogo (queda como `it.todo` en #252).

## Prioridad 1

- [x] **Correos que se pierden en Vercel.** Varios envíos salían sin `await` y Vercel congelaba la función antes de que terminaran. Se movieron a `after()` con el helper `src/lib/after-response.ts`. Ya está hecho en la rama `fix/after-background-emails` (worktree `vetify-worktrees/after-background-emails`), pero falta el commit, el PR a `development` y el release. _Resuelto en el PR de P0 (12/Nov)._
- [x] **El formulario de citas se prellena con la hora actual.** `AppointmentForm.tsx` deja guardar sin elegir un horario y el server acepta fechas pasadas. Las dos citas reales que hay en prod quedaron en el pasado. _Resuelto en el PR de P0 (12/Nov)._
  - **Fix:** obligar a elegir un horario y, para fechas pasadas, mostrar una advertencia en vez de bloquear.
  - **Limpieza:** `validateAppointmentTime` (`src/lib/validations/appointments.ts`) es código muerto: hay que borrarlo o usarlo.
- [ ] **CocodogLT: cupón de un mes.** La clínica abrió el checkout dos veces el 2/Dic y no pagó. El 3/Dic se cambió su país y moneda de cobro a DO/USD y se aprobó un cupón en Stripe live: 35 USD de descuento, una sola vez, un solo uso, restringido a su cliente de Stripe. No se creó porque el MCP de Stripe no tenía permiso de escritura.
- [ ] **Regreso después del día 0.** Los tenants que activan (cliente + mascota + cita) no vuelven al día siguiente. Para cada alta nueva que active: contacto personal.

## Decisiones pendientes (salieron del PR de P0)

- [ ] **Kinde:** permitir `https://www.vetify.pro/invite` como URL de regreso al cerrar sesión, antes de la llamada. Si no, el botón para cambiar de cuenta en la invitación falla.
- [ ] **Clínicas sin horario guardado:** unas 30 van a ofrecer citas de Lun a Sáb, de 8:00 a 18:00, por el horario por defecto. Avisarles o revisar que sea lo que queremos.
- [ ] **Zona horaria:** guardar en `TenantSettings.timezone` la zona correcta de las clínicas que ya existen. Hoy el código ignora el valor `'UTC'`, así que funciona, pero lo correcto es guardarla.
- [ ] **Citas recorridas 6 horas:** revisar a mano las que ya se guardaron con el bug.
- [ ] **Horarios duplicados:** un índice único parcial en `BusinessHours (tenantId, dayOfWeek) WHERE locationId IS NULL`. Es una migración y primero hay que limpiar los duplicados que ya existan.
- [ ] **Equipo:**
  - Aplicar el límite de staff del plan.
  - ~~Quitar el acceso al desactivar a alguien.~~ _PR #295, 21/Dic._
  - Una ruta y una pantalla para cancelar invitaciones.
  - Revisar el `canWrite` de la página de staff, que no tiene el fallback para el dueño.
  - `Staff.email` es único entre clínicas, así que una persona no puede ser staff en dos.
- [ ] **Servicios:**
  - Agregar `serviceId` a `Appointment` y un selector en el formulario de citas.
  - Permisos por rol en las rutas de servicios.
  - Servicios de ejemplo al dar de alta una clínica.
- [ ] **Tipos:** el `tsconfig` trae `noCheck: true`, así que `pnpm typecheck` no revisa nada. Hay unos 760 errores reales en el repo; quitar `noCheck` y bajarlos poco a poco.

## Prioridad 2

- [ ] **Webhook de Resend** para llenar `EmailLog.deliveredAt`. Hoy no sabemos si los correos llegan ni si los abren. El código ya existe (`src/app/api/webhooks/resend/route.ts`, verifica la firma de Svix y procesa `email.delivered`, `email.bounced` y `email.complained`). Falta darlo de alta en el dashboard de Resend con `https://www.vetify.pro/api/webhooks/resend` y poner `RESEND_WEBHOOK_SECRET` en Vercel prod. Lo hace Emmanuel.
- [ ] **Tenants con el trial vencido que siguen en `TRIALING`** (24 de 31 al 11/Nov). El acceso se calcula por fecha, así que no los deja pasar, pero las métricas salen sucias. Hacer el backfill o el cambio de status.
- [ ] **Stripe:** rotar las llaves.

## Limpieza

_(nada por ahora)_

## Cerrados

- [x] Cerrar los issues #189 y #190. #189 lo resolvió #237; #190 verificado en prod: `/api/version` y `/api/health` responden 200. _12/Nov._
- [x] Quitar los worktrees de ramas ya mergeadas (16, incluidos los de #247 y #248). _12/Nov._
