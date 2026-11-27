import { supabase } from './supabaseClient';

// ================================================================
// Monitoreo de Servidores
// ----------------------------------------------------------------
// Lee y registra los reportes semanales generados por
// Reporte-Semanal-Servidor.ps1. Toda carga pasa por la función
// process_server_report() de la base de datos (ver
// sql/create_server_monitoring_tables.sql).
// ================================================================

// ---------- Contrato del JSON generado por PowerShell ----------

export interface ReportMetadata {
  servidor: string;
  generado: string;
  periodoDesde?: string;
  periodoHasta?: string;
  dias?: number;
  version?: string;
}

export interface ReportSummary {
  estadoGeneral?: string;
  totalAlertas?: number;
  alertas: string[];
}

export interface ReportSystem {
  servidor?: string;
  dominio?: string;
  sistemaOperativo?: string;
  version?: string;
  fabricante?: string;
  modelo?: string;
  procesador?: string;
  nucleosLogicos?: number;
  ramTotalGB?: number;
  ultimoReinicio?: string;
  uptimeDias?: number;
  uptimeTexto?: string;
}

export interface ReportPerformance {
  cpuUsoActualPct?: number;
  ramUsadaPct?: number;
  ramLibreGB?: number;
  ramTotalGB?: number;
}

export interface ReportDisk {
  unidad: string;
  etiqueta?: string;
  totalGB?: number;
  libreGB?: number;
  libresPct?: number;
  estado?: string;
}

export interface ReportStoppedService {
  nombre: string;
  nombreMostrado?: string;
  estado?: string;
  cuenta?: string;
}

export interface ReportEventError {
  cantidad?: number;
  eventoId?: number;
  origen?: string;
  ultimo?: string;
  mensaje?: string;
}

export interface ReportFailedLogin {
  intentos?: number;
  usuario?: string;
  ipOrigen?: string;
}

export interface ReportUpdate {
  kb?: string;
  descripcion?: string;
  instaladoPor?: string;
  fecha?: string;
}

export interface ReportProcess {
  proceso: string;
  id?: number;
  cpuSegundos?: number;
  ramMB?: number;
}

export interface ReportNetworkInterface {
  interfaz: string;
  ipv4: string[];
  gateway: string[];
  dns: string[];
}

export interface ReportBackup {
  fecha?: string;
  resultado?: string;
}

export interface ServerReportData {
  metadata: ReportMetadata;
  resumen: ReportSummary;
  sistema: ReportSystem;
  rendimiento: ReportPerformance;
  discos: ReportDisk[];
  serviciosDetenidos: ReportStoppedService[];
  erroresLogSistema: ReportEventError[];
  erroresLogAplicacion: ReportEventError[];
  iniciosSesionFallidos: ReportFailedLogin[];
  actualizacionesInstaladas: ReportUpdate[];
  reinicioPendiente: boolean;
  topProcesosCpu: ReportProcess[];
  topProcesosRam: ReportProcess[];
  red: ReportNetworkInterface[];
  backup: ReportBackup[];
}

// ---------- Modelo de la intranet ----------

export type OverallStatus = 'OK' | 'CON_ALERTAS';
export type ReportSource = 'MANUAL' | 'FTP' | 'API';

export interface MonitoredServer {
  id: string;
  serverName: string;
  domain: string;
  operatingSystem: string;
  osVersion: string;
  manufacturer: string;
  model: string;
  processor: string;
  logicalCores: number | null;
  ramTotalGb: number | null;
  primaryIp: string;
  lastReportAt: string | null;
  overallStatus: OverallStatus;
  totalAlerts: number;
  rebootPending: boolean;
  uptimeDays: number | null;
  cpuUsagePct: number | null;
  ramUsedPct: number | null;
  minDiskFreePct: number | null;
  stoppedServices: number;
  failedLogins: number;
  lastReportId: string | null;
  isActive: boolean;
  notes: string;
  createdAt: string;
  // Datos del último reporte que necesita la tarjeta del dashboard
  disks: ReportDisk[];
  uptimeText: string;
  ramFreeGb: number | null;
}

/** Fila del historial sin el JSON completo (para listas y gráficos). */
export interface ServerReportSummary {
  id: string;
  serverId: string;
  generatedAt: string;
  periodFrom: string | null;
  periodTo: string | null;
  overallStatus: OverallStatus;
  totalAlerts: number;
  rebootPending: boolean;
  uptimeDays: number | null;
  cpuUsagePct: number | null;
  ramUsedPct: number | null;
  minDiskFreePct: number | null;
  stoppedServices: number;
  failedLogins: number;
  primaryIp: string;
  source: ReportSource;
  fileName: string;
  createdAt: string;
}

