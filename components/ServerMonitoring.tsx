import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User, UserRole } from '../types';
import {
  serverMonitorService,
  MonitoredServer,
  MonitoringThresholds,
  DEFAULT_THRESHOLDS,
  ServerReport,
  ServerReportSummary,
  ReportDisk,
  ReportEventError,
  ReportProcess,
  UploadResult,
  needsReboot,
  isReportStale,
  isDiskLow,
  getAttackerIps,
  formatUptime,
} from '../services/serverMonitorService';

interface ServerMonitoringProps {
  user?: User | null;
}

type StatusFilter = 'ALL' | 'ALERTS' | 'OK' | 'STALE';
type AuditTab = 'general' | 'security' | 'events' | 'services' | 'network';

// ---------------------------------------------------------------
// Iconos
// ---------------------------------------------------------------
const Svg: React.FC<{ d: string; className?: string }> = ({ d, className = 'w-5 h-5' }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
  </svg>
);

const ICON = {
  server: 'M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01',
  alert: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
  refresh: 'M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15',
  shield: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z',
  upload: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12',
  search: 'M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z',
  close: 'M6 18L18 6M6 6l12 12',
  copy: 'M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z',
  trash: 'M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16',
  settings: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065zM15 12a3 3 0 11-6 0 3 3 0 016 0z',
  check: 'M5 13l4 4L19 7',
  file: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
  clock: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
};

// ---------------------------------------------------------------
// Utilidades de formato
// ---------------------------------------------------------------
const normalizeText = (text: string) =>
  text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/** Acepta ISO 8601, "/Date(ms)/" y el objeto de fecha de PowerShell 5.1. */
