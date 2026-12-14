# Mis Finanzas 💚

App personal para controlar gastos y finanzas, hecha como **PWA** (web app instalable) para iPhone y publicada en GitHub Pages.
Sin paso de compilación: HTML, CSS y JavaScript puro. Funciona sin conexión y se sincroniza entre dispositivos con tu cuenta (Supabase).

## Secciones

| Sección | Qué hace |
|---|---|
| **Resumen** | Ingreso del mes, disponible, salud financiera (0‑100), presupuesto por apartado, próximos pagos, lista "por comprar" y estadísticas (6 meses, distribución, categorías). |
| **Meses** | Compras a meses **sin intereses (MSI)** o **con intereses**: foto, tarjeta, precio, mensualidad (se calcula sola), fecha de pago, barra de avance, calendario de pagos, avisos de pago próximo/vencido. |
| **Productos** | Inventario de despensa, higiene, limpieza, insumos…: existencia (− / +), historial de precios con gráfica, último precio, frecuencia de compra y próxima compra estimada. **Compra rápida** tipo ticket con autocompletado. |
| **Servicios** | Gas, luz, agua, internet…: último pago, monto, frecuencia (se aprende sola del historial), próxima fecha estimada y ciclo visual. |
| **Metas** | Cosas que quieres comprar: precio, abonos/retiros, avance y cuánto ahorrar al mes para la fecha meta. |
| **Ajustes** (⚙️ en Resumen) | Tarjetas de crédito, días de anticipación de avisos, notificaciones, exportar pagos al Calendario (.ics), respaldo/restauración (JSON con fotos). |

## Publicar en GitHub Pages

1. Crea un repositorio en GitHub (por ejemplo `mis-finanzas`).
2. Sube el contenido de esta carpeta (o con git):
   ```powershell
   git init
   git add .
   git commit -m "Primera versión de Mis Finanzas"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/mis-finanzas.git
   git push -u origin main
   ```
3. En GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `(root)`** → Save.
4. En 1‑2 minutos estará en `https://TU_USUARIO.github.io/mis-finanzas/`.

## Instalar en el iPhone

1. Abre la URL en **Safari**.
2. Toca **Compartir** → **Agregar a pantalla de inicio**.
3. Ábrela desde el ícono: pantalla completa y sin conexión.

## Cuenta y sincronización

