-- ================================================================
-- VINCULACIÓN 1:1 ENTRE public.employees Y public.users
-- ================================================================
-- Seguro de ejecutar múltiples veces (idempotente).
-- Mantiene employees.user_id como TEXT para total compatibilidad
-- con las políticas RLS existentes (user_id = auth.uid()::text).
-- ================================================================

BEGIN;

-- 1. Asegurar que exista la columna user_id
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS user_id TEXT;

-- 2. Normalizar cadenas vacías o espacios en user_id a NULL
UPDATE public.employees
SET user_id = NULL
WHERE user_id IS NOT NULL AND TRIM(user_id) = '';

-- 3. Limpiar posibles user_id huérfanos que ya no existan en public.users
UPDATE public.employees e
SET user_id = NULL
WHERE e.user_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.users u WHERE u.id::text = e.user_id
  );

-- 4. Vincular automáticamente empleados existentes con usuarios por email
--    (solo si el empleado no tiene user_id y el usuario no está vinculado aún)
WITH matched AS (
  SELECT DISTINCT ON (u.id)
    e.id AS employee_id,
    u.id::text AS matched_user_id,
    u.role AS user_role
  FROM public.employees e
  JOIN public.users u
    ON LOWER(TRIM(e.email)) = LOWER(TRIM(u.email))
  WHERE e.user_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.employees e2 WHERE e2.user_id = u.id::text
    )
  ORDER BY u.id, e.created_at ASC
)
UPDATE public.employees e
SET
  user_id = m.matched_user_id,
  role = COALESCE(m.user_role, e.role),
  updated_at = NOW()
FROM matched m
WHERE e.id = m.employee_id;

-- 5. Garantizar relación 1:1 (un usuario solo puede vincularse a un empleado)
CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_user_id_unique
  ON public.employees (user_id)
  WHERE user_id IS NOT NULL;

-- Índice auxiliar para búsquedas rápidas por email normalizado
CREATE INDEX IF NOT EXISTS idx_employees_email_lower
  ON public.employees (LOWER(TRIM(email)));

-- 6. Trigger en public.employees:
--    - Normaliza user_id vacío a NULL
--    - Si se inserta un empleado sin user_id, intenta vincularlo automáticamente por email
CREATE OR REPLACE FUNCTION public.auto_link_employee_before_write()
RETURNS TRIGGER AS $$
DECLARE
  v_user_id TEXT;
  v_user_role TEXT;
BEGIN
  IF NEW.user_id IS NOT NULL AND TRIM(NEW.user_id) = '' THEN
    NEW.user_id := NULL;
  END IF;

  IF NEW.user_id IS NULL AND NEW.email IS NOT NULL AND TRIM(NEW.email) <> '' THEN
    SELECT u.id::text, u.role
    INTO v_user_id, v_user_role
    FROM public.users u
    WHERE LOWER(TRIM(u.email)) = LOWER(TRIM(NEW.email))
      AND NOT EXISTS (
        SELECT 1 FROM public.employees e
        WHERE e.user_id = u.id::text
          AND (TG_OP = 'INSERT' OR e.id <> NEW.id)
      )
    LIMIT 1;

    IF v_user_id IS NOT NULL THEN
      NEW.user_id := v_user_id;
      IF v_user_role IS NOT NULL THEN
        NEW.role := v_user_role;
      END IF;
    END IF;
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_auto_link_employee_before_write ON public.employees;
CREATE TRIGGER trg_auto_link_employee_before_write
  BEFORE INSERT OR UPDATE ON public.employees
  FOR EACH ROW
  EXECUTE FUNCTION public.auto_link_employee_before_write();

-- 7. Trigger en public.users:
--    - Cuando se crea o actualiza un usuario, vincula automáticamente su ficha de empleado por email
--    - Si cambia el rol del usuario, sincroniza el rol en la ficha vinculada
--    - Si se elimina un usuario, desvincula su ficha (ON DELETE SET NULL) sin borrar al empleado
CREATE OR REPLACE FUNCTION public.sync_employee_on_user_change()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.employees
    SET user_id = NULL, updated_at = NOW()
    WHERE user_id = OLD.id::text;
    RETURN OLD;
  END IF;

  -- Si ya existe un empleado vinculado a este usuario, sincronizar rol
  UPDATE public.employees
  SET
    role = COALESCE(NEW.role, role),
    updated_at = NOW()
  WHERE user_id = NEW.id::text;

  -- Si aún no tiene empleado vinculado, buscar uno sin vincular con el mismo email
  IF NOT FOUND AND NEW.email IS NOT NULL AND TRIM(NEW.email) <> '' THEN
    UPDATE public.employees
    SET
      user_id = NEW.id::text,
      role = COALESCE(NEW.role, role),
      updated_at = NOW()
    WHERE id = (
      SELECT e.id
      FROM public.employees e
      WHERE e.user_id IS NULL
        AND LOWER(TRIM(e.email)) = LOWER(TRIM(NEW.email))
      ORDER BY e.created_at ASC
      LIMIT 1
    );
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_sync_employee_on_user_change ON public.users;
CREATE TRIGGER trg_sync_employee_on_user_change
  AFTER INSERT OR UPDATE OF email, role OR DELETE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_employee_on_user_change();

COMMIT;

-- Verificación rápida: ver empleados y su estado de vinculación
SELECT
  e.id,
  e.name,
  e.last_name,
  e.email,
  e.department,
  e.user_id,
  u.email AS linked_user_email,
  u.role AS linked_user_role
FROM public.employees e
LEFT JOIN public.users u ON u.id::text = e.user_id
ORDER BY e.name, e.last_name;
