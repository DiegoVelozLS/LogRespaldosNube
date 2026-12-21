# Módulo Gestor de Claves (Bóveda Cifrada)

Módulo corporativo de gestión de credenciales con cifrado en base de datos, organización por **mini-bóvedas** con esquemas de campos dinámicos, control de acceso por rol o usuario, protección mediante **PIN diario** y registro completo de auditoría.

> Evolucionó en mayo de 2026 desde la antigua *Bóveda SQL* hacia un gestor multi-bóveda (`migrate_to_vault_manager.sql`).

---

## 1. Ubicación y acceso

- **Menú lateral:** sección *Intranet*, opción **Gestor de Claves**.
- **Configuración y auditoría:** dentro de **Administración**, pestañas *Config. Bóvedas* (`vault-config`) y *Auditoría Bóveda* (`vault-audit`).

| Acción | ADMIN | TECH | SOPORTE |
|---|:--:|:--:|:--:|
| Acceder al Gestor de Claves (con PIN diario) | Sí | Sí | Sí |
| Ver / crear / editar credenciales en mini-bóvedas autorizadas | Sí | Según política | Según política |
| Revelar y copiar contraseñas (queda auditado) | Sí | Según política | Según política |
| Generar contraseñas aleatorias de 16 caracteres | Sí | Sí | Sí |
| Eliminar credenciales | Sí | No | No |
| Crear, editar o eliminar mini-bóvedas y políticas de acceso | Sí | No | No |
| Resetear el PIN de un usuario (con motivo) | Sí | No | No |
| Ver pestaña de auditoría de accesos a bóvedas | Sí | No | No |

---

## 2. Archivos que componen el módulo

| Archivo | Responsabilidad |
|---|---|
| `components/PasswordManager.tsx` | Interfaz principal: bloqueo por PIN, pestañas de mini-bóvedas, buscador, formulario dinámico según `fields_schema`, generador de contraseñas de 16 dígitos y revelado/copiado rápido. |
| `components/VaultPinModal.tsx` | Modal para creación inicial del PIN y desbloqueo diario de la bóveda. |
| `components/VaultConfiguration.tsx` | Panel administrativo para crear/editar mini-bóvedas, definir campos personalizados (`fields_schema`) y asignar políticas de acceso por rol o usuario. |
| `components/AdminPanel.tsx` | Aloja la pestaña de auditoría de bóveda (`vault-audit`), la configuración (`vault-config`) y el modal de reseteo de PIN de usuarios (`ResetUserPinModal`). |
| `services/supabaseDataService.ts` | Llamadas RPC para PIN, CRUD cifrado de credenciales, revelado de contraseña y consulta de auditoría. |

---

## 3. Modelo de datos

| Tabla | Descripción |
|---|---|
| `vault_categories` | Mini-bóvedas (ej. *Bóveda SQL*). Cada una define `name`, `icon` y un `fields_schema` (`JSONB`) con los campos dinámicos (`name`, `label`, `required`). |
| `vault_access_policies` | Define qué roles (`target_type = 'ROLE'`) o usuarios específicos (`target_type = 'USER'`) pueden acceder a cada mini-bóveda. |
| `vault_credentials` | Credenciales cifradas (`encrypted_password` en `BYTEA`), `title`, `username`, `metadata` (`JSONB` acorde al esquema de la categoría), `notes`, `last_accessed_at` y `last_password_rotation_at`. |
| `vault_audit_logs` | Historial de acciones sobre credenciales (creación, edición, revelado, eliminación, etc.) con usuario actor, categoría, credencial y fecha. |

---

## 4. Seguridad, PIN diario y reseteo

1. **Cifrado en servidor:** las contraseñas nunca se almacenan en texto plano; se cifran y descifran mediante funciones PostgreSQL (`SECURITY DEFINER`) con `pgcrypto`, y solo se entregan al revelar explícitamente una credencial.
2. **PIN diario:**
   - Cada usuario configura un PIN personal almacenado en base de datos (`sql/setup_vault_pin.sql`).
   - Al desbloquear la bóveda, la sesión de desbloqueo se marca en `localStorage` (`vault_unlocked_<userId>`) con la fecha del día actual (`YYYY-MM-DD`), por lo que expira automáticamente a las **23:59** de cada día.
3. **Reseteo de PIN por administrador:**
   - Un `ADMIN` puede resetear el PIN de cualquier usuario desde *Administración → Usuarios* ingresando un motivo obligatorio (`sql/admin_reset_user_vault_pin.sql`).
   - El componente `PasswordManager` valida periódicamente si el usuario aún conserva un PIN activo (`checkHasPin()`); si fue reseteado, bloquea inmediatamente la bóveda en pantalla y solicita configurar un PIN nuevo.
4. **Auditoría:** cada revelado o modificación queda registrada y es consultable por administradores en *Administración → Auditoría Bóveda* mediante el RPC de `sql/create_get_audit_logs_rpc.sql`.

---

## 5. Scripts SQL relevantes

En una instalación limpia o al mantener el módulo, los scripts clave en `sql/` son:

1. `sql/setup_vault_pin.sql` — Configuración de PIN por usuario.
2. `sql/migrate_to_vault_manager.sql` — Tablas `vault_categories`, `vault_access_policies`, `vault_credentials` y categoría inicial *Bóveda SQL*.
3. `sql/fix_vault_rls_policies.sql` y `sql/repair_vault_access_and_encryption.sql` — Políticas RLS y funciones de cifrado/acceso actualizadas.
4. `sql/create_get_audit_logs_rpc.sql` — RPC para la vista administrativa de auditoría.
5. `sql/admin_reset_user_vault_pin.sql` — Función para reseteo administrativo de PIN.