/** Reporte completo, con el JSON para la vista de auditoría. */
export interface ServerReport extends ServerReportSummary {
  data: ServerReportData;
}

export interface MonitoringThresholds {
  uptimeWarningDays: number;
  diskMinFreePct: number;
  staleReportDays: number;
}

export const DEFAULT_THRESHOLDS: MonitoringThresholds = {
  uptimeWarningDays: 60,
  diskMinFreePct: 15,
  staleReportDays: 8,
};

const THRESHOLDS_KEY = 'server_monitoring_thresholds';

export type UploadStatus = 'inserted' | 'duplicate' | 'error';

export interface UploadResult {
  fileName: string;
  status: UploadStatus;
  serverName?: string;
  generatedAt?: string;
  isNewServer?: boolean;
  error?: string;
}

// ---------- Utilidades de normalización ----------

/** PowerShell serializa una lista de un solo elemento como objeto: esto la convierte en arreglo. */
export function toArray<T = any>(value: any): T[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function toNumber(value: any): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function toText(value: any): string {
  return value === null || value === undefined ? '' : String(value);
}

/**
 * Garantiza que el JSON del reporte tenga todas las listas como arreglos.
 * La base de datos ya lo normaliza al guardar; esto protege la interfaz
 * ante reportes registrados de otra forma.
 */
export function normalizeReportData(raw: any): ServerReportData {
  const d = raw && typeof raw === 'object' ? raw : {};
  const resumen = d.resumen && typeof d.resumen === 'object' ? d.resumen : {};
  return {
    metadata: d.metadata || { servidor: '', generado: '' },
    resumen: { ...resumen, alertas: toArray<string>(resumen.alertas).map(toText) },
    sistema: d.sistema || {},
    rendimiento: d.rendimiento || {},
    discos: toArray(d.discos),
    serviciosDetenidos: toArray(d.serviciosDetenidos),
    erroresLogSistema: toArray(d.erroresLogSistema),
    erroresLogAplicacion: toArray(d.erroresLogAplicacion),
    iniciosSesionFallidos: toArray(d.iniciosSesionFallidos),
    actualizacionesInstaladas: toArray(d.actualizacionesInstaladas),
    reinicioPendiente: d.reinicioPendiente === true || d.reinicioPendiente === 'true',
    topProcesosCpu: toArray(d.topProcesosCpu),
    topProcesosRam: toArray(d.topProcesosRam),
    red: toArray<any>(d.red).map((n) => ({
      ...n,
      interfaz: toText(n?.interfaz),
      ipv4: toArray<string>(n?.ipv4).map(toText),
      gateway: toArray<string>(n?.gateway).map(toText),
      dns: toArray<string>(n?.dns).map(toText),
    })),
    backup: toArray(d.backup),
  };
}

/**
 * Lee un archivo JSON respetando la codificación con la que lo haya escrito
 * PowerShell (UTF-8 con o sin BOM, o UTF-16 si se usó `>` / Out-File -Encoding Unicode).
 */
export async function readJsonFile(file: File): Promise<any> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let encoding = 'utf-8';
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
  else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';

  // TextDecoder elimina el BOM automáticamente
  const text = new TextDecoder(encoding).decode(bytes).trim();
  if (!text) throw new Error('El archivo está vacío.');

  try {
    return JSON.parse(text);
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }
}

// ---------- Reglas de alerta (usadas por el dashboard) ----------

/** Reinicio pendiente reportado por Windows o uptime por encima del umbral. */
export function needsReboot(server: MonitoredServer, t: MonitoringThresholds): boolean {
  return server.rebootPending || (server.uptimeDays ?? 0) > t.uptimeWarningDays;
}

/** El servidor no ha enviado reportes dentro del plazo esperado. */
export function isReportStale(server: MonitoredServer, t: MonitoringThresholds): boolean {
  if (!server.lastReportAt) return true;
  const ageMs = Date.now() - new Date(server.lastReportAt).getTime();
  return ageMs > t.staleReportDays * 24 * 60 * 60 * 1000;
}

export function isDiskLow(disk: ReportDisk, t: MonitoringThresholds): boolean {
  const pct = toNumber(disk.libresPct);
  return pct !== null && pct < t.diskMinFreePct;
}

/** IPs de origen de los inicios de sesión fallidos, sin repetir, de mayor a menor número de intentos. */
export function getAttackerIps(data: ServerReportData): string[] {
  const totals = new Map<string, number>();
  for (const f of data.iniciosSesionFallidos) {
    const ip = toText(f.ipOrigen).trim();
    if (!ip || ip === '-' || ip === '::1' || ip.startsWith('127.')) continue;
    totals.set(ip, (totals.get(ip) || 0) + (toNumber(f.intentos) || 0));
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([ip]) => ip);
}

