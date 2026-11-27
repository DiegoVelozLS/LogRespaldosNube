-- ================================================================
-- MONITOREO DE SERVIDORES - SCRIPT DE BASE DE DATOS (SUPABASE)
-- ================================================================
-- Almacena los reportes semanales generados por Reporte-Semanal-Servidor.ps1.
--
--   monitored_servers : una fila por servidor con la "foto" de su último reporte
--                       (lectura rápida para el dashboard).
--   server_reports    : historial completo; cada reporte guarda el JSON íntegro.
--
-- Toda carga pasa por la función process_server_report(), tanto la manual
-- desde la intranet como una futura lectura automática desde el FTP.
-- La foto de monitored_servers la mantiene un trigger a partir del reporte
-- más reciente, así que subir un reporte antiguo no pisa los datos actuales
-- y borrar un reporte recalcula la foto con el anterior.
--
-- Ejecuta este script completo en el SQL Editor de Supabase.
-- Es seguro volver a ejecutarlo (IF NOT EXISTS / CREATE OR REPLACE).
-- ================================================================


-- ----------------------------------------------------------------
-- 1. TABLA: monitored_servers (catálogo y estado actual)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.monitored_servers (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    server_name TEXT NOT NULL,                        -- metadata.servidor (ej: WIN-0CK9IS3BO88)
    domain TEXT,
    operating_system TEXT,
    os_version TEXT,
    manufacturer TEXT,
    model TEXT,
    processor TEXT,
    logical_cores INTEGER,
    ram_total_gb NUMERIC(10,2),
    primary_ip TEXT,                                  -- Primera IPv4 válida de red[] (sin 169.254.* ni 127.*)
    last_report_at TIMESTAMPTZ,                       -- metadata.generado del último reporte
    overall_status TEXT NOT NULL DEFAULT 'OK'
        CHECK (overall_status IN ('OK', 'CON_ALERTAS')),
    total_alerts INTEGER NOT NULL DEFAULT 0,
    reboot_pending BOOLEAN NOT NULL DEFAULT FALSE,
    uptime_days NUMERIC(10,2),
    cpu_usage_pct NUMERIC(6,2),
    ram_used_pct NUMERIC(6,2),
    min_disk_free_pct NUMERIC(6,2),                   -- % libre del disco más lleno
    stopped_services INTEGER NOT NULL DEFAULT 0,
    failed_logins INTEGER NOT NULL DEFAULT 0,         -- Suma de iniciosSesionFallidos[].intentos
    last_report_id UUID,                              -- FK a server_reports (se agrega más abajo)
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Los nombres de host de Windows no distinguen mayúsculas
CREATE UNIQUE INDEX IF NOT EXISTS uq_monitored_servers_name
    ON public.monitored_servers (LOWER(server_name));


-- ----------------------------------------------------------------
-- 2. TABLA: server_reports (historial con el JSON completo)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.server_reports (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    server_id UUID NOT NULL REFERENCES public.monitored_servers(id) ON DELETE CASCADE,
    generated_at TIMESTAMPTZ NOT NULL,                -- metadata.generado
    period_from TIMESTAMPTZ,                          -- metadata.periodoDesde
    period_to TIMESTAMPTZ,                            -- metadata.periodoHasta
    overall_status TEXT NOT NULL DEFAULT 'OK'
        CHECK (overall_status IN ('OK', 'CON_ALERTAS')),
    total_alerts INTEGER NOT NULL DEFAULT 0,
    reboot_pending BOOLEAN NOT NULL DEFAULT FALSE,
    uptime_days NUMERIC(10,2),
    cpu_usage_pct NUMERIC(6,2),
    ram_used_pct NUMERIC(6,2),
    min_disk_free_pct NUMERIC(6,2),
    stopped_services INTEGER NOT NULL DEFAULT 0,
    failed_logins INTEGER NOT NULL DEFAULT 0,
    primary_ip TEXT,
    data JSONB NOT NULL,                              -- Payload completo (listas normalizadas a arreglos)
    source TEXT NOT NULL DEFAULT 'MANUAL'
        CHECK (source IN ('MANUAL', 'FTP', 'API')),
    file_name TEXT,                                   -- Nombre del archivo subido (ej: Reporte_WIN-XXX_20261123.json)
    uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Un mismo reporte no se registra dos veces
    CONSTRAINT uq_server_reports_server_generated UNIQUE (server_id, generated_at)
);

CREATE INDEX IF NOT EXISTS idx_server_reports_generated_at
    ON public.server_reports (generated_at DESC);

-- FK circular: el servidor apunta a su último reporte
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_monitored_servers_last_report'
    ) THEN
        ALTER TABLE public.monitored_servers
            ADD CONSTRAINT fk_monitored_servers_last_report
            FOREIGN KEY (last_report_id) REFERENCES public.server_reports(id) ON DELETE SET NULL;
    END IF;
