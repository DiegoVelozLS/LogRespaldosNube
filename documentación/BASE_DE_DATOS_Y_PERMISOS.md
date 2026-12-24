# Base de Datos, Roles (RBAC) y Variables de Entorno

Referencia transversal de seguridad, permisos, esquema SQL, Edge Functions y configuración de despliegue de la Intranet Listosoft.

---

## 1. Roles y matriz de permisos (RBAC)

El sistema maneja tres roles definidos en `types.ts` (`UserRole`) y reflejados en `public.users.role` y las políticas RLS de Supabase:

- **`ADMIN`** (Administrador): control total de la intranet, administración de usuarios, configuración global, auditorías y acciones destructivas.
- **`TECH`** (Técnico): operación técnica completa en respaldos, VPN, estado de servidores (solo lectura) y bóvedas asignadas; sin acceso al panel de Administración.
- **`SOPORTE`** (Soporte): consulta operativa de intranet, documentos, VPN (sin borrar ni administrar túneles), estado de servidores (solo lectura), respaldos de clientes/logs y bóvedas asignadas.

| Módulo / Capacidad | ADMIN | TECH | SOPORTE |
|---|:--:|:--:|:--:|
| Inicio, Favoritos, Perfil | Sí | Sí | Sí |
| Anuncios (ver, crear, editar) | Sí | Sí | Sí |
| Anuncios (eliminar) | Sí | No | No |
| Documentos (Google Drive) | Sí | Sí | Sí |
| Directorio de Empleados | Sí | Sí | Sí |
| Gestor de Claves (con PIN diario) | Sí (todo) | Según política de mini-bóveda | Según política de mini-bóveda |
| Gestor de Claves (eliminar / configurar mini-bóvedas / auditoría / reset PIN) | Sí | No | No |
| Gestión VPN (ver, crear empresas/peers, descargar `.conf`) | Sí | Sí | Sí |
| Gestión VPN (eliminar empresas/peers) | Sí | Sí | No |
| Gestión VPN (ver parámetros servidor, gestionar servidores y túneles) | Sí | No | No |
| Estado de Servidores (ver dashboard, historial y auditoría) | Sí | Sí | Sí |
| Estado de Servidores (subir JSON, editar notas/umbrales, eliminar) | Sí | No | No |
| Respaldos Clientes (explorar y descargar FTP) | Sí | Sí | Sí |
| Logs de Respaldos y Sincronización/Limpieza | Sí | Sí | Sí |
| Panel Respaldos, Registrar y Reportes (tareas programadas) | Sí* | Sí* | No |
| Panel de Administración (usuarios, auditorías, configuraciones) | Sí | No | No |

*\* Sujetos a los flags globales en `system_settings` (`module_backups_panel`, `module_backups_register`, `module_backups_reports`).*

---

## 2. Variables de entorno y secretos

### A. Frontend (`.env.local` / Vercel / Vite)

| Variable | Obligatoria | Uso |
|---|:--:|---|
| `VITE_SUPABASE_URL` | Sí | URL del proyecto Supabase (`services/supabaseClient.ts`). |
| `VITE_SUPABASE_ANON_KEY` | Sí | Clave pública anónima de Supabase. |
| `VITE_GOOGLE_API_KEY` | Sí (para Documentos) | API Key de Google Drive v3 (`services/googleDriveService.ts`). |
| `VITE_GOOGLE_DRIVE_FOLDER_ID` | Sí (para Documentos) | ID de la carpeta raíz corporativa en Google Drive. |

### B. Endpoints Serverless (`api/vpn-agent.ts` y `api/vpn-provision.ts`)

| Variable | Obligatoria | Uso |
|---|:--:|---|
| `SUPABASE_URL` (fallback `VITE_SUPABASE_URL`) | Sí | Conexión al proyecto Supabase desde Node.js/Vercel. |
| `SUPABASE_SERVICE_ROLE_KEY` (fallback `SUPABASE_ANON_KEY`) | Recomendada | Ejecución de RPCs del agente VPN y canje de tokens de aprovisionamiento. |

### C. Edge Function `backup-ftp-logs` (Supabase Secrets)

| Variable | Obligatoria | Valor por defecto | Uso |
|---|:--:|---|---|
| `FTP_HOST` | Sí | — | Host o IP del servidor FTP/FTPS. |
| `FTP_PORT` | No | `21` | Puerto FTP. |
| `FTP_USER` | Sí | — | Usuario FTP. |
| `FTP_PASSWORD` | Sí | — | Contraseña FTP. |
| `FTP_LOGS_PATH` | No | `/LSOFT` | Ruta base de respaldos y logs `Backup_*.log`. |
| `FTP_SYNC_LOGS_PATH` | No | `/LSOFT/Logs` | Ruta de logs de AzCopy y limpieza FTPS. |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | Automáticas | — | Inyectadas por Supabase para validar JWT y rol del usuario. |

