# Pendientes de Vetify

Lista viva de lo que falta. Lo más importante va arriba. Cuando algo se cierre, se marca con `[x]`, se anota la fecha y el PR, y se mueve a "Cerrados".

Última actualización: 10/Dic/2026 (v1.15.0 en prod desde el 17/Nov; tanda 7, #280 a #282, mergeada a `development` el 10/Dic y sin liberar a `main`)

## Seguridad (revisión de prod del 3/Dic)

- [x] **Next.js atrasado en parches de seguridad.** Prod corría `next` 15.5.9; `pnpm audit` reportaba un bypass del middleware (ahí vive la auth) y un RCE en el optimizador de imágenes vía `sharp`. Subido a 15.5.29 con `sharp` 0.35.6 y Node `>=20.9.0`. `pnpm audit --prod` bajó de 247 avisos (7 críticos) a 209 (4 críticos). _PR #281, en `development` desde el 10/Dic; falta el release._
- [ ] **Rate limiting apagado en prod.** `/api/health` reporta Redis `not_configured`: faltan `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` en Vercel prod, así que el middleware no limita ninguna ruta de API. Es configuración, sin código. Lo hace Emmanuel.
- [ ] **`jsrsasign` (crítico, 6 avisos).** Entra por el SDK de Kinde (`@kinde-oss/kinde-auth-nextjs` 2.8.0), que lo usa para validar los JWT del login; uno de los avisos es un bypass de verificación de firma, así que está en el camino de las peticiones. Arreglarlo es subir el SDK de Kinde: es código de auth y requiere decisión.
- [x] **`jspdf` 4.0.0 (crítico).** Inyección de HTML al abrir el PDF en una ventana nueva; la app solo descarga los PDFs, así que no usaba esa ruta. Subido a 4.2.1: el reporte de sucursal, el comparativo y el QR salen idénticos a los de 4.0.0. _Release v1.15.1._
- [ ] **Avisos `high` en SDKs de servidor:** `stripe>qs`, `cloudinary>lodash`, `@supabase/realtime-js>ws`, `square>axios/form-data`, `next>postcss`. Revisar cuáles son alcanzables. `nanoid` 5.1.5 tiene avisos pero no es explotable aquí: solo se llama con longitud fija (`src/lib/invitations/invitation-token.ts:107`, `src/lib/setup/setup-token.ts:23`).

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
    - [ ] Menores: no se aplica el límite de staff del plan, desactivar a alguien no le quita el acceso, no se puede cancelar una invitación, las invitaciones expiradas siguen como "pendientes" y los nombres de rol en el correo no coinciden con la app. _En el PR de P0: las invitaciones expiradas ya se marcan como expiradas y los roles del correo coinciden con la app. El resto queda en "Decisiones pendientes"._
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

**Tanda 7 (no requería decisión):** mergeada el 10/Dic a `development` (#281, #280, #282); falta el release a `main`. Lo que salió de su revisión:
- [ ] Tests unitarios faltantes en #280: cerrar el modal sin cambiar el nombre, Escape con una petición en curso y el texto del botón "Desactivar" después de un error.
- [ ] `useCurrentLocation` vuelve a pedir `/api/locations` cada vez que cambia la sucursal, porque `fetchLocations` depende de `currentLocation` (`src/hooks/useCurrentLocation.ts:107`). Una petición de más; no rompe nada.
- [ ] Tests sensibles a carga que pueden fallar en CI con la máquina ocupada: `__tests__/unit/lib/auth.test.ts:234` (menos de 1 ms), `__tests__/unit/api/reports/location.test.ts:386-404` (1,000 iteraciones en menos de 10 ms) y `__tests__/unit/performance/performance.test.ts` (50-200 ms).
- [ ] El pre-commit reescribe `.env.local` con URLs de localhost (`scripts/env-config.mjs localhost`) en cada commit. En los worktrees no importa porque está en `.gitignore`, pero sorprende.

**Requiere decisión (💳 cobro/permisos, 🗄 esquema):**
- [ ] 💳 Cambiar de plan cancela la suscripción antes de cobrar la nueva.
- [ ] 💳 Los eventos de una suscripción vieja pisan a la actual.
- [ ] 💳 "Suscribirse Ahora" siempre cobra Profesional.
- [ ] 💳 No hay periodo de gracia para PAST_DUE.
- [ ] 💳 Promociones aplicadas dos veces, y 30 días extra al volver a suscribirse.
- [ ] 💳 El acceso solo se valida en algunas rutas, las API keys siguen después de vencer y no hay permisos por rol en las rutas clínicas.
- [ ] 🗄 `Staff.email` es único entre clínicas, y eso impide el alta de algunas personas.
- [ ] **Reserva pública: hoy nadie en la clínica se entera de las solicitudes.** La propuesta es mandarle un correo al dueño y a los admins con el resumen y un link al dashboard, más un contador de pendientes en el dashboard. Los contactos que da quien reserva ya se guardan en `reviewNotes`.
- [ ] **6 clínicas tienen el slug terminado en guion** (por ejemplo `kvet-`), por un nombre con espacio al final. Ya no pasa en altas nuevas. Corregirlas rompería los links que ya hayan compartido: decidir si se avisa y se cambia.
- [ ] El correo de "trial vencido" llega 6 días tarde (una columna nueva o leer el EmailLog).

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
  - Quitar el acceso al desactivar a alguien.
  - Una ruta y una pantalla para cancelar invitaciones.
  - Revisar `isTenantOwner`, que hoy toma al `User` más antiguo como dueño.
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