/** Convierte días con decimales en texto "94d 22h". */
export function formatUptime(days: number | null | undefined): string {
  if (days === null || days === undefined) return '—';
  const totalHours = Math.floor(days * 24);
  const d = Math.floor(totalHours / 24);
  const h = totalHours % 24;
  return `${d}d ${h}h`;
}

// ---------- Mapeo de filas ----------

function mapServer(row: any, extra?: any): MonitoredServer {
  return {
    id: row.id,
    serverName: row.server_name,
    domain: toText(row.domain),
    operatingSystem: toText(row.operating_system),
    osVersion: toText(row.os_version),
    manufacturer: toText(row.manufacturer),
    model: toText(row.model),
    processor: toText(row.processor),
    logicalCores: toNumber(row.logical_cores),
    ramTotalGb: toNumber(row.ram_total_gb),
    primaryIp: toText(row.primary_ip),
    lastReportAt: row.last_report_at || null,
    overallStatus: row.overall_status === 'CON_ALERTAS' ? 'CON_ALERTAS' : 'OK',
    totalAlerts: row.total_alerts ?? 0,
    rebootPending: !!row.reboot_pending,
    uptimeDays: toNumber(row.uptime_days),
    cpuUsagePct: toNumber(row.cpu_usage_pct),
    ramUsedPct: toNumber(row.ram_used_pct),
    minDiskFreePct: toNumber(row.min_disk_free_pct),
    stoppedServices: row.stopped_services ?? 0,
    failedLogins: row.failed_logins ?? 0,
    lastReportId: row.last_report_id || null,
    isActive: row.is_active !== false,
    notes: toText(row.notes),
    createdAt: row.created_at,
    disks: toArray<ReportDisk>(extra?.discos),
    uptimeText: toText(extra?.uptime_text),
    ramFreeGb: toNumber(extra?.ram_free_gb),
  };
}

const REPORT_SUMMARY_COLUMNS =
  'id, server_id, generated_at, period_from, period_to, overall_status, total_alerts, reboot_pending, ' +
  'uptime_days, cpu_usage_pct, ram_used_pct, min_disk_free_pct, stopped_services, failed_logins, ' +
  'primary_ip, source, file_name, created_at';

function mapReportSummary(row: any): ServerReportSummary {
  return {
    id: row.id,
    serverId: row.server_id,
    generatedAt: row.generated_at,
    periodFrom: row.period_from || null,
    periodTo: row.period_to || null,
    overallStatus: row.overall_status === 'CON_ALERTAS' ? 'CON_ALERTAS' : 'OK',
    totalAlerts: row.total_alerts ?? 0,
    rebootPending: !!row.reboot_pending,
    uptimeDays: toNumber(row.uptime_days),
    cpuUsagePct: toNumber(row.cpu_usage_pct),
    ramUsedPct: toNumber(row.ram_used_pct),
    minDiskFreePct: toNumber(row.min_disk_free_pct),
    stoppedServices: row.stopped_services ?? 0,
    failedLogins: row.failed_logins ?? 0,
    primaryIp: toText(row.primary_ip),
    source: (row.source as ReportSource) || 'MANUAL',
    fileName: toText(row.file_name),
    createdAt: row.created_at,
  };
}

function mapReport(row: any): ServerReport {
  return { ...mapReportSummary(row), data: normalizeReportData(row.data) };
}

// ---------- Servicio ----------