### D. Edge Function `send-announcement-email` (Supabase Secrets)

| Variable | Obligatoria | Valor por defecto | Uso |
|---|:--:|---|---|
| `RESEND_API_KEY` | Sí | — | API Key de Resend para envío de correos. |
| `INTRANET_URL` | No | `https://intranet.listosoft.com` | URL usada en los enlaces del correo. |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Automáticas | — | Consulta de correos de usuarios destinatarios. |

---

## 3. Guía de scripts SQL (`sql/`)

La carpeta `sql/` contiene **49 archivos** acumulados a lo largo de la evolución del proyecto. Para levantar una base de datos nueva se recomienda ejecutar los scripts **estructurales** en el siguiente orden y omitir los parches históricos de la antigua Bóveda SQL.

### Orden recomendado para una instalación limpia

1. **Núcleo de usuarios, roles y respaldos programados**
   - `sql/supabase-clean.sql`
   - `sql/rbac_setup.sql`
   - `sql/fix_users_role_constraint.sql`
   - `sql/fix_google_login.sql`
   - `sql/add_delete_backup_type.sql`
   - `sql/keep_backup_logs_on_schedule_delete.sql`
2. **Configuración global del sistema**
   - `sql/create_system_settings_table.sql`
3. **Intranet (anuncios, empleados, clientes, favoritos)**
   - `sql/create_announcements_table.sql`
   - `sql/add_deadline_to_announcements.sql`
   - `sql/fix_announcement_permissions.sql`
   - `sql/add_announcement_images.sql` *(columna `cover_image_url` y bucket público `announcement-images` con RLS en Storage)*
   - `sql/create_employees_table.sql`
   - `sql/fix_employees_rls.sql`
   - `sql/fix_employee_delete_policy.sql`
   - `sql/fix_employee_rls_tech_soporte.sql`
   - `sql/create_clients_table.sql` *(opcional, menú oculto)*
   - `sql/create_client_contacts_table.sql` *(opcional)*
   - `sql/create_favorites_table.sql`
4. **Gestor de Claves (Bóveda multi-categoría)**
   - `sql/setup_vault_pin.sql`
   - `sql/migrate_to_vault_manager.sql`
   - `sql/fix_vault_rls_policies.sql`
   - `sql/repair_vault_access_and_encryption.sql`
   - `sql/create_get_audit_logs_rpc.sql`
   - `sql/admin_reset_user_vault_pin.sql`
5. **Gestión VPN (multi-servidor y automatización)**
   - `sql/create_vpn_management_tables.sql`
   - `sql/add_private_key_to_vpn_peers.sql`
   - `sql/add_vpn_tunnels.sql`
   - `sql/add_vpn_servers.sql`
   - `sql/add_vpn_automation.sql`
6. **Auditoría de descargas de respaldos**
   - `sql/create_backup_download_audit.sql`
7. **Estado de Servidores**
   - `sql/create_server_monitoring_tables.sql`

### Scripts históricos / diagnóstico (no requeridos en instalaciones nuevas)

- **Antigua Bóveda SQL (reemplazada por `migrate_to_vault_manager.sql`):** `create_client_sql_credentials_secure.sql`, `migrate_sql_vault_independent_company.sql`, `fix_sql_vault_no_2fa.sql`, `fix_upsert_credential_id.sql`, `add_owner_company_to_sql_vault.sql`, `fix_sql_vault_audit_logs.sql`, `fix_sql_vault_all_actions.sql`, `backup_legacy_vault_data.sql`, `phase_5_cleanup.sql`, `verify_vault_migration.sql`.
- **Parches tempranos / diagnóstico:** `fix_access_and_delete.sql`, `fix_password_update.sql`, `fix_user_update.sql`, `update_permissions.sql`, `cleanup_unused_tables.sql`, `fix_deletion_error.sql`, `create_servers_table.sql`, `debug_audit.sql` y `diagnostic.sql` (en la raíz).

---

## 4. Despliegue de Edge Functions

Desde la raíz del proyecto con Supabase CLI autenticado y enlazado:

```bash
npx supabase functions deploy backup-ftp-logs
npx supabase functions deploy send-announcement-email
```
