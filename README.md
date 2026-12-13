# Mis Finanzas 💚

App personal para controlar gastos y finanzas, hecha como **PWA** (web app instalable) para iPhone y publicada en GitHub Pages.
No necesita servidor ni librerías: HTML, CSS y JavaScript puro. Funciona sin conexión.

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

## Datos y respaldo

- Todo se guarda **solo en tu iPhone** (IndexedDB). Nada se sube a internet.
- Haz respaldos en **Ajustes → Exportar** y guárdalos en Archivos/iCloud Drive. Para restaurar: **Importar**.
- Si borras la app de la pantalla de inicio, iOS borra sus datos: exporta antes.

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
js/calc.js            Cálculos: mensualidades, frecuencias, presupuesto, salud financiera
js/ui.js, charts.js   Componentes y gráficas
js/views/*.js         Cada sección de la app
icons/                Íconos de la app
```
