LANDINGV8 — RECOVERYADVISORY

Vista local
Abre index.html para revisar el diseño o ejecuta node server.mjs con Node 24
y abre http://localhost:8080. El frontend usa HTML, CSS y JavaScript sin
dependencias de ejecución ni compilación.

Formulario
Copia .env.example a .env y ejecuta node --env-file=.env server.mjs.
Configura CRM_BACKEND_URL con la URL base del CRM y CRM_LANDING_API_KEY
con una clave privada de al menos 32 caracteres, igual en la landing y crm-api.
El formulario usa Country.is para detectar el país por IP y sugerir el
prefijo de WhatsApp. Si falla la detección, el prefijo queda sin seleccionar.
El prefijo se puede ajustar y determina la moneda de los rangos y el país de
residencia que se envía al CRM. Cada tramo muestra el importe en MXN (+52),
ARS (+54) o PYG (+595), con una referencia corta en USD al lado. Se usan las
cotizaciones de USD y PYG publicadas por el BCRA para calcular los tramos
en Argentina y Paraguay. ARS_PER_USD y PYG_PER_USD permiten fijar una
cotización por país. El tiempo admite 1, 3 o 6 meses.
El consentimiento es obligatorio.
El correo electrónico es opcional y, si se proporciona, se guarda en el CRM.

Los cuatro tramos se envían a POST /api/v1/leads/landingv8. El CRM guarda las
solicitudes en Retenciones (área 1), campaña 27 y estado inicial 38, con una
nota que indica la moneda, el tramo y el tiempo. El tramo de menos de 13k USD
queda sin clasificación comercial. Los otros tramos se clasifican como Hueso
(13k–28k), Carne (28k–50k) o Súper carne (más de 50k). La pantalla de
confirmación se muestra después del guardado para los cuatro tramos. Los
registros aparecen en Leads Metrics según los permisos del CRM.
El CRM utiliza el índice único de landingRequestId para evitar registros duplicados
al reintentar. Durante 30 minutos, el último envío conserva su ID si se reenvía
el mismo formulario en la misma pestaña, incluso tras recargar. Solo se guarda
una huella del formulario junto al ID y su estado, no los campos del formulario.
Esto no deduplica por teléfono entre sesiones o dispositivos.

Railway
Configura el servicio con el Dockerfile de la raíz y /railway.json. Declara
CRM_BACKEND_URL y CRM_LANDING_API_KEY en las variables del servicio.
Despliega primero la versión de crm-api que acepta los cuatro tramos de
Landing V8, los campos lossBand e incidentMonths y el correo opcional.

Atribución de Meta Ads en Marketing
Configura los parámetros de URL del anuncio con
campaign_name={{campaign.name}}&adset_name={{adset.name}}&ad_name={{ad.name}}.
La landing envía los nombres disponibles al CRM al registrar el formulario.
Prueba desde una URL con esos parámetros y revisa Métricas > Exportar Excel
con el rol Marketing.

Meta Pixel y API de conversiones
El píxel 1101059396141011 registra PageView al cargar. El navegador registra
CompleteRegistration una vez por solicitud confirmada por el CRM en los
tramos de 13k USD en adelante, incluso si se reenvía con el mismo ID. Para el
tramo inferior, Meta solo recibe el PageView inicial. CAPI conserva el
identificador landingv8-lead-<requestId> para sus reintentos. El píxel envía
CompleteRegistration sin un ID compartido con CAPI.

Define META_CAPI_ACCESS_TOKEN como secreto en el servicio de esta landing en
Railway. El servidor de la landing envía CompleteRegistration a Meta para los
mismos tramos después de recibir la confirmación del CRM. Incluye los datos
de coincidencia disponibles, igual que InitiateCheckout y Purchase. Los errores
transitorios se reintentan una vez y se registran sin credenciales ni datos del
visitante.

Primer depósito
El CRM registra landingName al recibir la solicitud. Cuando se registra el
primer depósito positivo de un lead de Landing V8, el CRM envía Purchase al
píxel 1101059396141011 con el importe, la moneda, la fecha y los datos de
coincidencia disponibles.

Antes de desplegar crm-api, aplica database/sql/20261130_landing_v8_purchase.sql
para crear la columna y registrar el origen de las solicitudes anteriores de V8.
Aplica también database/sql/20261130_landing_meta_attribution.sql y despliega
crm-api antes de publicar la landing con el nuevo campo.
Guarda META_CAPI_ACCESS_TOKEN como secreto del servicio crm-api. Para verificar
el envío en Probar eventos de Meta, configura
temporalmente META_CAPI_TEST_EVENT_CODE en un entorno de prueba.

Inicio de pago
El CRM envía InitiateCheckout cuando cambia a Potencial (estado 41) un lead
de Landing V8 en Retenciones (área 1). Se registra un evento por solicitud y
se reintenta el mismo identificador si Meta responde con un error transitorio.
Los leads que ya estaban en Potencial pueden generar el evento si salen de ese
estado y vuelven a entrar tras desplegar el CRM.

La landing adjunta el agente de usuario, la IP del visitante cuando Railway
la proporciona y los identificadores fbc y fbp disponibles. Si falta la cookie
_fbc, un fbclid válido de la URL de la landing permite obtener el identificador
de clic. Los tres eventos envían el nombre de pila, el teléfono y el correo
válido disponible tras aplicar SHA-256.

InitiateCheckout reutiliza la cola de Meta y el campo metaAttribution del CRM.
Despliega crm-api antes de publicar la landing con el agente de usuario y la IP.

Recursos
Foto del ZIP: Unsplash, photo-1758518729908-d4220a678d81.
Fuentes y licencias locales en assets/fonts y assets/licenses.
