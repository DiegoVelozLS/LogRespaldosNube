# Respaldo Automático de Bóvedas a Google Drive

## 1. Descripción General

Este módulo realiza respaldos automáticos y cifrados de **todas las bóvedas y credenciales** almacenadas en el Gestor de Claves, subiéndolos a una carpeta privada dentro de una **Unidad Compartida de Google Workspace**.

* **Frecuencia:** Automática cada **4 días** a las **03:00 AM (UTC-5 / 08:00 UTC)** mediante `pg_cron`.
* **Formato:** Un archivo **`.zip` cifrado con AES-256** (`respaldo_bovedas_YYYY-MM-DD_HH-mm.zip`) que contiene un archivo **Excel (`.xlsx`)** con:
  * Una hoja **`Resumen`** (fecha, total de bóvedas, total de credenciales y desglose por bóveda).
  * **Una hoja (pestaña) por cada bóveda**, incluyendo Título, Usuario, Contraseña, todos los campos dinámicos (`metadata`), Notas, Última Actualización y Última Rotación.
* **Retención automática:** Conserva únicamente las **últimas 4 copias** en Google Drive y elimina/mueve a papelera las copias anteriores.
* **Auditoría y alertas:** Cada ejecución queda registrada en `vault_audit_logs` (`BACKUP_EXPORT_DRIVE` o `BACKUP_EXPORT_DRIVE_FAILED`). Si ocurre un fallo, envía un correo automático de alerta vía **Resend**. Si todo sale bien, opera en silencio.

---

## 2. Arquitectura y Flujo

```text
pg_cron (cada 4 días, 03:00 AM UTC-5)
   │  net.http_post + header x-backup-secret
   ▼
Supabase Edge Function: backup-vault-to-drive
   │  1. Valida x-backup-secret (tiempo constante)
   │  2. Llama RPC segura: export_all_vault_credentials_for_backup() (solo service_role)
   │  3. Descifra contraseñas en memoria usando require_vault_encryption_key()
   │  4. Genera .xlsx en memoria (Resumen + 1 pestaña por bóveda)
   │  5. Cifra .xlsx dentro de un .zip con AES-256 (BACKUP_ZIP_PASSWORD)
   │  6. Autentica con Google Service Account (JWT RS256)
   │  7. Sube el .zip a la Unidad Compartida (supportsAllDrives=true)
   │  8. Aplica rotación: conserva solo las últimas 4 copias
   │  9. Registra evento en vault_audit_logs
   │  (En caso de error: registra fallo y envía alerta por correo vía Resend)
   ▼
Google Drive (Unidad Compartida privada)
```

### Seguridad aplicada
* Las credenciales **nunca se escriben en disco en texto plano**; el Excel y el ZIP se generan completamente en memoria dentro de la Edge Function.
* Las funciones SQL `export_all_vault_credentials_for_backup()` y `log_vault_backup_event()` tienen revocados los permisos para `PUBLIC`, `anon` y `authenticated`; solo `service_role` puede invocarlas.
* El `.zip` usa cifrado **AES-256** (`encryptionStrength: 3`), no el cifrado débil *ZipCrypto*.
* Ningún secreto, llave privada ni contraseña se guarda en el repositorio Git.

---

## 3. Archivos del Proyecto

| Archivo | Función |
| :--- | :--- |
| `sql/setup_vault_drive_backup.sql` | Crea las funciones RPC seguras (`export_all_vault_credentials_for_backup` y `log_vault_backup_event`) y restringe sus permisos a `service_role`. |
| `sql/schedule_vault_drive_backup_cron.sql` | Habilita `pg_cron` / `pg_net` y programa la ejecución automática cada 4 días a las 03:00 AM (UTC-5). |
| `supabase/functions/backup-vault-to-drive/index.ts` | Código fuente de la Edge Function que genera el Excel, cifra el ZIP, sube a Drive, aplica rotación y notifica errores. |

---

## 4. Variables de Entorno (Supabase Secrets)

Se gestionan en **Supabase Dashboard → Edge Functions → Secrets**:

| Secret | Obligatorio | Descripción |
| :--- | :---: | :--- |
| `BACKUP_CRON_SECRET` | Sí | Clave aleatoria que debe enviarse en el header `x-backup-secret` para autorizar la ejecución. Debe coincidir con la configurada en `pg_cron`. |
| `BACKUP_ZIP_PASSWORD` | Sí | Contraseña maestra usada para cifrar el archivo `.zip` (AES-256). **Guardarla en un lugar seguro fuera de Supabase.** |
| `GOOGLE_DRIVE_FOLDER_ID` | Sí | ID de la carpeta destino dentro de la Unidad Compartida de Google Drive. |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Sí | Correo `client_email` de la Service Account (`...@...iam.gserviceaccount.com`), sin comillas. |
| `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` | Sí | Llave privada `private_key` completa del JSON de la Service Account (`-----BEGIN PRIVATE KEY-----...`). |
| `BACKUP_ALERT_EMAIL` | Recomendado | Correo(s) separados por coma que recibirán alerta si falla el respaldo (usa `RESEND_API_KEY`). |
| `BACKUP_RETENTION_COUNT` | No | Número de copias a conservar en Drive (por defecto: `4`). |

