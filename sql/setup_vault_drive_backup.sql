-- ============================================================================
-- Respaldo Automático de Bóvedas a Google Drive (Fase 2)
-- ============================================================================
-- Este script crea:
--   1. public.export_all_vault_credentials_for_backup()
--      RPC restringida EXCLUSIVAMENTE a service_role para que la Edge Function
--      pueda leer todas las bóvedas y descifrar contraseñas en memoria.
--   2. public.log_vault_backup_event(p_action, p_detail)
--      Registra en vault_audit_logs el resultado del respaldo automático.
--
-- SEGURIDAD:
--   - Se revocan permisos a PUBLIC, anon y authenticated.
--   - Ningún usuario desde el navegador puede invocar estas funciones.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Función RPC segura para exportar todas las bóvedas y credenciales descifradas
CREATE OR REPLACE FUNCTION public.export_all_vault_credentials_for_backup()
RETURNS TABLE (
    category_id uuid,
    category_name text,
    fields_schema jsonb,
    credential_id uuid,
    title text,
    username text,
    plain_password text,
    metadata jsonb,
    notes text,
    updated_at timestamptz,
    last_password_rotation_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_key text;
BEGIN
    -- Doble verificación: solo service_role o administrador de BD (postgres)
    IF COALESCE(auth.role(), '') <> 'service_role'
       AND current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
        RAISE EXCEPTION 'Forbidden: only service_role can export vault backups';
    END IF;

    -- Reutiliza la llave de cifrado activa de las bóvedas
    v_key := public.require_vault_encryption_key();

    RETURN QUERY
    SELECT
        vc.id AS category_id,
        vc.name AS category_name,
        vc.fields_schema,
        c.id AS credential_id,
        c.title,
        c.username,
        CASE
            WHEN c.encrypted_password IS NOT NULL THEN
                extensions.pgp_sym_decrypt(c.encrypted_password, v_key)
            ELSE NULL
        END AS plain_password,
        COALESCE(c.metadata, '{}'::jsonb) AS metadata,
        c.notes,
        c.updated_at,
        c.last_password_rotation_at
    FROM public.vault_categories vc
    LEFT JOIN public.vault_credentials c
        ON c.vault_category_id = vc.id
    ORDER BY vc.created_at ASC, vc.name ASC, c.title ASC;
END;
$$;

-- Bloquear completamente el acceso desde usuarios normales / frontend
REVOKE ALL ON FUNCTION public.export_all_vault_credentials_for_backup() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.export_all_vault_credentials_for_backup() FROM anon;
REVOKE ALL ON FUNCTION public.export_all_vault_credentials_for_backup() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.export_all_vault_credentials_for_backup() TO service_role;


-- 2. Función auxiliar para registrar auditoría del respaldo automático
CREATE OR REPLACE FUNCTION public.log_vault_backup_event(
    p_action text,
    p_detail text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF COALESCE(auth.role(), '') <> 'service_role'
       AND current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
        RAISE EXCEPTION 'Forbidden: only service_role can log vault backup events';
    END IF;

    PERFORM public.log_vault_action(
        p_action,
        NULL,
        LEFT(COALESCE(p_detail, 'Respaldo automático de bóvedas'), 250),
        NULL,
        NULL
    );
END;
$$;

REVOKE ALL ON FUNCTION public.log_vault_backup_event(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.log_vault_backup_event(text, text) FROM anon;
REVOKE ALL ON FUNCTION public.log_vault_backup_event(text, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.log_vault_backup_event(text, text) TO service_role;

COMMIT;