function parseDate(value: any): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'object') return parseDate(value.value ?? value.DateTime);
  const text = String(value).trim();
  const ms = text.match(/^\/Date\((-?\d+)([+-]\d{4})?\)\/$/);
  const date = ms ? new Date(Number(ms[1])) : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDateTime(value: any): string {
  const d = parseDate(value);
  if (!d) return value ? String(value) : '—';
  return d.toLocaleString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatDate(value: any): string {
  const d = parseDate(value);
  if (!d) return value ? String(value) : '—';
  return d.toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatNumber(value: any, decimals = 0): string {
  const n = typeof value === 'number' ? value : Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return '—';
  return n.toLocaleString('es-EC', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function daysSince(value: string | null): number | null {
  const d = parseDate(value);
  if (!d) return null;
  return Math.floor((Date.now() - d.getTime()) / (24 * 60 * 60 * 1000));
}

/** Color de una barra de uso: verde < 70 %, ámbar < 90 %, rojo desde 90 %. */
function usageColor(pct: number | null): string {
  if (pct === null) return 'bg-slate-300';
  if (pct >= 90) return 'bg-red-500';
  if (pct >= 70) return 'bg-amber-500';
  return 'bg-emerald-500';
}

// ---------------------------------------------------------------
// Componentes pequeños
// ---------------------------------------------------------------
const ProgressBar: React.FC<{ pct: number | null; colorClass: string }> = ({ pct, colorClass }) => (
  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
    <div
      className={`h-full rounded-full transition-all ${colorClass}`}
      style={{ width: `${Math.max(0, Math.min(100, pct ?? 0))}%` }}
    />
  </div>
);

const Badge: React.FC<{ tone: 'red' | 'amber' | 'green' | 'slate' | 'blue'; children: React.ReactNode }> = ({ tone, children }) => {
  const tones = {
    red: 'bg-red-50 text-red-700 border-red-200',
    amber: 'bg-amber-50 text-amber-700 border-amber-200',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    slate: 'bg-slate-100 text-slate-600 border-slate-200',
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${tones[tone]}`}>
      {children}
    </span>
  );
};

const KpiCard: React.FC<{ icon: string; label: string; value: string; hint?: string; tone: 'blue' | 'amber' | 'red' | 'violet' }> = ({
  icon,
  label,
  value,
  hint,
  tone,
}) => {
  const tones = {
    blue: 'bg-blue-50 text-blue-600',
    amber: 'bg-amber-50 text-amber-600',
    red: 'bg-red-50 text-red-600',
    violet: 'bg-violet-50 text-violet-600',
  };
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex items-center gap-4">
      <div className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${tones[tone]}`}>
        <Svg d={icon} className="w-6 h-6" />
      </div>
      <div className="min-w-0">
        <p className="text-sm text-slate-500">{label}</p>
        <p className="text-2xl font-bold text-slate-800">{value}</p>
        {hint && <p className="text-xs text-slate-400 truncate">{hint}</p>}
      </div>
    </div>
  );
};

const EmptyRow: React.FC<{ colSpan: number; text: string }> = ({ colSpan, text }) => (
  <tr>
    <td colSpan={colSpan} className="px-4 py-6 text-center text-sm text-slate-400">
      {text}
    </td>
  </tr>
);

const Th: React.FC<{ children: React.ReactNode; right?: boolean }> = ({ children, right }) => (
  <th className={`px-4 py-2.5 text-xs font-semibold text-slate-500 uppercase tracking-wide ${right ? 'text-right' : 'text-left'}`}>
    {children}
  </th>
);

const Td: React.FC<{ children: React.ReactNode; right?: boolean; mono?: boolean; className?: string }> = ({
  children,
  right,
  mono,
  className = '',
}) => (
  <td className={`px-4 py-2.5 text-sm text-slate-700 ${right ? 'text-right' : ''} ${mono ? 'font-mono' : ''} ${className}`}>
    {children}
  </td>
);

const TableCard: React.FC<{ title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode }> = ({
  title,
  subtitle,
  action,
  children,
}) => (
  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
    <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100 bg-slate-50">
      <div>
        <h4 className="font-semibold text-slate-800">{title}</h4>
        {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </div>
    <div className="overflow-x-auto">
      <table className="w-full">{children}</table>
    </div>
  </div>
);

const InfoItem: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div>
    <p className="text-xs text-slate-500">{label}</p>
    <p className="text-sm font-medium text-slate-800 break-words">{value || '—'}</p>
  </div>
);

// ---------------------------------------------------------------
// Tarjeta de servidor
// ---------------------------------------------------------------
const ServerCard: React.FC<{
  server: MonitoredServer;
  thresholds: MonitoringThresholds;
  onOpen: () => void;
  isAdmin: boolean;
  onDelete: () => void;
  deleting?: boolean;
}> = ({ server, thresholds, onOpen, isAdmin, onDelete, deleting }) => {
  const stale = isReportStale(server, thresholds);
  const reboot = needsReboot(server, thresholds);
  const uptimeHigh = (server.uptimeDays ?? 0) > thresholds.uptimeWarningDays;
  const age = daysSince(server.lastReportAt);
  const ramUsedGb =
    server.ramTotalGb !== null && server.ramFreeGb !== null ? server.ramTotalGb - server.ramFreeGb : null;

  return (
    <div
      className={`bg-white rounded-2xl border shadow-sm flex flex-col overflow-hidden ${
        server.overallStatus === 'CON_ALERTAS' ? 'border-amber-300' : 'border-slate-200'
      } ${server.isActive ? '' : 'opacity-60'}`}
    >
      {/* Cabecera */}
      <div className="p-5 border-b border-slate-100">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold text-slate-800 truncate" title={server.serverName}>
              {server.serverName}
            </h3>
            <p className="text-xs text-slate-500 font-mono">{server.primaryIp || 'Sin IP'}</p>
            <p className="text-xs text-slate-500 truncate" title={server.operatingSystem}>
              {server.operatingSystem || 'Sistema operativo desconocido'}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {server.overallStatus === 'CON_ALERTAS' ? (
              <Badge tone="amber">
                <span className="w-2 h-2 rounded-full bg-amber-500" /> {server.totalAlerts} alerta{server.totalAlerts === 1 ? '' : 's'}
              </Badge>
            ) : (
              <Badge tone="green">
                <span className="w-2 h-2 rounded-full bg-emerald-500" /> OK
              </Badge>
            )}
            {!server.isActive && <Badge tone="slate">Inactivo</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3 text-xs">
          <span className={stale ? 'text-red-600 font-semibold' : 'text-slate-500'}>
            Último reporte: {server.lastReportAt ? formatDate(server.lastReportAt) : 'nunca'}
            {age !== null && ` (hace ${age} día${age === 1 ? '' : 's'})`}
          </span>
          <span className={uptimeHigh ? 'text-amber-600 font-semibold' : 'text-slate-500'}>
            Uptime: {server.uptimeText || formatUptime(server.uptimeDays)}
          </span>
        </div>
      </div>

      {/* Medidores */}
      <div className="p-5 space-y-3 flex-1">
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="font-medium text-slate-600">CPU</span>
            <span className="text-slate-500">{formatNumber(server.cpuUsagePct, 1)} %</span>
          </div>
          <ProgressBar pct={server.cpuUsagePct} colorClass={usageColor(server.cpuUsagePct)} />
        </div>
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="font-medium text-slate-600">RAM</span>
            <span className="text-slate-500">
              {formatNumber(server.ramUsedPct, 1)} %
              {ramUsedGb !== null && ` · ${formatNumber(ramUsedGb, 1)} / ${formatNumber(server.ramTotalGb, 1)} GB`}
            </span>
          </div>
          <ProgressBar pct={server.ramUsedPct} colorClass={usageColor(server.ramUsedPct)} />
        </div>
        {server.disks.length > 0 ? (
          server.disks.map((disk: ReportDisk, i) => {
            const low = isDiskLow(disk, thresholds);
            const freePct = disk.libresPct ?? null;
            const usedPct = freePct !== null ? 100 - Number(freePct) : null;
            return (
              <div key={`${disk.unidad}-${i}`}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-slate-600">
                    Disco {disk.unidad}
                    {disk.etiqueta ? ` (${disk.etiqueta})` : ''}
                  </span>
                  <span className={low ? 'text-red-600 font-semibold' : 'text-slate-500'}>
                    {formatNumber(disk.libreGB, 1)} GB libres de {formatNumber(disk.totalGB, 1)} GB ({formatNumber(freePct, 1)} %)
                  </span>
                </div>
                <ProgressBar pct={usedPct} colorClass={low ? 'bg-red-500' : 'bg-blue-500'} />
              </div>
            );
          })
        ) : (
          <p className="text-xs text-slate-400">Sin información de discos.</p>
        )}

        {/* Alertas rápidas */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {stale && <Badge tone="red">Sin reporte hace más de {thresholds.staleReportDays} días</Badge>}
          {server.rebootPending && <Badge tone="amber">Reinicio pendiente</Badge>}
          {!server.rebootPending && reboot && <Badge tone="amber">Reinicio recomendado</Badge>}
          {server.stoppedServices > 0 && (
            <Badge tone="red">
              {server.stoppedServices} servicio{server.stoppedServices === 1 ? '' : 's'} detenido{server.stoppedServices === 1 ? '' : 's'}
            </Badge>
          )}
          {server.failedLogins > 0 && <Badge tone="red">{formatNumber(server.failedLogins)} intentos fallidos</Badge>}
        </div>
      </div>

      {/* Pie */}
      <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex items-center gap-2">
        <button
          onClick={onOpen}
          disabled={!server.lastReportId}
          className="flex-1 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition disabled:bg-slate-300 disabled:cursor-not-allowed"
        >
          Ver auditoría completa
        </button>
        {isAdmin && (
          <button
            onClick={onDelete}
            disabled={deleting}
            title="Eliminar servidor"
            aria-label={`Eliminar servidor ${server.serverName}`}
            className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-red-200 bg-white text-red-600 text-sm font-medium hover:bg-red-50 hover:border-red-300 transition disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          >
            <Svg d={ICON.trash} className="w-4 h-4" />
            <span className="hidden sm:inline">{deleting ? 'Eliminando...' : 'Eliminar'}</span>
          </button>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------
// Tablas reutilizables del detalle
// ---------------------------------------------------------------
const EventsTable: React.FC<{ title: string; rows: ReportEventError[] }> = ({ title, rows }) => (
  <TableCard title={title} subtitle={`${rows.length} tipo${rows.length === 1 ? '' : 's'} de error`}>
    <thead>
      <tr className="border-b border-slate-100">
        <Th right>Cantidad</Th>
        <Th>Event ID</Th>
        <Th>Origen</Th>
        <Th>Último</Th>
        <Th>Mensaje</Th>
      </tr>
    </thead>
    <tbody className="divide-y divide-slate-100">
      {rows.length === 0 ? (
        <EmptyRow colSpan={5} text="Sin errores registrados en el periodo." />
      ) : (
        rows.map((e, i) => (
          <tr key={i} className="align-top">
            <Td right className="font-semibold">{formatNumber(e.cantidad)}</Td>
            <Td mono>{e.eventoId ?? '—'}</Td>
            <Td>{e.origen || '—'}</Td>
            <Td className="whitespace-nowrap">{formatDateTime(e.ultimo)}</Td>
            <Td>
              <div className="max-w-xl max-h-24 overflow-y-auto text-xs whitespace-pre-wrap break-words text-slate-600">
                {e.mensaje || '—'}
              </div>
            </Td>
          </tr>
        ))
      )}
    </tbody>
  </TableCard>
);

const ProcessTable: React.FC<{ title: string; rows: ReportProcess[]; showCpu: boolean }> = ({ title, rows, showCpu }) => (
  <TableCard title={title}>
    <thead>
      <tr className="border-b border-slate-100">
        <Th>Proceso</Th>
        <Th right>PID</Th>
        {showCpu && <Th right>CPU (s)</Th>}
        <Th right>RAM (MB)</Th>
      </tr>
    </thead>
    <tbody className="divide-y divide-slate-100">
      {rows.length === 0 ? (
        <EmptyRow colSpan={showCpu ? 4 : 3} text="Sin datos." />
      ) : (
        rows.map((p, i) => (
          <tr key={i}>
            <Td className="font-medium">{p.proceso}</Td>
            <Td right mono>{p.id ?? '—'}</Td>
            {showCpu && <Td right>{formatNumber(p.cpuSegundos)}</Td>}
            <Td right>{formatNumber(p.ramMB)}</Td>
          </tr>
        ))
      )}
    </tbody>
  </TableCard>
);

// ---------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------
const ServerMonitoring: React.FC<ServerMonitoringProps> = ({ user }) => {
  const isAdmin = user?.role === UserRole.ADMIN;

  const [servers, setServers] = useState<MonitoredServer[]>([]);
  const [thresholds, setThresholds] = useState<MonitoringThresholds>(DEFAULT_THRESHOLDS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);

  // Filtros
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [showInactive, setShowInactive] = useState(false);

  // Auditoría
  const [auditServer, setAuditServer] = useState<MonitoredServer | null>(null);
  const [history, setHistory] = useState<ServerReportSummary[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [report, setReport] = useState<ServerReport | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [auditTab, setAuditTab] = useState<AuditTab>('general');

  // Carga de archivos
  const [showUpload, setShowUpload] = useState(false);
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ done: 0, total: 0 });
  const [uploadResults, setUploadResults] = useState<UploadResult[] | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Umbrales (ADMIN)
  const [showThresholds, setShowThresholds] = useState(false);
  const [thresholdDraft, setThresholdDraft] = useState<MonitoringThresholds>(DEFAULT_THRESHOLDS);
  const [savingThresholds, setSavingThresholds] = useState(false);
  const [deletingServerId, setDeletingServerId] = useState<string | null>(null);

  const showToast = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    setToast({ text, tone });
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [srv, thr] = await Promise.all([serverMonitorService.getServers(), serverMonitorService.getThresholds()]);
      setServers(srv);
      setThresholds(thr);
    } catch (err: any) {
      console.error('Error al cargar el monitoreo de servidores:', err);
      setError(
        err?.message?.includes('monitored_servers')
          ? 'No se encontraron las tablas del módulo. Ejecuta sql/create_server_monitoring_tables.sql en Supabase.'
          : err?.message || 'No se pudo cargar la información de los servidores.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ---------- Indicadores ----------
  const activeServers = useMemo(() => servers.filter((s) => s.isActive), [servers]);

  const kpis = useMemo(() => {
    const withAlerts = activeServers.filter((s) => s.overallStatus === 'CON_ALERTAS').length;
    const reboots = activeServers.filter((s) => needsReboot(s, thresholds)).length;
    const stale = activeServers.filter((s) => isReportStale(s, thresholds)).length;
    const attacks = activeServers.reduce((sum, s) => sum + (s.failedLogins || 0), 0);
    return { total: activeServers.length, withAlerts, reboots, stale, attacks };
  }, [activeServers, thresholds]);

  const filteredServers = useMemo(() => {
    const q = normalizeText(search);
    return servers
      .filter((s) => showInactive || s.isActive)
      .filter((s) => {
        if (statusFilter === 'ALERTS') return s.overallStatus === 'CON_ALERTAS';
        if (statusFilter === 'OK') return s.overallStatus === 'OK';
        if (statusFilter === 'STALE') return isReportStale(s, thresholds);
        return true;
      })
      .filter((s) => {
        if (!q) return true;
        return [s.serverName, s.primaryIp, s.operatingSystem, s.domain].some((v) => normalizeText(v || '').includes(q));
      })
      .sort((a, b) => {
        // Primero los que requieren atención
        const score = (s: MonitoredServer) =>
          (isReportStale(s, thresholds) ? 2 : 0) + (s.overallStatus === 'CON_ALERTAS' ? 1 : 0);
        return score(b) - score(a) || a.serverName.localeCompare(b.serverName);
      });
  }, [servers, search, statusFilter, showInactive, thresholds]);

  // ---------- Auditoría ----------
  const loadReport = useCallback(async (reportId: string) => {
    setSelectedReportId(reportId);
    setLoadingReport(true);
    try {
      setReport(await serverMonitorService.getReport(reportId));
    } catch (err: any) {
      setReport(null);
      showToast(err?.message || 'No se pudo cargar el reporte.', 'error');
    } finally {
      setLoadingReport(false);
    }
  }, [showToast]);

  const openAudit = async (server: MonitoredServer) => {
    setAuditServer(server);
    setAuditTab('general');
    setHistory([]);
    setReport(null);
    if (server.lastReportId) loadReport(server.lastReportId);
    try {
      setHistory(await serverMonitorService.getServerReports(server.id));
    } catch (err) {
      console.warn('No se pudo cargar el historial del servidor:', err);
    }
  };

  const closeAudit = () => {
    setAuditServer(null);
    setReport(null);
    setHistory([]);
    setSelectedReportId(null);
  };

  const copyAttackerIps = async () => {
    if (!report) return;
    const ips = getAttackerIps(report.data);
    if (ips.length === 0) {
      showToast('No hay IPs de origen para copiar.', 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(ips.join('\n'));
      showToast(`${ips.length} IP${ips.length === 1 ? '' : 's'} copiada${ips.length === 1 ? '' : 's'} al portapapeles.`);
    } catch {
      showToast('No se pudo copiar al portapapeles.', 'error');
    }
  };

  const handleDeleteReport = async () => {
    if (!report || !auditServer) return;
    if (!window.confirm(`¿Eliminar el reporte del ${formatDateTime(report.generatedAt)}? Esta acción no se puede deshacer.`)) return;
    try {
      await serverMonitorService.deleteReport(report.id);
      showToast('Reporte eliminado.');
      const remaining = await serverMonitorService.getServerReports(auditServer.id);
      setHistory(remaining);
      if (remaining.length > 0) loadReport(remaining[0].id);
      else closeAudit();
      loadData();
    } catch (err: any) {
      showToast(err?.message || 'No se pudo eliminar el reporte.', 'error');
    }
  };

  const handleToggleActive = async () => {
    if (!auditServer) return;
    try {
      await serverMonitorService.updateServer(auditServer.id, { isActive: !auditServer.isActive });
      setAuditServer({ ...auditServer, isActive: !auditServer.isActive });
      showToast(auditServer.isActive ? 'Servidor desactivado.' : 'Servidor activado.');
      loadData();
    } catch (err: any) {
      showToast(err?.message || 'No se pudo actualizar el servidor.', 'error');
    }
  };

  const handleDeleteServer = async (target: MonitoredServer | null = auditServer) => {
    if (!isAdmin || !target) return;
    if (
      !window.confirm(
        `¿Eliminar el servidor ${target.serverName} y TODO su historial de reportes? Esta acción no se puede deshacer.`
      )
    )
      return;
    setDeletingServerId(target.id);
    try {
      await serverMonitorService.deleteServer(target.id);
      showToast(`Servidor ${target.serverName} eliminado.`);
      if (auditServer?.id === target.id) closeAudit();
      loadData();
    } catch (err: any) {
      showToast(err?.message || 'No se pudo eliminar el servidor.', 'error');
    } finally {
      setDeletingServerId(null);
    }
  };

  // ---------- Carga de archivos ----------
  const openUpload = () => {
    setUploadFiles([]);
    setUploadResults(null);
    setUploadProgress({ done: 0, total: 0 });
    setShowUpload(true);
  };

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const json = Array.from(list).filter((f) => f.name.toLowerCase().endsWith('.json'));
    if (json.length < list.length) showToast('Solo se aceptan archivos .json.', 'error');
    setUploadResults(null);
    setUploadFiles((prev) => {
      const names = new Set(prev.map((f) => f.name));
      return [...prev, ...json.filter((f) => !names.has(f.name))];
    });
  };

  const handleUpload = async () => {
    if (uploadFiles.length === 0) return;
    setUploading(true);
    setUploadProgress({ done: 0, total: uploadFiles.length });
    try {
      const results = await serverMonitorService.uploadReportFiles(uploadFiles, (done, total) =>
        setUploadProgress({ done, total })
      );
      setUploadResults(results);
      setUploadFiles([]);
      if (results.some((r) => r.status === 'inserted')) loadData();
    } finally {
      setUploading(false);
    }
  };

  // ---------- Umbrales ----------
  const openThresholds = () => {
    setThresholdDraft(thresholds);
    setShowThresholds(true);
  };

  const handleSaveThresholds = async () => {
    const t = thresholdDraft;
    if (t.uptimeWarningDays <= 0 || t.staleReportDays <= 0 || t.diskMinFreePct <= 0 || t.diskMinFreePct >= 100) {
      showToast('Revisa los valores: deben ser mayores a 0 y el % de disco menor a 100.', 'error');
      return;
    }
    setSavingThresholds(true);
    try {
      await serverMonitorService.updateThresholds(t, user?.id);
      setThresholds(t);
      setShowThresholds(false);
      showToast('Umbrales actualizados.');
    } catch (err: any) {
      showToast(err?.message || 'No se pudieron guardar los umbrales.', 'error');
    } finally {
      setSavingThresholds(false);
    }
  };

  // Cerrar modales con Escape y bloquear el scroll del fondo
  const anyModalOpen = !!auditServer || showUpload || showThresholds;
  useEffect(() => {
    if (!anyModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showThresholds) setShowThresholds(false);
      else if (showUpload && !uploading) setShowUpload(false);
      else if (auditServer) closeAudit();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [anyModalOpen, showThresholds, showUpload, uploading, auditServer]);

  // ---------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------
  const data = report?.data;
  const attackerIps = data ? getAttackerIps(data) : [];

  const auditTabs: { id: AuditTab; label: string; count?: number }[] = data
    ? [
        { id: 'general', label: 'General y Discos' },
        { id: 'security', label: 'Seguridad', count: data.iniciosSesionFallidos.length },
        { id: 'events', label: 'Eventos Críticos', count: data.erroresLogSistema.length + data.erroresLogAplicacion.length },
        { id: 'services', label: 'Servicios y Procesos', count: data.serviciosDetenidos.length },
        { id: 'network', label: 'Red, Updates y Backup' },
      ]
    : [];

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Cabecera */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <Svg d={ICON.server} className="w-6 h-6" /> Monitoreo de Servidores
          </h1>
          <p className="text-slate-500 text-sm">
            Reportes semanales de salud, rendimiento y seguridad de los servidores Windows.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isAdmin && (
            <button
              onClick={openThresholds}
              className="flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition"
            >
              <Svg d={ICON.settings} className="w-4 h-4" /> Umbrales
            </button>
          )}
          <button
            onClick={loadData}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition disabled:opacity-50"
          >
            <Svg d={ICON.refresh} className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Actualizar
          </button>
          {isAdmin && (
            <button
              onClick={openUpload}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition"
            >
              <Svg d={ICON.upload} className="w-4 h-4" /> Subir reporte JSON
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2">
          <Svg d={ICON.alert} className="w-5 h-5 shrink-0" /> {error}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          icon={ICON.server}
          tone="blue"
          label="Servidores monitoreados"
          value={formatNumber(kpis.total)}
          hint={kpis.stale > 0 ? `${kpis.stale} sin reporte reciente` : 'Todos reportando'}
        />
        <KpiCard icon={ICON.alert} tone="amber" label="Servidores con alertas" value={formatNumber(kpis.withAlerts)} />
        <KpiCard
          icon={ICON.refresh}
          tone="violet"
          label="Reinicios pendientes"
          value={formatNumber(kpis.reboots)}
          hint={`Pendiente o uptime > ${thresholds.uptimeWarningDays} días`}
        />
        <KpiCard
          icon={ICON.shield}
          tone="red"
          label="Intentos de acceso fallidos"
          value={formatNumber(kpis.attacks)}
          hint="Suma del último reporte de cada servidor"
        />
      </div>

      {/* Filtros */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col lg:flex-row gap-3 lg:items-center">
        <div className="relative flex-1">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
            <Svg d={ICON.search} className="w-4 h-4" />
          </span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, IP, sistema operativo o dominio..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['ALL', 'Todos'],
              ['ALERTS', 'Con alertas'],
              ['OK', 'OK'],
              ['STALE', 'Sin reporte'],
            ] as [StatusFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setStatusFilter(id)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                statusFilter === id ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="rounded border-slate-300"
          />
          Mostrar inactivos
        </label>
      </div>

      {/* Grid de servidores */}
      {loading ? (
        <div className="py-16 text-center text-slate-400">Cargando servidores...</div>
      ) : servers.length === 0 && !error ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-3">
            <Svg d={ICON.server} className="w-7 h-7" />
          </div>
          <h3 className="font-semibold text-slate-800">Aún no hay servidores registrados</h3>
          {isAdmin ? (
            <>
              <p className="text-sm text-slate-500 mt-1 mb-4">
                Sube el primer archivo <span className="font-mono">Reporte_*.json</span> y el servidor se registrará automáticamente.
              </p>
              <button
                onClick={openUpload}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition"
              >
                Subir reporte JSON
              </button>
            </>
          ) : (
            <p className="text-sm text-slate-500 mt-1">
              Los servidores aparecerán aquí cuando un administrador cargue sus reportes.
            </p>
          )}
        </div>
      ) : filteredServers.length === 0 ? (
        <div className="py-12 text-center text-slate-400 text-sm">Ningún servidor coincide con los filtros.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-5">
          {filteredServers.map((s) => (
            <ServerCard
              key={s.id}
              server={s}
              thresholds={thresholds}
              onOpen={() => openAudit(s)}
              isAdmin={isAdmin}
              onDelete={() => handleDeleteServer(s)}
              deleting={deletingServerId === s.id}
            />
          ))}
        </div>
      )}

      {/* ============================================================
          MODAL: Auditoría del servidor
          ============================================================ */}
      {auditServer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-fadeIn"
          onClick={closeAudit}
        >
          <div
            className="bg-slate-50 rounded-2xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera del modal */}
            <div className="bg-white px-6 py-4 border-b border-slate-200">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-xl font-bold text-slate-800">{auditServer.serverName}</h2>
                    {report &&
                      (report.overallStatus === 'CON_ALERTAS' ? (
                        <Badge tone="amber">Con alertas</Badge>
                      ) : (
                        <Badge tone="green">OK</Badge>
                      ))}
                    {!auditServer.isActive && <Badge tone="slate">Inactivo</Badge>}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {auditServer.primaryIp || 'Sin IP'} · {auditServer.operatingSystem || '—'}
                    {report?.periodFrom &&
                      ` · Periodo: ${formatDate(report.periodFrom)} al ${formatDate(report.periodTo)}`}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={selectedReportId || ''}
                    onChange={(e) => loadReport(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    title="Reportes de semanas anteriores"
                  >
                    {history.length === 0 && selectedReportId && <option value={selectedReportId}>Último reporte</option>}
                    {history.map((h, i) => (
                      <option key={h.id} value={h.id}>
                        {formatDateTime(h.generatedAt)}
                        {i === 0 ? ' (último)' : ''}
                        {h.overallStatus === 'CON_ALERTAS' ? ` · ${h.totalAlerts} alertas` : ' · OK'}
                      </option>
                    ))}
                  </select>
                  <button onClick={closeAudit} className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                    <Svg d={ICON.close} />
                  </button>
                </div>
              </div>

              {/* Pestañas */}
              {data && (
                <div className="flex gap-1 mt-4 overflow-x-auto -mb-4">
                  {auditTabs.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setAuditTab(t.id)}
                      className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition ${
                        auditTab === t.id
                          ? 'border-blue-600 text-blue-600'
                          : 'border-transparent text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {t.label}
                      {t.count !== undefined && t.count > 0 && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs">{t.count}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Contenido */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {loadingReport || !data ? (
                <div className="py-16 text-center text-slate-400">
                  {loadingReport ? 'Cargando reporte...' : 'No se pudo cargar el reporte.'}
                </div>
              ) : (
                <>
                  {/* ---------- 1. General y Discos ---------- */}
                  {auditTab === 'general' && (
                    <>
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5">
                          <h4 className="font-semibold text-slate-800 mb-4">Ficha técnica</h4>
                          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                            <InfoItem label="Sistema operativo" value={data.sistema.sistemaOperativo} />
                            <InfoItem label="Versión" value={data.sistema.version} />
                            <InfoItem label="Dominio" value={data.sistema.dominio} />
                            <InfoItem label="Fabricante" value={data.sistema.fabricante} />
                            <InfoItem label="Modelo" value={data.sistema.modelo} />
                            <InfoItem label="Procesador" value={data.sistema.procesador} />
                            <InfoItem label="Núcleos lógicos" value={formatNumber(data.sistema.nucleosLogicos)} />
                            <InfoItem
                              label="RAM"
                              value={`${formatNumber(data.rendimiento.ramUsadaPct, 1)} % usada · ${formatNumber(
                                data.rendimiento.ramLibreGB,
                                1
                              )} GB libres de ${formatNumber(data.rendimiento.ramTotalGB ?? data.sistema.ramTotalGB, 1)} GB`}
                            />
                            <InfoItem label="CPU actual" value={`${formatNumber(data.rendimiento.cpuUsoActualPct, 1)} %`} />
                            <InfoItem label="Último reinicio" value={formatDateTime(data.sistema.ultimoReinicio)} />
                            <InfoItem
                              label="Uptime"
                              value={
                                <span
                                  className={
                                    (report!.uptimeDays ?? 0) > thresholds.uptimeWarningDays ? 'text-amber-600 font-semibold' : ''
                                  }
                                >
                                  {data.sistema.uptimeTexto || formatUptime(report!.uptimeDays)}
                                </span>
                              }
                            />
                            <InfoItem
                              label="Reinicio pendiente"
                              value={
                                data.reinicioPendiente ? (
                                  <span className="text-amber-600 font-semibold">Sí</span>
                                ) : (
                                  'No'
                                )
                              }
                            />
                          </div>
                        </div>

                        <div className="bg-white rounded-xl border border-slate-200 p-5">
                          <h4 className="font-semibold text-slate-800 mb-3">
                            Alertas del reporte{' '}
                            <span className="text-slate-400 font-normal">({data.resumen.alertas.length})</span>
                          </h4>
                          {data.resumen.alertas.length === 0 ? (
                            <p className="text-sm text-emerald-600 flex items-center gap-2">
                              <Svg d={ICON.check} className="w-4 h-4" /> Sin alertas en este periodo.
                            </p>
                          ) : (
                            <ul className="space-y-2">
                              {data.resumen.alertas.map((a, i) => (
                                <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                                  <span className="text-amber-500 mt-0.5">
                                    <Svg d={ICON.alert} className="w-4 h-4" />
                                  </span>
                                  {a}
                                </li>
                              ))}
                            </ul>
                          )}
                          <div className="mt-4 pt-4 border-t border-slate-100 text-xs text-slate-500 space-y-1">
                            <p>Generado: {formatDateTime(report!.generatedAt)}</p>
                            <p>
                              Carga: {report!.source === 'MANUAL' ? 'manual' : report!.source}
                              {report!.fileName && ` · ${report!.fileName}`}
                            </p>
                            {data.metadata.version && <p>Versión del script: {data.metadata.version}</p>}
                          </div>
                        </div>
                      </div>

                      <TableCard title="Unidades de disco">
                        <thead>
                          <tr className="border-b border-slate-100">
                            <Th>Unidad</Th>
                            <Th>Etiqueta</Th>
                            <Th right>Total (GB)</Th>
                            <Th right>Libre (GB)</Th>
                            <Th>% libre</Th>
                            <Th>Estado</Th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.discos.length === 0 ? (
                            <EmptyRow colSpan={6} text="Sin información de discos." />
                          ) : (
                            data.discos.map((d, i) => {
                              const low = isDiskLow(d, thresholds);
                              return (
                                <tr key={i}>
                                  <Td className="font-semibold">{d.unidad}</Td>
                                  <Td>{d.etiqueta || '—'}</Td>
                                  <Td right>{formatNumber(d.totalGB, 1)}</Td>
                                  <Td right>{formatNumber(d.libreGB, 1)}</Td>
                                  <Td>
                                    <div className="flex items-center gap-2 min-w-[140px]">
                                      <div className="flex-1">
                                        <ProgressBar
                                          pct={d.libresPct !== undefined ? 100 - Number(d.libresPct) : null}
                                          colorClass={low ? 'bg-red-500' : 'bg-blue-500'}
                                        />
                                      </div>
                                      <span className={`text-xs ${low ? 'text-red-600 font-semibold' : 'text-slate-500'}`}>
                                        {formatNumber(d.libresPct, 1)} %
                                      </span>
                                    </div>
                                  </Td>
                                  <Td>
                                    {low ? (
                                      <Badge tone="red">Poco espacio</Badge>
                                    ) : (
                                      <Badge tone={d.estado && d.estado !== 'OK' ? 'amber' : 'green'}>{d.estado || 'OK'}</Badge>
                                    )}
                                  </Td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </TableCard>
                    </>
                  )}

                  {/* ---------- 2. Seguridad ---------- */}
                  {auditTab === 'security' && (
                    <TableCard
                      title="Inicios de sesión fallidos"
                      subtitle={`${formatNumber(report!.failedLogins)} intentos en total · ${attackerIps.length} IP${
                        attackerIps.length === 1 ? '' : 's'
                      } de origen`}
                      action={
                        <button
                          onClick={copyAttackerIps}
                          disabled={attackerIps.length === 0}
                          className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition disabled:bg-slate-300"
                        >
                          <Svg d={ICON.copy} className="w-4 h-4" /> Copiar lista de IPs atacantes
                        </button>
                      }
                    >
                      <thead>
                        <tr className="border-b border-slate-100">
                          <Th right>Intentos</Th>
                          <Th>Usuario</Th>
                          <Th>IP de origen</Th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.iniciosSesionFallidos.length === 0 ? (
                          <EmptyRow colSpan={3} text="No se registraron inicios de sesión fallidos." />
                        ) : (
                          [...data.iniciosSesionFallidos]
                            .sort((a, b) => (Number(b.intentos) || 0) - (Number(a.intentos) || 0))
                            .map((f, i) => (
                              <tr key={i}>
                                <Td right className="font-semibold text-red-600">{formatNumber(f.intentos)}</Td>
                                <Td>{f.usuario || '—'}</Td>
                                <Td mono>{f.ipOrigen || '—'}</Td>
                              </tr>
                            ))
                        )}
                      </tbody>
                    </TableCard>
                  )}

                  {/* ---------- 3. Eventos críticos ---------- */}
                  {auditTab === 'events' && (
                    <>
                      <EventsTable title="Log de Sistema" rows={data.erroresLogSistema} />
                      <EventsTable title="Log de Aplicación" rows={data.erroresLogAplicacion} />
                    </>
                  )}

                  {/* ---------- 4. Servicios y procesos ---------- */}
                  {auditTab === 'services' && (
                    <>
                      <TableCard
                        title="Servicios automáticos detenidos"
                        subtitle="Servicios con inicio automático que no se están ejecutando"
                      >
                        <thead>
                          <tr className="border-b border-slate-100">
                            <Th>Nombre</Th>
                            <Th>Nombre mostrado</Th>
                            <Th>Estado</Th>
                            <Th>Cuenta</Th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.serviciosDetenidos.length === 0 ? (
                            <EmptyRow colSpan={4} text="Todos los servicios automáticos están en ejecución." />
                          ) : (
                            data.serviciosDetenidos.map((s, i) => (
                              <tr key={i}>
                                <Td mono>{s.nombre}</Td>
                                <Td>{s.nombreMostrado || '—'}</Td>
                                <Td>
                                  <Badge tone="red">{s.estado || 'Stopped'}</Badge>
                                </Td>
                                <Td className="text-xs">{s.cuenta || '—'}</Td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </TableCard>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        <ProcessTable title="Top procesos por CPU" rows={data.topProcesosCpu} showCpu />
                        <ProcessTable title="Top procesos por RAM" rows={data.topProcesosRam} showCpu={false} />
                      </div>
                    </>
                  )}

                  {/* ---------- 5. Red, updates y backup ---------- */}
                  {auditTab === 'network' && (
                    <>
                      <TableCard title="Interfaces de red">
                        <thead>
                          <tr className="border-b border-slate-100">
                            <Th>Interfaz</Th>
                            <Th>IPv4</Th>
                            <Th>Gateway</Th>
                            <Th>DNS</Th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.red.length === 0 ? (
                            <EmptyRow colSpan={4} text="Sin información de red." />
                          ) : (
                            data.red.map((n, i) => (
                              <tr key={i} className="align-top">
                                <Td className="font-medium">{n.interfaz || '—'}</Td>
                                <Td mono className="text-xs">{n.ipv4.length ? n.ipv4.join(', ') : '—'}</Td>
                                <Td mono className="text-xs">{n.gateway.length ? n.gateway.join(', ') : '—'}</Td>
                                <Td mono className="text-xs">{n.dns.length ? n.dns.join(', ') : '—'}</Td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </TableCard>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        <TableCard
                          title="Actualizaciones instaladas"
                          subtitle={`${data.actualizacionesInstaladas.length} en el periodo`}
                        >
                          <thead>
                            <tr className="border-b border-slate-100">
                              <Th>KB</Th>
                              <Th>Descripción</Th>
                              <Th>Fecha</Th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {data.actualizacionesInstaladas.length === 0 ? (
                              <EmptyRow colSpan={3} text="No se instalaron actualizaciones en el periodo." />
                            ) : (
                              data.actualizacionesInstaladas.map((u, i) => (
                                <tr key={i}>
                                  <Td mono>{u.kb || '—'}</Td>
                                  <Td>
                                    {u.descripcion || '—'}
                                    {u.instaladoPor && <p className="text-xs text-slate-400">{u.instaladoPor}</p>}
                                  </Td>
                                  <Td className="whitespace-nowrap">{formatDate(u.fecha)}</Td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </TableCard>
                        <TableCard title="Windows Server Backup">
                          <thead>
                            <tr className="border-b border-slate-100">
                              <Th>Fecha</Th>
                              <Th>Resultado</Th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {data.backup.length === 0 ? (
                              <EmptyRow colSpan={2} text="Sin información de Windows Server Backup." />
                            ) : (
                              data.backup.map((b, i) => {
                                const ok = /correct|success|exito|éxito|ok/i.test(b.resultado || '');
                                return (
                                  <tr key={i}>
                                    <Td className="whitespace-nowrap">{formatDateTime(b.fecha)}</Td>
                                    <Td>
                                      <Badge tone={ok ? 'green' : 'red'}>{b.resultado || '—'}</Badge>
                                    </Td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </TableCard>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>

            {/* Acciones de administrador */}
            {isAdmin && (
              <div className="bg-white px-6 py-3 border-t border-slate-200 flex flex-wrap justify-end gap-2">
                <button
                  onClick={handleToggleActive}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm text-slate-700 hover:bg-slate-50 transition"
                >
                  {auditServer.isActive ? 'Desactivar servidor' : 'Activar servidor'}
                </button>
                <button
                  onClick={handleDeleteReport}
                  disabled={!report}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 text-sm text-red-600 hover:bg-red-50 transition disabled:opacity-50"
                >
                  <Svg d={ICON.trash} className="w-4 h-4" /> Eliminar este reporte
                </button>
                <button
                  onClick={() => handleDeleteServer(auditServer)}
                  disabled={deletingServerId === auditServer.id}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-sm text-white hover:bg-red-700 transition disabled:opacity-50"
                >
                  <Svg d={ICON.trash} className="w-4 h-4" />{' '}
                  {deletingServerId === auditServer.id ? 'Eliminando...' : 'Eliminar servidor'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================
          MODAL: Subir reportes JSON
          ============================================================ */}
      {showUpload && isAdmin && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-fadeIn"
          onClick={() => !uploading && setShowUpload(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center p-6 border-b border-slate-200">
              <div>
                <h2 className="text-xl font-bold text-slate-800">Subir reporte JSON</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Archivos <span className="font-mono">Reporte_*.json</span> generados por Reporte-Semanal-Servidor.ps1
                </p>
              </div>
              <button
                onClick={() => setShowUpload(false)}
                disabled={uploading}
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-50"
              >
                <Svg d={ICON.close} />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  if (!uploading) addFiles(e.dataTransfer.files);
                }}
                onClick={() => !uploading && fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition ${
                  dragOver ? 'border-blue-500 bg-blue-50' : 'border-slate-300 hover:border-blue-400 hover:bg-slate-50'
                }`}
              >
                <div className="w-12 h-12 mx-auto rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center mb-2">
                  <Svg d={ICON.upload} className="w-6 h-6" />
                </div>
                <p className="text-sm font-medium text-slate-700">Arrastra los archivos aquí o haz clic para seleccionarlos</p>
                <p className="text-xs text-slate-400 mt-1">Puedes subir varios a la vez. Los duplicados se omiten.</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>

              {uploadFiles.length > 0 && (
                <ul className="space-y-1.5">
                  {uploadFiles.map((f) => (
                    <li
                      key={f.name}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-sm"
                    >
                      <span className="flex items-center gap-2 min-w-0 text-slate-700">
                        <Svg d={ICON.file} className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className="truncate">{f.name}</span>
                        <span className="text-xs text-slate-400 shrink-0">{formatNumber(f.size / 1024, 1)} KB</span>
                      </span>
                      {!uploading && (
                        <button
                          onClick={() => setUploadFiles((prev) => prev.filter((x) => x.name !== f.name))}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Svg d={ICON.close} className="w-4 h-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {uploading && (
                <div>
                  <div className="flex justify-between text-xs text-slate-500 mb-1">
                    <span>Procesando...</span>
                    <span>
                      {uploadProgress.done} / {uploadProgress.total}
                    </span>
                  </div>
                  <ProgressBar
                    pct={uploadProgress.total ? (uploadProgress.done / uploadProgress.total) * 100 : 0}
                    colorClass="bg-blue-600"
                  />
                </div>
              )}

              {uploadResults && (
                <div className="space-y-1.5">
                  <p className="text-sm font-semibold text-slate-700">
                    Resultado: {uploadResults.filter((r) => r.status === 'inserted').length} registrado(s),{' '}
                    {uploadResults.filter((r) => r.status === 'duplicate').length} duplicado(s),{' '}
                    {uploadResults.filter((r) => r.status === 'error').length} con error
                  </p>
                  {uploadResults.map((r, i) => (
                    <div
                      key={i}
                      className={`px-3 py-2 rounded-lg border text-sm ${
                        r.status === 'inserted'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : r.status === 'duplicate'
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-red-50 border-red-200 text-red-800'
                      }`}
                    >
                      <p className="font-medium truncate">{r.fileName}</p>
                      <p className="text-xs">
                        {r.status === 'inserted' &&
                          `Registrado: ${r.serverName} · ${formatDateTime(r.generatedAt)}${r.isNewServer ? ' · servidor nuevo' : ''}`}
                        {r.status === 'duplicate' && `Ya estaba registrado: ${r.serverName} · ${formatDateTime(r.generatedAt)}`}
                        {r.status === 'error' && r.error}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 px-6 py-4 border-t border-slate-200 bg-slate-50">
              <button
                onClick={() => setShowUpload(false)}
                disabled={uploading}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {uploadResults ? 'Cerrar' : 'Cancelar'}
              </button>
              <button
                onClick={handleUpload}
                disabled={uploading || uploadFiles.length === 0}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition disabled:bg-slate-300 disabled:cursor-not-allowed"
              >
                {uploading
                  ? 'Subiendo...'
                  : `Subir ${uploadFiles.length > 0 ? uploadFiles.length : ''} archivo${uploadFiles.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          MODAL: Umbrales (ADMIN)
          ============================================================ */}
      {showThresholds && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-fadeIn"
          onClick={() => setShowThresholds(false)}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center p-6 border-b border-slate-200">
              <div>
                <h2 className="text-xl font-bold text-slate-800">Umbrales de alerta</h2>
                <p className="text-xs text-slate-500 mt-0.5">Se aplican a todos los servidores.</p>
              </div>
              <button onClick={() => setShowThresholds(false)} className="p-2 rounded-lg text-slate-400 hover:bg-slate-100">
                <Svg d={ICON.close} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {(
                [
                  ['uptimeWarningDays', 'Uptime máximo recomendado (días)', 'Pasado este tiempo sin reiniciar, se sugiere reinicio.'],
                  ['diskMinFreePct', 'Espacio libre mínimo en disco (%)', 'Por debajo de este valor el disco se marca en rojo.'],
                  ['staleReportDays', 'Días sin reporte', 'Si un servidor no reporta en este plazo, se marca como "Sin reporte".'],
                ] as [keyof MonitoringThresholds, string, string][]
              ).map(([key, label, help]) => (
                <div key={key}>
                  <label className="block text-sm font-medium text-slate-700 mb-1">{label}</label>
                  <input
                    type="number"
                    min={1}
                    value={thresholdDraft[key]}
                    onChange={(e) => setThresholdDraft({ ...thresholdDraft, [key]: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <p className="text-xs text-slate-400 mt-1">{help}</p>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-slate-200 bg-slate-50">
              <button
                onClick={() => setShowThresholds(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveThresholds}
                disabled={savingThresholds}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:bg-slate-300"
              >
                {savingThresholds ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Aviso flotante */}
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-[60] px-4 py-3 rounded-xl shadow-lg text-sm font-medium flex items-center gap-2 animate-fadeIn ${
            toast.tone === 'ok' ? 'bg-slate-800 text-white' : 'bg-red-600 text-white'
          }`}
        >
          <Svg d={toast.tone === 'ok' ? ICON.check : ICON.alert} className="w-4 h-4" />
          {toast.text}
        </div>
      )}
    </div>
  );
};

export default ServerMonitoring;