export const serverMonitorService = {
  /**
   * Servidores con su estado actual. Incluye de su último reporte solo los
   * discos, el uptime en texto y la RAM libre (sin descargar el JSON completo).
   */
  async getServers(): Promise<MonitoredServer[]> {
    const { data, error } = await (supabase as any)
      .from('monitored_servers')
      .select('*')
      .order('server_name', { ascending: true });

    if (error) throw error;
    const rows: any[] = data || [];

    const reportIds = rows.map((r) => r.last_report_id).filter(Boolean);
    const extras = new Map<string, any>();

    if (reportIds.length > 0) {
      const { data: latest, error: latestError } = await (supabase as any)
        .from('server_reports')
        .select('id, discos:data->discos, uptime_text:data->sistema->>uptimeTexto, ram_free_gb:data->rendimiento->ramLibreGB')
        .in('id', reportIds);

      if (latestError) {
        console.warn('No se pudieron leer los discos del último reporte:', latestError.message);
      } else {
        for (const r of latest || []) extras.set(r.id, r);
      }
    }

    return rows.map((r) => mapServer(r, r.last_report_id ? extras.get(r.last_report_id) : undefined));
  },

  /** Historial de reportes de un servidor, del más reciente al más antiguo (sin el JSON). */
  async getServerReports(serverId: string, limit = 52): Promise<ServerReportSummary[]> {
    const { data, error } = await (supabase as any)
      .from('server_reports')
      .select(REPORT_SUMMARY_COLUMNS)
      .eq('server_id', serverId)
      .order('generated_at', { ascending: false })
      .limit(limit);

    if (error) throw error;
    return (data || []).map(mapReportSummary);
  },

  /** Reporte completo con su JSON, para la vista de auditoría. */
  async getReport(reportId: string): Promise<ServerReport> {
    const { data, error } = await (supabase as any)
      .from('server_reports')
      .select(`${REPORT_SUMMARY_COLUMNS}, data`)
      .eq('id', reportId)
      .single();

    if (error) throw error;
    return mapReport(data);
  },

  /** Registra un reporte ya leído como objeto JSON. */
  async processReport(json: any, source: ReportSource = 'MANUAL', fileName?: string): Promise<UploadResult> {
    const { data, error } = await (supabase as any).rpc('process_server_report', {
      p_data: json,
      p_source: source,
      p_file_name: fileName ?? null,
    });

    if (error) throw new Error(error.message || 'No se pudo registrar el reporte.');

    return {
      fileName: fileName || '',
      status: data?.status === 'duplicate' ? 'duplicate' : 'inserted',
      serverName: data?.server_name,
      generatedAt: data?.generated_at,
      isNewServer: !!data?.is_new_server,
    };
  },

  /**
   * Sube uno o varios archivos .json. Se procesan uno por uno y el error
   * de un archivo no detiene a los demás.
   */
  async uploadReportFiles(
    files: File[],
    onProgress?: (done: number, total: number) => void
  ): Promise<UploadResult[]> {
    const results: UploadResult[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const json = await readJsonFile(file);
        results.push(await serverMonitorService.processReport(json, 'MANUAL', file.name));
      } catch (err: any) {
        results.push({ fileName: file.name, status: 'error', error: err?.message || String(err) });
      }
      onProgress?.(i + 1, files.length);
    }
    return results;
  },

  /** Edita los campos administrables de un servidor (solo ADMIN). */
  async updateServer(id: string, params: { isActive?: boolean; notes?: string }): Promise<void> {
    const payload: Record<string, any> = {};
    if (params.isActive !== undefined) payload.is_active = params.isActive;
    if (params.notes !== undefined) payload.notes = params.notes.trim() || null;

    const { error } = await (supabase as any).from('monitored_servers').update(payload).eq('id', id);
    if (error) throw error;
  },

  /** Elimina un servidor y todo su historial (solo ADMIN). */
  async deleteServer(id: string): Promise<void> {
    const { error } = await (supabase as any).from('monitored_servers').delete().eq('id', id);
    if (error) throw error;
  },

  /** Elimina un reporte; la foto del servidor se recalcula con el anterior (solo ADMIN). */
  async deleteReport(id: string): Promise<void> {
    const { error } = await (supabase as any).from('server_reports').delete().eq('id', id);
    if (error) throw error;
  },

  /** Umbrales de alerta. Si no existen o hay error, devuelve los valores por defecto. */
  async getThresholds(): Promise<MonitoringThresholds> {
    try {
      const { data, error } = await (supabase as any)
        .from('system_settings')
        .select('value')
        .eq('key', THRESHOLDS_KEY)
        .maybeSingle();

      if (error || !data?.value) return { ...DEFAULT_THRESHOLDS };

      const v = data.value;
      return {
        uptimeWarningDays: toNumber(v.uptime_warning_days) ?? DEFAULT_THRESHOLDS.uptimeWarningDays,
        diskMinFreePct: toNumber(v.disk_min_free_pct) ?? DEFAULT_THRESHOLDS.diskMinFreePct,
        staleReportDays: toNumber(v.stale_report_days) ?? DEFAULT_THRESHOLDS.staleReportDays,
      };
    } catch (err) {
      console.warn('No se pudieron leer los umbrales de monitoreo (usando valores por defecto):', err);
      return { ...DEFAULT_THRESHOLDS };
    }
  },

  /** Guarda los umbrales de alerta (solo ADMIN). */
  async updateThresholds(t: MonitoringThresholds, userId?: string): Promise<void> {
    const { error } = await (supabase as any).from('system_settings').upsert(
      {
        key: THRESHOLDS_KEY,
        value: {
          uptime_warning_days: t.uptimeWarningDays,
          disk_min_free_pct: t.diskMinFreePct,
          stale_report_days: t.staleReportDays,
        },
        description: 'Umbrales de alerta del módulo Monitoreo de Servidores',
        updated_at: new Date().toISOString(),
        ...(userId ? { updated_by: userId } : {}),
      },
      { onConflict: 'key' }
    );
    if (error) throw error;
  },
};