- Inicias sesión con correo y contraseña; tus datos se ven igual en el iPhone y en la PC.
- La app guarda todo primero en el dispositivo (funciona sin internet) y sincroniza sola al haber conexión (al abrirla, al volver a ella y cada minuto). **Ajustes → Cuenta** muestra el estado y permite sincronizar, cambiar contraseña o cerrar sesión.
- Backend: [Supabase](https://supabase.com) (plan gratuito). Base de datos en `supabase/schema.sql` (tabla `items` + carpeta privada de fotos). Las reglas RLS hacen que cada cuenta solo vea lo suyo.
- `js/config.js` tiene la URL y la *publishable key* (es pública a propósito; nunca pongas aquí la *secret key*). Si se dejan vacías, la app funciona solo en el dispositivo.
- **Registro cerrado**: en Supabase → Authentication → Sign In / Providers, "Allow new users to sign up" está apagado y `ALLOW_SIGNUP = false` oculta el botón. Para agregar a alguien: enciéndelo, pon `true`, que se registre y vuelve a cerrarlo.
- Al cerrar sesión se borran los datos de ese dispositivo (siguen en la nube).
- Aun así, puedes descargar un respaldo en **Ajustes → Exportar** (JSON con fotos).

## Fotos

Cada foto pasa por el editor (`js/imageeditor.js`) para que todas se vean iguales: 4:3, 1200×900, JPEG.
- **Natural**: encuadre automático y tono equilibrado. **Original**: solo recorte.
- **Sin fondo**: deja solo el objeto sobre un fondo de la app (claro, oscuro o verde).
  - Fotos de catálogo con fondo liso: se detecta y se quita al instante.
  - Fotos normales: IA en el dispositivo (`js/bgremove.js`, modelo RMBG‑1.4 vía transformers.js, descarga única de ~44 MB). Uso personal/no comercial según su licencia.
  - Imágenes ya recortadas ("Copiar sujeto" en Fotos → **Pegar**) se usan directo.

## Robot de precios

Busca tus productos en tiendas en línea y guarda sus precios en tu cuenta. El comparador (Productos → ⚖️ Comparar precios) los usa solos, y si una tienda baja un precio 15 % o más avisa con 🔥 (y con notificación al abrir la app, si están activadas).

| Tiendas | Quién las revisa | Cuándo |
|---|---|---|
| Chedraui, Costco, Amazon | GitHub Actions (`.github/workflows/robot-precios.yml`) | 4 veces al día |
| Walmart, Bodega Aurrera | Tu PC (bloquean a la nube) | 9:00 y 19:00, o al prender la PC |

- **Mismo producto**: se vincula solo si coinciden marca y tamaño. Si no está seguro queda **Por confirmar**: en el detalle del producto tocas la tienda y eliges "Es este", "Similar" o "No lo vende".
- **Similar**: con marcas propias (p. ej. de Tiendas 3B) busca otra marca del mismo tipo y tamaño parecido y ajusta su precio a tu tamaño. Necesita el **Contenido** del producto (850 ml, 4 kg…).
- En **Editar producto** puedes apagar "Vigilar precio en línea" o cambiar "Buscar como".

Configuración (una sola vez):
1. Supabase → SQL Editor: ejecutar `supabase/robot.sql` (crea la colección `offers` y las funciones del robot).
2. La llave del robot está en `robot/.env` (no se sube a GitHub). Cópiala en GitHub → Settings → Secrets and variables → Actions → **New repository secret** con el nombre `ROBOT_TOKEN`.
3. En la PC: `powershell -ExecutionPolicy Bypass -File robot\instalar-tarea-pc.ps1` (necesita Node.js). Registro en `robot/robot-pc.log`.

Prueba manual: `node robot/robot.mjs --stores walmart --dry` (muestra lo que encuentra sin guardar).
Leer precios de tiendas así es para uso personal; si la app se abre a más personas hay que buscar fuentes oficiales.

## Avisos de pago

- Dentro de la app: alertas en Meses, número rojo en la pestaña y en el ícono, notificación al abrirla (si la activas).
- iOS no permite que una web app programe notificaciones sin un servidor; por eso existe **Ajustes → Exportar a Calendario**, que agrega tus mensualidades al Calendario del iPhone con alarmas (avisa aunque no abras la app). Repite la exportación cuando agregues compras nuevas.

## Actualizar la app

Cuando cambies cualquier archivo, sube la versión en `sw.js` (`const VERSION = 'v1.0.1'`) y en `js/views/ajustes.js` (`APP_VERSION`). Al abrir la app en el iPhone se descargará la nueva versión sola.

## Estructura

```
index.html            Página principal
manifest.webmanifest  Datos de instalación (nombre, íconos)
sw.js                 Service worker (sin conexión y actualizaciones)
css/styles.css        Estilos (modo claro/oscuro estilo iOS)
js/app.js             Navegación y arranque
js/store.js           Datos y guardado (IndexedDB), respaldo, datos de ejemplo
js/config.js          Conexión a Supabase y registro abierto/cerrado
js/sync.js            Cuenta (inicio de sesión) y sincronización con la nube
js/imageeditor.js     Editor de fotos (encuadre, tono, sin fondo)
js/bgremove.js        Quitar fondo con IA en el dispositivo
supabase/schema.sql   Tablas y reglas de seguridad de la base de datos
supabase/robot.sql    Colección de precios en línea y funciones del robot
supabase/gustos.sql   Permite la colección "gustos" (ejecutar una vez, v1.7)
js/prices.js          Comparador: precios por tienda, canasta, ofertas
robot/                Robot de precios (Node.js, sin dependencias) y tarea de Windows
js/cards.js           Diseños de tarjetas (se reconocen por el nombre)
js/calc.js            Cálculos: mensualidades, frecuencias, presupuesto, salud financiera
js/ui.js, charts.js   Componentes y gráficas
js/views/*.js         Cada sección de la app
icons/                Íconos de la app
```