END $$;


-- ----------------------------------------------------------------
-- 3. TRIGGER: updated_at automático
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_monitored_servers_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_monitored_servers_updated_at ON public.monitored_servers;
CREATE TRIGGER trg_monitored_servers_updated_at
    BEFORE UPDATE ON public.monitored_servers
    FOR EACH ROW
    EXECUTE FUNCTION public.update_monitored_servers_updated_at();


-- ----------------------------------------------------------------
-- 4. FUNCIONES AUXILIARES DE LECTURA DEL JSON
-- ----------------------------------------------------------------
-- PowerShell (ConvertTo-Json) tiene particularidades que estas funciones
-- absorben para que un reporte no falle por formato:
--   * Una lista con un solo elemento se serializa como objeto, no como arreglo.
--   * Una lista vacía puede llegar como null.
--   * En Windows PowerShell 5.1 las fechas pueden venir como "/Date(1700000000000)/"
--     o como objeto { "value": ..., "DateTime": ... }.
--   * Algunos números pueden venir como texto.

-- Convierte cualquier valor en arreglo JSON
CREATE OR REPLACE FUNCTION public._smon_arr(p JSONB)
RETURNS JSONB
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE COALESCE(jsonb_typeof(p), 'null')
        WHEN 'array' THEN p
        WHEN 'null'  THEN '[]'::jsonb
        ELSE jsonb_build_array(p)
    END
$$;

