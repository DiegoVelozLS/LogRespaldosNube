# Módulo Estado de Servidores

Módulo de la Intranet Listosoft para centralizar, auditar y dar seguimiento a la salud semanal de los servidores Windows mediante los reportes JSON generados por el script `Reporte-Semanal-Servidor.ps1`.

---

## 1. Ubicación y acceso

- **Menú lateral:** sección *Intranet*, opción **Estado de Servidores**.

| Acción | ADMIN | TECH | SOPORTE |
|---|:--:|:--:|:--:|
| Ver dashboard de servidores y métricas | Sí | Sí | Sí |
| Inspeccionar historial y auditoría completa del reporte | Sí | Sí | Sí |
| Subir reportes `.json` manualmente | Sí | No | No |
| Editar notas, estado activo y umbrales de alerta | Sí | No | No |
| Eliminar un reporte o un servidor completo | Sí | No | No |

---

## 2. Archivos que componen el módulo

| Archivo | Responsabilidad |
|---|---|
| `components/ServerMonitoring.tsx` | Dashboard de tarjetas con filtros (`ALL`, `ALERTS`, `OK`, `STALE`), subida múltiple de archivos JSON, vista de auditoría por pestañas (`general`, `security`, `events`, `services`, `network`), configuración de umbrales y eliminación de servidores/reportes para administradores. |
| `services/serverMonitorService.ts` | Lectura tolerante a codificación (UTF-8 con/sin BOM y UTF-16 de PowerShell), normalización de arreglos, reglas de alerta, consultas a Supabase y administración de umbrales en `system_settings`. |
| `sql/create_server_monitoring_tables.sql` | Tablas `monitored_servers` y `server_reports`, funciones auxiliares de parseo PowerShell, trigger de recálculo automático, RPC `process_server_report`, políticas RLS y siembra de umbrales iniciales. |
| `App.tsx` | Registro de la pestaña `server-monitoring` y montaje condicional según rol. |

---

## 3. Arquitectura de datos y carga de reportes

El almacenamiento se divide en dos tablas complementarias:

1. **`monitored_servers`** — Una fila por servidor (índice único case-insensitive por `LOWER(server_name)`). Guarda el inventario de hardware/SO y la **foto actual** derivada del último reporte para que el dashboard cargue sin descargar los JSON completos.
2. **`server_reports`** — Historial completo de reportes por servidor. Almacena las métricas agregadas en columnas indexadas y el JSON íntegro normalizado en `data` (`JSONB`). La restricción `uq_server_reports_server_generated` evita duplicados para el mismo `(server_id, generated_at)`.

### Flujo de ingesta (`process_server_report`)

Toda carga —manual desde la intranet (`MANUAL`), o futura integración automatizada (`FTP` / `API` con `service_role`)— pasa por el RPC `process_server_report(p_data, p_source, p_file_name)`:

- Valida permisos (`ADMIN` o `service_role`) y estructura mínima (`metadata.servidor`, `metadata.generado`, `sistema`, `rendimiento`).
- Normaliza particularidades de `ConvertTo-Json` de Windows PowerShell 5.1:
  - Listas de 1 elemento serializadas como objeto → arreglos JSON (`_smon_arr`).
  - Fechas en formato `/Date(ms)/` o `{ value, DateTime }` → `TIMESTAMPTZ` (`_smon_ts`).
  - Números con coma decimal o texto → `NUMERIC` (`_smon_num`).
  - Selección de la primera IPv4 válida de `red[]`, ignorando `169.254.*` (APIPA) y `127.*` (loopback).
- Crea el servidor automáticamente si es nuevo y evita duplicados retornando `status: "inserted"` o `"duplicate"`.
- El trigger `trg_server_reports_refresh` (AFTER INSERT OR DELETE) recalcula la foto en `monitored_servers` siempre con el reporte de `generated_at` más reciente. Subir un reporte antiguo no sobrescribe el estado actual, y borrar el reporte más reciente restaura automáticamente el anterior.

---

## 4. Contrato del reporte JSON

El archivo generado por `Reporte-Semanal-Servidor.ps1` incluye las siguientes secciones principales:

- `metadata`: `servidor`, `generado`, `periodoDesde`, `periodoHasta`, `dias`, `version`.
- `resumen`: `estadoGeneral` (`OK` / `CON_ALERTAS`), `totalAlertas`, `alertas[]`.
- `sistema`: `dominio`, `sistemaOperativo`, `version`, `fabricante`, `modelo`, `procesador`, `nucleosLogicos`, `ramTotalGB`, `ultimoReinicio`, `uptimeDias`, `uptimeTexto`.
- `rendimiento`: `cpuUsoActualPct`, `ramUsadaPct`, `ramLibreGB`, `ramTotalGB`.
- `discos[]`: `unidad`, `etiqueta`, `totalGB`, `libreGB`, `libresPct`, `estado`.
- `serviciosDetenidos[]`: servicios automáticos caídos (`nombre`, `nombreMostrado`, `estado`, `cuenta`).
- `erroresLogSistema[]` y `erroresLogAplicacion[]`: agrupación por `eventoId`, `origen`, `cantidad`, `ultimo`, `mensaje`.
- `iniciosSesionFallidos[]`: `usuario`, `ipOrigen`, `intentos` (el módulo extrae y ordena las IPs atacantes descartando `127.*` y `::1`).
- `actualizacionesInstaladas[]`: parches KB instalados, autor y fecha.
- `reinicioPendiente`: booleano reportado por Windows.
- `topProcesosCpu[]` y `topProcesosRam[]`: procesos de mayor consumo.
- `red[]`: interfaces con `ipv4[]`, `gateway[]` y `dns[]`.
- `backup[]`: registros locales de respaldo del servidor.

---

## 5. Umbrales de alerta

Los umbrales se almacenan en la tabla `system_settings` bajo la clave `server_monitoring_thresholds` y son editables por administradores desde la propia interfaz:

| Parámetro | Valor por defecto | Efecto |
|---|:--:|---|
| `uptime_warning_days` | `60` días | Marca el servidor como candidato a reinicio junto con `reinicioPendiente`. |
| `disk_min_free_pct` | `15` % | Marca en rojo cualquier disco cuyo espacio libre esté por debajo del umbral. |
| `stale_report_days` | `8` días | Marca el servidor como **sin reporte reciente** (`STALE`). |

---

## 6. Instalación en una base de datos nueva

1. Asegurarse de haber ejecutado previamente `sql/create_system_settings_table.sql`.
2. Ejecutar en el SQL Editor de Supabase:
   - `sql/create_server_monitoring_tables.sql`

El script es idempotente (`IF NOT EXISTS` / `CREATE OR REPLACE`).