---

## 5. Recuperación ante Emergencias (DR)

Si Supabase o la intranet no están disponibles y necesitas acceder a las contraseñas:

1. Entra a tu **Google Drive empresarial** → carpeta privada de respaldos de bóvedas.
2. Descarga el archivo más reciente `respaldo_bovedas_YYYY-MM-DD_HH-mm.zip`.
3. Ábrelo con **7-Zip** o **WinRAR** e ingresa la contraseña `BACKUP_ZIP_PASSWORD`.
   > **Nota:** El descompresor nativo de Windows no siempre soporta archivos ZIP cifrados con **AES-256**; usa siempre **7-Zip** o **WinRAR**.
4. Abre el archivo `.xlsx` contenido dentro. Verás la hoja **Resumen** y una pestaña separada por cada bóveda con todas sus credenciales y campos adicionales.
5. **Importante:** Al terminar la emergencia, elimina la copia descomprimida (`.xlsx`) de tu equipo y vacía la papelera de reciclaje para no dejar contraseñas en texto plano en tu disco.

---

## 6. Operación y Mantenimiento

### Ejecutar un respaldo manual (PowerShell)
```powershell
Invoke-RestMethod -Method Post `
  -Uri "https://ohguhkejrygqoknmrqck.supabase.co/functions/v1/backup-vault-to-drive" `
  -Headers @{ "x-backup-secret" = "TU_BACKUP_CRON_SECRET"; "Content-Type" = "application/json" } `
  -Body '{"trigger":"manual"}'
```

### Verificar que el cron está activo y revisar ejecuciones (SQL Editor)
```sql
-- Ver estado del job programado
SELECT jobid, jobname, schedule, active
FROM cron.job
WHERE jobname = 'vault_drive_backup_every_4_days';

-- Ver últimas ejecuciones del cron
SELECT jobid, status, return_message, start_time, end_time
FROM cron.job_run_details
ORDER BY start_time DESC
LIMIT 10;

-- Ver auditoría de respaldos en las bóvedas
SELECT action, credential_title, created_at
FROM public.vault_audit_logs
WHERE action LIKE 'BACKUP_EXPORT_DRIVE%'
ORDER BY created_at DESC
LIMIT 10;
```

### Pausar o eliminar el respaldo automático
```sql
SELECT cron.unschedule('vault_drive_backup_every_4_days');
```
Para reactivarlo, vuelve a ejecutar `sql/schedule_vault_drive_backup_cron.sql` en el SQL Editor con tu `BACKUP_CRON_SECRET`.

### Cambiar la contraseña del ZIP
1. Ve a **Supabase Dashboard → Edge Functions → Secrets** y actualiza `BACKUP_ZIP_PASSWORD`.
2. **No requiere redesplegar** la función ni tocar el cron. A partir del siguiente respaldo se usará la nueva contraseña (los respaldos anteriores en Drive seguirán usando la contraseña con la que fueron creados).

### Redesplegar la Edge Function tras cambios de código
```powershell
npx supabase functions deploy backup-vault-to-drive --project-ref ohguhkejrygqoknmrqck --no-verify-jwt
```
> **Importante:** Mantener siempre la bandera `--no-verify-jwt`, ya que la función valida su propia autenticación mediante el header `x-backup-secret`.

---

## 7. Solución de Problemas Comunes

| Error | Causa probable | Solución |
| :--- | :--- | :--- |
| `401 Unauthorized` | El header `x-backup-secret` no coincide con `BACKUP_CRON_SECRET`. | Verifica que el texto en `pg_cron` / PowerShell sea idéntico al secret `BACKUP_CRON_SECRET` (sin espacios). |
| `GOOGLE_AUTH_ERROR: invalid_grant (account not found)` | `GOOGLE_SERVICE_ACCOUNT_EMAIL` tiene comillas, espacios o no es el `client_email` del JSON. | Corrige el secret en Supabase con el correo exacto `@...iam.gserviceaccount.com` sin comillas. |
| `GOOGLE_DRIVE_UPLOAD_ERROR (404)` | La Service Account no tiene permisos sobre la carpeta o el `GOOGLE_DRIVE_FOLDER_ID` es incorrecto. | Verifica que el correo de la Service Account esté agregado como **Gestor de contenido** en la Unidad Compartida y que el ID de carpeta sea correcto. |
| No llega correo de alerta al fallar | Falta `BACKUP_ALERT_EMAIL` o `RESEND_API_KEY`. | Revisa ambos secrets en Supabase Dashboard y los logs de `backup-vault-to-drive`. |
| Windows dice "archivo inválido" al abrir el ZIP | El explorador nativo de Windows no soporta ZIP AES-256. | Usa **7-Zip** o **WinRAR** para extraerlo. |