-- Lee un número (acepta número o texto con punto o coma decimal)
CREATE OR REPLACE FUNCTION public._smon_num(p JSONB)
RETURNS NUMERIC
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF p IS NULL THEN
        RETURN NULL;
    END IF;
    CASE jsonb_typeof(p)
        WHEN 'number' THEN RETURN (p #>> '{}')::numeric;
        WHEN 'string' THEN RETURN NULLIF(REPLACE(BTRIM(p #>> '{}'), ',', '.'), '')::numeric;
        ELSE RETURN NULL;
    END CASE;
EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
END;
$$;

-- Lee un booleano (acepta true/false, 1/0, "true", "si", "yes")
CREATE OR REPLACE FUNCTION public._smon_bool(p JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF p IS NULL THEN
        RETURN FALSE;
    END IF;
    CASE jsonb_typeof(p)
        WHEN 'boolean' THEN RETURN (p #>> '{}')::boolean;
        WHEN 'number'  THEN RETURN (p #>> '{}')::numeric <> 0;
        WHEN 'string'  THEN RETURN LOWER(BTRIM(p #>> '{}')) IN ('true', '1', 'si', 'sí', 'yes');
        ELSE RETURN FALSE;
    END CASE;
EXCEPTION WHEN OTHERS THEN
    RETURN FALSE;
END;
$$;

-- Lee una fecha (ISO 8601, "/Date(ms)/" o el objeto de fecha de PowerShell 5.1)
CREATE OR REPLACE FUNCTION public._smon_ts(p JSONB)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_text TEXT;
    v_match TEXT[];
BEGIN
    IF p IS NULL THEN
        RETURN NULL;
    END IF;

    IF jsonb_typeof(p) = 'object' THEN
        RETURN COALESCE(public._smon_ts(p -> 'value'), public._smon_ts(p -> 'DateTime'));
    END IF;

    IF jsonb_typeof(p) <> 'string' THEN
        RETURN NULL;
    END IF;

    v_text := BTRIM(p #>> '{}');
    IF v_text = '' THEN
        RETURN NULL;
    END IF;

    v_match := regexp_match(v_text, '^/Date\((-?\d+)([+-]\d{4})?\)/$');
    IF v_match IS NOT NULL THEN
        RETURN to_timestamp(v_match[1]::bigint / 1000.0);
    END IF;

    RETURN v_text::timestamptz;
EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
END;
$$;

-- Primera IPv4 válida de red[] ignorando 169.254.* (APIPA) y 127.* (loopback)
CREATE OR REPLACE FUNCTION public._smon_primary_ip(p_data JSONB)
RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
    SELECT ip.value
    FROM jsonb_array_elements(public._smon_arr(p_data -> 'red')) WITH ORDINALITY AS iface(value, ord)
    CROSS JOIN LATERAL jsonb_array_elements_text(public._smon_arr(iface.value -> 'ipv4')) WITH ORDINALITY AS ip(value, ord)
    WHERE ip.value ~ '^\d{1,3}(\.\d{1,3}){3}$'
      AND ip.value NOT LIKE '169.254.%'
      AND ip.value NOT LIKE '127.%'
    ORDER BY iface.ord, ip.ord
    LIMIT 1
$$;


-- ----------------------------------------------------------------
-- 5. RECÁLCULO DE LA FOTO ACTUAL DEL SERVIDOR
-- ----------------------------------------------------------------
-- Copia a monitored_servers los datos del reporte más reciente.
-- Si el servidor ya no tiene reportes, limpia las métricas.
CREATE OR REPLACE FUNCTION public._smon_refresh_server(p_server_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_report RECORD;
    v_sys JSONB;
BEGIN
    SELECT * INTO v_report
    FROM public.server_reports
    WHERE server_id = p_server_id
    ORDER BY generated_at DESC, created_at DESC
    LIMIT 1;

    IF NOT FOUND THEN
        UPDATE public.monitored_servers SET
            last_report_at = NULL,
            last_report_id = NULL,
            overall_status = 'OK',
            total_alerts = 0,
            reboot_pending = FALSE,
            uptime_days = NULL,
            cpu_usage_pct = NULL,
            ram_used_pct = NULL,
            min_disk_free_pct = NULL,
            stopped_services = 0,
            failed_logins = 0
        WHERE id = p_server_id;
        RETURN;
    END IF;

    v_sys := COALESCE(v_report.data -> 'sistema', '{}'::jsonb);

    UPDATE public.monitored_servers SET
        domain           = COALESCE(NULLIF(v_sys ->> 'dominio', ''), domain),
        operating_system = COALESCE(NULLIF(v_sys ->> 'sistemaOperativo', ''), operating_system),
        os_version       = COALESCE(NULLIF(v_sys ->> 'version', ''), os_version),
        manufacturer     = COALESCE(NULLIF(v_sys ->> 'fabricante', ''), manufacturer),
        model            = COALESCE(NULLIF(v_sys ->> 'modelo', ''), model),
        processor        = COALESCE(NULLIF(v_sys ->> 'procesador', ''), processor),
        logical_cores    = COALESCE(ROUND(public._smon_num(v_sys -> 'nucleosLogicos'))::integer, logical_cores),
        ram_total_gb     = COALESCE(
                               public._smon_num(v_sys -> 'ramTotalGB'),
                               public._smon_num(v_report.data #> '{rendimiento,ramTotalGB}'),
                               ram_total_gb),
        primary_ip       = COALESCE(v_report.primary_ip, primary_ip),
        last_report_at   = v_report.generated_at,
        last_report_id   = v_report.id,
        overall_status   = v_report.overall_status,
        total_alerts     = v_report.total_alerts,
        reboot_pending   = v_report.reboot_pending,
        uptime_days      = v_report.uptime_days,
        cpu_usage_pct    = v_report.cpu_usage_pct,
        ram_used_pct     = v_report.ram_used_pct,
        min_disk_free_pct = v_report.min_disk_free_pct,
        stopped_services = v_report.stopped_services,
        failed_logins    = v_report.failed_logins
    WHERE id = p_server_id;
END;
$$;

-- Trigger: cada vez que se agrega o borra un reporte, se recalcula la foto
CREATE OR REPLACE FUNCTION public._smon_server_reports_changed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM public._smon_refresh_server(OLD.server_id);
        RETURN OLD;
    END IF;
    PERFORM public._smon_refresh_server(NEW.server_id);
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_server_reports_refresh ON public.server_reports;
CREATE TRIGGER trg_server_reports_refresh
    AFTER INSERT OR DELETE ON public.server_reports
    FOR EACH ROW
    EXECUTE FUNCTION public._smon_server_reports_changed();


-- ----------------------------------------------------------------
-- 6. FUNCIÓN PRINCIPAL: process_server_report
-- ----------------------------------------------------------------
-- Recibe el JSON del reporte, lo valida, calcula las métricas, crea el
-- servidor si no existe y guarda el reporte en el historial.
--
-- Devuelve:
--   { "status": "inserted" | "duplicate", "server_id", "report_id",
--     "server_name", "generated_at", "is_new_server" }
--
-- Uso desde el frontend:
--   supabase.rpc('process_server_report', { p_data: json, p_source: 'MANUAL', p_file_name: file.name })
CREATE OR REPLACE FUNCTION public.process_server_report(
    p_data JSONB,
    p_source TEXT DEFAULT 'MANUAL',
    p_file_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_data JSONB;
    v_key TEXT;
    v_server_name TEXT;
    v_generated_at TIMESTAMPTZ;
    v_server_id UUID;
    v_is_new_server BOOLEAN := FALSE;
    v_existing_report_id UUID;
    v_report_id UUID;
    v_status TEXT;
    v_total_alerts INTEGER;
    v_min_disk NUMERIC;
    v_failed_logins INTEGER;
    v_stopped_services INTEGER;
BEGIN
    -- Permisos: solo ADMIN o una función del servidor (service_role, para la futura carga desde FTP)
    IF NOT (
        COALESCE(auth.jwt() ->> 'role', '') = 'service_role'
        OR EXISTS (
            SELECT 1 FROM public.users
            WHERE id = auth.uid()
            AND role = 'ADMIN'
        )
    ) THEN
        RAISE EXCEPTION 'Solo los administradores pueden subir reportes de servidores.';
    END IF;

    -- Validaciones mínimas del contrato
    IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' THEN
        RAISE EXCEPTION 'El archivo no contiene un objeto JSON válido.';
    END IF;

    v_server_name := NULLIF(BTRIM(p_data #>> '{metadata,servidor}'), '');
    IF v_server_name IS NULL THEN
        RAISE EXCEPTION 'El reporte no indica el servidor (metadata.servidor).';
    END IF;

    v_generated_at := public._smon_ts(p_data #> '{metadata,generado}');
    IF v_generated_at IS NULL THEN
        RAISE EXCEPTION 'El reporte no tiene una fecha de generación válida (metadata.generado).';
    END IF;

    IF COALESCE(jsonb_typeof(p_data -> 'sistema'), '') <> 'object' THEN
        RAISE EXCEPTION 'El reporte no contiene la sección "sistema".';
    END IF;

    IF COALESCE(jsonb_typeof(p_data -> 'rendimiento'), '') <> 'object' THEN
        RAISE EXCEPTION 'El reporte no contiene la sección "rendimiento".';
    END IF;

    IF p_source NOT IN ('MANUAL', 'FTP', 'API') THEN
        RAISE EXCEPTION 'Origen de carga no válido: %.', p_source;
    END IF;

    -- Normalizar las listas para que el frontend siempre reciba arreglos
    v_data := p_data;
    FOREACH v_key IN ARRAY ARRAY[
        'discos', 'serviciosDetenidos', 'erroresLogSistema', 'erroresLogAplicacion',
        'iniciosSesionFallidos', 'actualizacionesInstaladas', 'topProcesosCpu',
        'topProcesosRam', 'red', 'backup'
    ] LOOP
        v_data := jsonb_set(v_data, ARRAY[v_key], public._smon_arr(v_data -> v_key), TRUE);
    END LOOP;

    IF jsonb_typeof(v_data -> 'resumen') = 'object' THEN
        v_data := jsonb_set(v_data, '{resumen,alertas}', public._smon_arr(v_data #> '{resumen,alertas}'), TRUE);
    ELSE
        v_data := jsonb_set(v_data, '{resumen}', jsonb_build_object('alertas', '[]'::jsonb), TRUE);
    END IF;

    v_data := jsonb_set(v_data, '{red}', COALESCE((
        SELECT jsonb_agg(
            CASE WHEN jsonb_typeof(iface) = 'object' THEN
                iface || jsonb_build_object(
                    'ipv4',    public._smon_arr(iface -> 'ipv4'),
                    'gateway', public._smon_arr(iface -> 'gateway'),
                    'dns',     public._smon_arr(iface -> 'dns'))
            ELSE iface END
            ORDER BY ord)
        FROM jsonb_array_elements(v_data -> 'red') WITH ORDINALITY AS e(iface, ord)
    ), '[]'::jsonb), TRUE);

    -- Métricas agregadas
    SELECT MIN(public._smon_num(d -> 'libresPct'))
    INTO v_min_disk
    FROM jsonb_array_elements(v_data -> 'discos') AS d;

    SELECT COALESCE(SUM(ROUND(COALESCE(public._smon_num(f -> 'intentos'), 0))), 0)::integer
    INTO v_failed_logins
    FROM jsonb_array_elements(v_data -> 'iniciosSesionFallidos') AS f;

    v_stopped_services := jsonb_array_length(v_data -> 'serviciosDetenidos');

    v_total_alerts := COALESCE(
        ROUND(public._smon_num(v_data #> '{resumen,totalAlertas}'))::integer,
        jsonb_array_length(v_data #> '{resumen,alertas}'));

    v_status := UPPER(REPLACE(BTRIM(COALESCE(v_data #>> '{resumen,estadoGeneral}', '')), ' ', '_'));
    IF v_status NOT IN ('OK', 'CON_ALERTAS') THEN
        v_status := CASE WHEN v_total_alerts > 0 THEN 'CON_ALERTAS' ELSE 'OK' END;
    END IF;

    -- Buscar o crear el servidor
    SELECT id INTO v_server_id
    FROM public.monitored_servers
    WHERE LOWER(server_name) = LOWER(v_server_name);

    IF v_server_id IS NULL THEN
        INSERT INTO public.monitored_servers (server_name)
        VALUES (v_server_name)
        ON CONFLICT ((LOWER(server_name))) DO NOTHING
        RETURNING id INTO v_server_id;

        IF v_server_id IS NULL THEN
            -- Otro proceso lo creó al mismo tiempo
            SELECT id INTO v_server_id
            FROM public.monitored_servers
            WHERE LOWER(server_name) = LOWER(v_server_name);
        ELSE
            v_is_new_server := TRUE;
        END IF;
    END IF;

    -- ¿Ya existe este reporte?
    SELECT id INTO v_existing_report_id
    FROM public.server_reports
    WHERE server_id = v_server_id AND generated_at = v_generated_at;

    IF v_existing_report_id IS NOT NULL THEN
        RETURN jsonb_build_object(
            'status', 'duplicate',
            'server_id', v_server_id,
            'report_id', v_existing_report_id,
            'server_name', v_server_name,
            'generated_at', v_generated_at,
            'is_new_server', FALSE);
    END IF;

    -- Guardar el reporte (el trigger actualiza la foto del servidor)
    INSERT INTO public.server_reports (
        server_id, generated_at, period_from, period_to,
        overall_status, total_alerts, reboot_pending, uptime_days,
        cpu_usage_pct, ram_used_pct, min_disk_free_pct,
        stopped_services, failed_logins, primary_ip,
        data, source, file_name, uploaded_by
    ) VALUES (
        v_server_id,
        v_generated_at,
        public._smon_ts(v_data #> '{metadata,periodoDesde}'),
        public._smon_ts(v_data #> '{metadata,periodoHasta}'),
        v_status,
        v_total_alerts,
        public._smon_bool(v_data -> 'reinicioPendiente'),
        public._smon_num(v_data #> '{sistema,uptimeDias}'),
        public._smon_num(v_data #> '{rendimiento,cpuUsoActualPct}'),
        public._smon_num(v_data #> '{rendimiento,ramUsadaPct}'),
        v_min_disk,
        v_stopped_services,
        v_failed_logins,
        public._smon_primary_ip(v_data),
        v_data,
        p_source,
        NULLIF(BTRIM(p_file_name), ''),
        auth.uid()
    )
    ON CONFLICT ON CONSTRAINT uq_server_reports_server_generated DO NOTHING
    RETURNING id INTO v_report_id;

    IF v_report_id IS NULL THEN
        -- Se registró en paralelo con otra carga del mismo archivo
        SELECT id INTO v_report_id
        FROM public.server_reports
        WHERE server_id = v_server_id AND generated_at = v_generated_at;

        RETURN jsonb_build_object(
            'status', 'duplicate',
            'server_id', v_server_id,
            'report_id', v_report_id,
            'server_name', v_server_name,
            'generated_at', v_generated_at,
            'is_new_server', FALSE);
    END IF;

    RETURN jsonb_build_object(
        'status', 'inserted',
        'server_id', v_server_id,
        'report_id', v_report_id,
        'server_name', v_server_name,
        'generated_at', v_generated_at,
        'is_new_server', v_is_new_server);
END;
$$;

-- Solo usuarios autenticados (la función valida el rol por dentro)
REVOKE EXECUTE ON FUNCTION public.process_server_report(JSONB, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_server_report(JSONB, TEXT, TEXT) TO authenticated, service_role;

-- Las funciones internas no se exponen por la API
REVOKE EXECUTE ON FUNCTION public._smon_refresh_server(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._smon_server_reports_changed() FROM PUBLIC, anon, authenticated;


-- ----------------------------------------------------------------
-- 7. SEGURIDAD A NIVEL DE FILAS (RLS)
-- ----------------------------------------------------------------
-- Lectura: ADMIN, TECH, SOPORTE
-- Alta de servidores y reportes: solo ADMIN, mediante process_server_report()
-- Edición de servidores (activo, notas): ADMIN
-- Eliminación de servidores y reportes: ADMIN
ALTER TABLE public.monitored_servers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.server_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "monitored_servers_select_policy" ON public.monitored_servers;
CREATE POLICY "monitored_servers_select_policy" ON public.monitored_servers
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.users
            WHERE id = auth.uid()
            AND role IN ('ADMIN', 'TECH', 'SOPORTE')
        )
    );

DROP POLICY IF EXISTS "monitored_servers_update_policy" ON public.monitored_servers;
CREATE POLICY "monitored_servers_update_policy" ON public.monitored_servers
    FOR UPDATE TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.users
            WHERE id = auth.uid()
            AND role = 'ADMIN'
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.users
            WHERE id = auth.uid()
            AND role = 'ADMIN'
        )
    );

DROP POLICY IF EXISTS "monitored_servers_delete_policy" ON public.monitored_servers;
CREATE POLICY "monitored_servers_delete_policy" ON public.monitored_servers
    FOR DELETE TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.users
            WHERE id = auth.uid()
            AND role = 'ADMIN'
        )
    );

DROP POLICY IF EXISTS "server_reports_select_policy" ON public.server_reports;
CREATE POLICY "server_reports_select_policy" ON public.server_reports
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.users
            WHERE id = auth.uid()
            AND role IN ('ADMIN', 'TECH', 'SOPORTE')
        )
    );

DROP POLICY IF EXISTS "server_reports_delete_policy" ON public.server_reports;
CREATE POLICY "server_reports_delete_policy" ON public.server_reports
    FOR DELETE TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.users
            WHERE id = auth.uid()
            AND role = 'ADMIN'
        )
    );


-- ----------------------------------------------------------------
-- 8. UMBRALES DE ALERTA (editables por ADMIN en system_settings)
-- ----------------------------------------------------------------
--   uptime_warning_days : días sin reiniciar a partir de los cuales se sugiere reinicio
--   disk_min_free_pct   : % libre por debajo del cual un disco se marca en rojo
--   stale_report_days   : días sin recibir reporte para marcar el servidor como "sin reporte"
INSERT INTO public.system_settings (key, value, description)
VALUES (
    'server_monitoring_thresholds',
    '{"uptime_warning_days": 60, "disk_min_free_pct": 15, "stale_report_days": 8}'::jsonb,
    'Umbrales de alerta del módulo Monitoreo de Servidores'
)
ON CONFLICT (key) DO NOTHING;
