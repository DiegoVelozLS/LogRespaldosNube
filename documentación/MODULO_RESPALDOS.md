# Módulo de Respaldos (Nube, FTP/Blob y Tareas Programadas)

El área de **Respaldos** agrupa dos bloques funcionales: la visibilidad y descarga directa de respaldos automáticos en la nube/FTP (con auditoría de consumo) y el registro/seguimiento tradicional de tareas programadas.

---

## 1. Ubicación y acceso

- **Menú lateral:** sección *Respaldos*.

| Opción del menú | ADMIN | TECH | SOPORTE | Control de visibilidad |
|---|:--:|:--:|:--:|---|
| **Respaldos Clientes** (`ftp-explorer`) | Sí | Sí | Sí | Siempre visible |
| **Logs de respaldos** (`backup-logs`) | Sí | Sí | Sí | Siempre visible |
| **Sincronización y Limpieza** (`sync-clean-logs`) | Sí | Sí | Sí | Siempre visible |
| **Panel Respaldos** (`backups`) | Sí | Sí | No | Configurable en `system_settings` (`module_backups_panel`) |
| **Registrar** (`register`) | Sí | Sí | No | Configurable en `system_settings` (`module_backups_register`) |
| **Reportes** (`reports`) | Sí | Sí | No | Configurable en `system_settings` (`module_backups_reports`) |

> La auditoría de descargas (`BackupDownloadAudit`) se consulta dentro del **Panel de Administración** (solo `ADMIN`).

---

## 2. Submódulos y archivos

### A. Respaldos Clientes (Explorador FTP y Auditoría de Descargas)

Permite navegar en tiempo real por los directorios del servidor FTP (ruta raíz por defecto `/LSOFT`), buscar archivos y descargar respaldos directamente desde la intranet.

- **Archivos:**
  - `components/BackupFtpExplorer.tsx`
  - `services/backupFtpExplorerService.ts`
  - `components/BackupDownloadAudit.tsx`
  - `services/backupDownloadAuditService.ts`
  - `sql/create_backup_download_audit.sql`
- **Auditoría de Egress (`backup_download_audit`):**
  - Cada descarga completada registra usuario, rol, nombre/ruta de archivo, tamaño en bytes, servidor y fecha.
  - En el Panel de Administración (`download-audit`), se muestran estadísticas de consumo diario y mensual (en GB), estimación de costo de salida en Azure, top usuarios/servidores, tendencia diaria y opción para eliminar registros de auditoría.

### B. Logs de Respaldos Automáticos

Interpreta los archivos `Backup_<servidor>_YYYYMMDD.log` almacenados en el servidor FTP y muestra por ejecución y por base de datos el estado de cada etapa (`backup`, `zip`, `ftp`), duración, búsqueda inteligente y vista detallada del log.

- **Archivos:**
  - `components/BackupFtpLogs.tsx`
  - `services/backupFtpLogService.ts`

### C. Sincronización Azure (AzCopy) y Limpieza FTPS

Supervisa dos procesos automáticos a partir de sus logs en el servidor FTP (`FTP_SYNC_LOGS_PATH`, por defecto `/LSOFT/Logs`):

1. **Sincronización Azure Blob (AzCopy):** parsea archivos `respaldo_log_*.txt` o `log.txt`, mostrando estado (`completed`, `completed_with_errors`, `failed`, `in_progress`), duración, archivos escaneados, transferencias completadas/fallidas, eliminaciones en destino, bytes transferidos y detalle archivo por archivo (`read-azcopy-files`).
2. **Limpieza programada FTPS:** parsea archivos `limpieza_lsoft_*.log`, distinguiendo modo simulación (`dry run`) vs. borrado real, políticas de retención (`txt`, `normal`, `general`, `formatos`), espacio a liberar en MB y listado de archivos candidatos o eliminados por empresa.

- **Archivos:**
  - `components/SyncCleanLogs.tsx`
  - `services/syncCleanLogService.ts`

### D. Edge Function unificada (`backup-ftp-logs`)

Toda la comunicación con el servidor FTP pasa por la Edge Function `supabase/functions/backup-ftp-logs/index.ts`, que valida el JWT de Supabase y el rol del usuario (`ADMIN`, `TECH`, `SOPORTE`). Soporta las siguientes acciones vía `body.action`:

- Exploración y descarga de archivos (`explore`, `download`).
- Listado y lectura de logs de respaldos (`Backup_*.log`).
- Listado y lectura de logs de sincronización/limpieza (`sync-clean-logs`, `read-sync-clean-log`, `read-azcopy-files`).

**Secretos requeridos en Supabase para esta Edge Function:**
- `FTP_HOST`, `FTP_PORT` (defecto `21`), `FTP_USER`, `FTP_PASSWORD`
- `FTP_LOGS_PATH` (defecto `/LSOFT`)
- `FTP_SYNC_LOGS_PATH` (defecto `/LSOFT/Logs`)
- `SUPABASE_URL`, `SUPABASE_ANON_KEY` (provistos por Supabase)

### E. Tareas Programadas, Registro Manual y Reporte Mensual

Control manual de respaldos diarios, semanales o personalizados (`DATABASE`, `FTP`, `EXTERNAL_DISK`, `CLOUD`, `DELETE_BACKUP`):

- **Archivos:**
  - `components/Dashboard.tsx` (Panel de tareas del día y alertas pendientes)
  - `components/BackupRegistration.tsx` (Registro de estado: `COMPLETED`, `WARNING`, `FAILED`, notas)
  - `components/MonthlyReport.tsx` (Reporte mensual histórico)
  - `services/supabaseDataService.ts`
  - `services/systemSettingsService.ts`
- **Conservación de histórico:** la migración `sql/keep_backup_logs_on_schedule_delete.sql` garantiza que al eliminar una programación (`backup_schedules`), sus registros históricos en `backup_logs` se conserven intactos para los reportes.
- **Visibilidad configurable:** desde Administración, un `ADMIN` puede mostrar u ocultar independientemente *Panel Respaldos*, *Registrar* y *Reportes* mediante `system_settings`.

---

## 3. Instalación en una base de datos nueva

1. Ejecutar `sql/supabase-clean.sql` (tablas base `users`, `backup_schedules`, `backup_logs`).
2. Ejecutar `sql/keep_backup_logs_on_schedule_delete.sql` (preservación de histórico).
3. Ejecutar `sql/create_backup_download_audit.sql` (auditoría de descargas).
4. Ejecutar `sql/create_system_settings_table.sql` (visibilidad de módulos).
5. Configurar los secretos FTP y desplegar la Edge Function:
   ```bash
   npx supabase secrets set FTP_HOST="..." FTP_USER="..." FTP_PASSWORD="..." FTP_PORT="21" FTP_LOGS_PATH="/LSOFT" FTP_SYNC_LOGS_PATH="/LSOFT/Logs"
   npx supabase functions deploy backup-ftp-logs
   ```
