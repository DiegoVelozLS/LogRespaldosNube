-- ============================================================================
-- Programación automática (pg_cron) del Respaldo de Bóvedas a Google Drive
-- ============================================================================
-- Frecuencia: Exactamente cada 4 días a las 03:00 AM (UTC-5 / 08:00 UTC).
--
-- IMPORTANTE ANTES DE EJECUTAR (Fase 4):
--   Reemplaza <TU_BACKUP_CRON_SECRET> por el mismo secreto aleatorio
--   que cargaste en Supabase Secrets como BACKUP_CRON_SECRET.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Si el job ya existía, eliminarlo primero para evitar duplicados
DO $$
DECLARE
    v_job_id bigint;
BEGIN
    SELECT jobid INTO v_job_id
    FROM cron.job
    WHERE jobname = 'vault_drive_backup_every_4_days';

    IF v_job_id IS NOT NULL THEN
        PERFORM cron.unschedule(v_job_id);
    END IF;
END $$;

-- Se evalúa diario a las 08:00 UTC (03:00 AM hora Ecuador/Colombia/Perú),
-- pero solo dispara la Edge Function cuando han pasado exactamente múltiplos de 4 días.
SELECT cron.schedule(
    'vault_drive_backup_every_4_days',
    '0 8 * * *',
    $$
    DO $inner$
    BEGIN
        IF ((CURRENT_DATE - DATE '2026-01-01') % 4 = 0) THEN
            PERFORM net.http_post(
                url := 'https://ohguhkejrygqoknmrqck.supabase.co/functions/v1/backup-vault-to-drive',
                headers := jsonb_build_object(
                    'Content-Type', 'application/json',
                    'x-backup-secret', '<TU_BACKUP_CRON_SECRET>'
                ),
                body := jsonb_build_object('trigger', 'pg_cron')
            );
        END IF;
    END $inner$;
    $$
);

-- Para verificar que quedó programado:
-- SELECT jobid, jobname, schedule, active FROM cron.job WHERE jobname = 'vault_drive_backup_every_4_days';
