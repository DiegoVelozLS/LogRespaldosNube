
import React, { useState, useEffect } from 'react';
import { User, UserRole, ROLE_LABELS } from './types';
import { APP_VERSION } from './constants';
import { supabaseDataService } from './services/supabaseDataService';
import { supabase } from './services/supabaseClient';
import { favoritesService } from './utils/favoritesService';
import { DashboardIcon, CheckIcon, AdminIcon, AlertIcon, ClockIcon, UserCircleIcon } from './components/Icons';
import Home from './components/Home';
import Announcements from './components/Announcements';
import DocumentRepository from './components/DocumentRepository';
import EmployeeDirectory from './components/EmployeeDirectory';
import Dashboard from './components/Dashboard';
import BackupRegistration from './components/BackupRegistration';
import AdminPanel from './components/AdminPanel';
import AccountProfile from './components/AccountProfile';
import MonthlyReport from './components/MonthlyReport';
import ClientDirectory from './components/ClientDirectory';
import PasswordManager from './components/PasswordManager';
import VpnManagement from './components/VpnManagement';
import BackupFtpLogs from './components/BackupFtpLogs';
import BackupFtpExplorer from './components/BackupFtpExplorer';
import SyncCleanLogs from './components/SyncCleanLogs';
import ServerMonitoring from './components/ServerMonitoring';
import { systemSettingsService, ScheduleModuleVisibility } from './services/systemSettingsService';

type TabType = 'home' | 'announcements' | 'documents' | 'employees' | 'backups' | 'register' | 'admin' | 'stats' | 'profile' | 'reports' | 'clients' | 'password-manager' | 'vpn' | 'backup-logs' | 'ftp-explorer' | 'sync-clean-logs' | 'server-monitoring';

const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<TabType>('home');
  const [pendingAlerts, setPendingAlerts] = useState<number>(0);
  const [selectedTaskId, setSelectedTaskId] = useState<string | undefined>(undefined);
  const [selectedAnnouncementId, setSelectedAnnouncementId] = useState<string | undefined>(undefined);
  const [documentNavigation, setDocumentNavigation] = useState<{ categoryId?: string; categoryName?: string; documentId?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [modulesVisibility, setModulesVisibility] = useState<ScheduleModuleVisibility>({
    module_backups_panel: true,
    module_backups_register: true,
    module_backups_reports: true,
  });

  useEffect(() => {
    let isMounted = true;
    let isProcessing = false;
    let hasLoadedInitialUser = false;

    const loadUser = async () => {
      if (isProcessing) return;
      isProcessing = true;
      
      try {
        const savedUser = await supabaseDataService.getCurrentUser();
        if (isMounted && savedUser) {
          setUser(savedUser);
          
          // Intentar refrescar el token de Google en background
          // para asegurar que esté actualizado
          try {
            const token = await supabaseDataService.getGoogleToken();
            if (!token) {
              console.log('Intentando refrescar token de Google...');
              await supabaseDataService.refreshGoogleToken();
            }
          } catch (tokenError) {
            console.warn('No se pudo refrescar token de Google:', tokenError);
            // No es crítico, el usuario puede reconectar en DocumentRepository
          }
          setActiveTab('home');
          hasLoadedInitialUser = true;
          // Sincronizar favoritos desde Supabase en background
          favoritesService.syncFromSupabase();
          // Cargar visibilidad de módulos de tareas programadas
          try {
            const visibility = await systemSettingsService.getScheduleModulesVisibility();
            if (isMounted) setModulesVisibility(visibility);
          } catch (vErr) {
            console.warn('Error cargando visibilidad de módulos:', vErr);
          }
          const tasksToday = await supabaseDataService.getTasksForDate(new Date());
          setPendingAlerts(tasksToday.filter(t => !t.log).length);
        }
      } catch (error) {
        console.error('Error loading user:', error);
      } finally {
        isProcessing = false;
        if (isMounted) setLoading(false);
      }
    };

    // Listener para cambios de autenticación (OAuth callback)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log('Auth event:', event);
      
      // Solo procesar SIGNED_IN si es un login nuevo (no ya cargado)
      if (event === 'SIGNED_IN' && session?.user && isMounted && !hasLoadedInitialUser) {
        if (isProcessing) return;
        isProcessing = true;
        setLoading(true);
        
        try {
          const userProfile = await supabaseDataService.getOrCreateUserProfile(session.user);
          
          // Guardar el token de Google para que persista al recargar la página
          if (session.provider_token) {
            localStorage.setItem('google_provider_token', session.provider_token);
            console.log('Google provider_token guardado en localStorage');
          }

          if (isMounted && userProfile) {
            setUser(userProfile);
            setActiveTab('home');
            hasLoadedInitialUser = true;
            // Sincronizar favoritos desde Supabase para este usuario
            favoritesService.syncFromSupabase();
            const tasksToday = await supabaseDataService.getTasksForDate(new Date());
            setPendingAlerts(tasksToday.filter(t => !t.log).length);
          } else if (isMounted && !userProfile) {
            console.error('Could not get/create user profile, signing out...');
            await supabaseDataService.logout();
          }
        } catch (error) {
          console.error('Error in auth callback:', error);
          if (isMounted) {
            await supabaseDataService.logout();
          }
        } finally {
          isProcessing = false;
          if (isMounted) setLoading(false);
        }
      } else if (event === 'SIGNED_OUT' && isMounted) {
        localStorage.removeItem('google_provider_token');
        // Limpiar caché local de favoritos al cerrar sesión
        favoritesService.clearLocalCache();
        setUser(null);
        setActiveTab('home');
        hasLoadedInitialUser = false;
        setLoading(false);
      } else if (event === 'INITIAL_SESSION' && !session && isMounted) {
        setLoading(false);
      }
    });

    loadUser();

    // Escuchar actualizaciones de configuraciones en tiempo real disparadas desde AdminPanel
    const handleSettingsUpdated = (e: any) => {
      if (e.detail) {
        setModulesVisibility(prev => ({ ...prev, ...e.detail }));
      }
    };
    window.addEventListener('system_settings_updated', handleSettingsUpdated);

    return () => {
      isMounted = false;
      subscription.unsubscribe();
      window.removeEventListener('system_settings_updated', handleSettingsUpdated);
    };
  }, []);

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    const formData = new FormData(e.currentTarget);
    const email = formData.get('email') as string;
    const password = formData.get('password') as string;
    const loggedUser = await supabaseDataService.login(email, password);

    if (loggedUser) {
      setUser(loggedUser);
      setActiveTab('home');
      // Sincronizar favoritos desde Supabase
      favoritesService.syncFromSupabase();
    } else {
      alert('Credenciales incorrectas.');
    }
    setLoading(false);
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    try {
      await supabaseDataService.loginWithGoogle();
      // El callback de onAuthStateChange manejará el resto
    } catch (error) {
      console.error('Error al iniciar con Google:', error);
      alert('Error al iniciar sesión con Google');
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    try {
      await supabaseDataService.logout();
      setUser(null);
      setActiveTab('home');
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="text-white text-xl">Cargando...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-2xl w-full max-w-md">
          <div className="flex justify-center mb-6">
            <img src="/assets/Logo-Listosoft.png" alt="Listosoft" className="h-16 w-auto" />
          </div>
          <h1 className="text-2xl font-bold text-center text-gray-800 mb-2">Intranet Listosoft</h1>
          <p className="text-gray-500 text-center mb-8">Portal Corporativo</p>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Correo Corporativo</label>
              <input name="email" type="email" required className="w-full px-4 py-2 border border-gray-300 rounded-lg" placeholder="admin@listosoft.com" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Contraseña</label>
              <input name="password" type="password" required className="w-full px-4 py-2 border border-gray-300 rounded-lg" placeholder="••••••••" />
            </div>
            <button type="submit" className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 rounded-lg shadow-lg transition" disabled={loading}>
              {loading ? 'Iniciando sesión...' : 'Iniciar Sesión'}
            </button>
          </form>

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-gray-300"></div>
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="px-2 bg-white text-gray-500">O continuar con</span>
            </div>
          </div>

          <button
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full flex items-center justify-center gap-3 px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition disabled:opacity-50"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            <span className="font-medium text-gray-700">Iniciar con Google</span>
          </button>

          <div className="mt-6 text-xs text-slate-400 text-center">v{APP_VERSION}</div>

        </div>
      </div>
    );
  }

  // Funciones de acceso por rol
  const isAdmin = user.role === UserRole.ADMIN;
  const isTech = user.role === UserRole.TECH;
  const isSoporte = user.role === UserRole.SOPORTE;
  
  // ADMIN y TECH pueden ver respaldos. SOPORTE solo ve los logs automáticos.
  const canViewBackups = isAdmin || isTech;
  const canViewBackupLogs = isAdmin || isTech || isSoporte;
  // Todos los roles pueden ver el gestor (las restricciones son internas a cada bóveda)
  const canViewPasswordManager = isAdmin || isTech || isSoporte;
  // Gestión de VPN disponible para los mismos roles que el gestor de claves
  const canViewVpn = isAdmin || isTech || isSoporte;
  // Estado de servidores: mismos roles que VPN (eliminar es solo ADMIN, dentro del módulo)
  const canViewServerMonitoring = isAdmin || isTech || isSoporte;
  // Solo ADMIN puede ver administración
  const canViewAdmin = isAdmin;

  const handleNavigate = (tab: string, options?: { categoryId?: string; categoryName?: string; documentId?: string; announcementId?: string }) => {
    setActiveTab(tab as TabType);
    if (tab === 'documents') {
      setDocumentNavigation(options ?? null);
    } else {
      setDocumentNavigation(null);
    }
    if (tab === 'announcements') {
      setSelectedAnnouncementId(options?.announcementId);
    } else {
      setSelectedAnnouncementId(undefined);
    }
    setIsMenuOpen(false);
  };

  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-slate-50">
      {/* Botón menú móvil */}
      <div className="md:hidden bg-slate-900 text-white p-4 flex items-center justify-between sticky top-0 z-20">
        <img src="/assets/Logo-Listosoft.png" alt="Listosoft" className="h-8 w-auto object-contain" />
        <button 
          onClick={() => setIsMenuOpen(!isMenuOpen)}
          className="p-2 rounded-lg hover:bg-slate-800 transition"
        >
          {isMenuOpen ? (
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          ) : (
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16m-7 6h7" />
            </svg>
          )}
        </button>
      </div>

      {/* Overlay para móvil */}
      {isMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-10 md:hidden"
          onClick={() => setIsMenuOpen(false)}
        />
      )}

      <nav className={`fixed md:sticky top-0 left-0 h-screen w-64 bg-slate-900 text-white flex flex-col z-20 transition-transform duration-300 ease-in-out ${isMenuOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`}>
        <div className="p-6 border-b border-slate-800 hidden md:flex items-center justify-center">
          <img src="/assets/Logo-Listosoft.png" alt="Listosoft" className="h-16 w-auto object-contain" />
        </div>

        <div className="flex-1 py-6 px-4 space-y-1 overflow-y-auto scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent hover:scrollbar-thumb-slate-600" style={{ scrollbarWidth: 'thin', scrollbarColor: '#334155 transparent' }}>
          {/* Sección Intranet */}
          <p className="text-xs text-slate-500 uppercase tracking-wider px-4 mb-2">Intranet</p>
          
          <button onClick={() => handleNavigate('home')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'home' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
            </svg>
            <span className="font-medium">Inicio</span>
          </button>

          <button onClick={() => handleNavigate('announcements')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'announcements' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
            </svg>
            <span className="font-medium">Anuncios</span>
          </button>

          <button onClick={() => handleNavigate('documents')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'documents' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
            </svg>
            <span className="font-medium">Documentos</span>
          </button>

          <button onClick={() => handleNavigate('employees')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'employees' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
            </svg>
            <span className="font-medium">Directorio</span>
          </button>

          {canViewPasswordManager && (
            <button onClick={() => handleNavigate('password-manager')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'password-manager' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
                <span className="font-medium">Gestor de Claves</span>
            </button>
          )}

          {canViewVpn && (
            <button onClick={() => handleNavigate('vpn')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'vpn' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c2.485 0 4.5-4.03 4.5-9s-2.015-9-4.5-9m0 18c-2.485 0-4.5-4.03-4.5-9s2.015-9 4.5-9m-9 9a9 9 0 019-9" />
              </svg>
              <span className="font-medium">Gestión VPN</span>
            </button>
          )}

          {canViewServerMonitoring && (
            <button onClick={() => handleNavigate('server-monitoring')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'server-monitoring' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01" />
              </svg>
              <span className="font-medium">Estado de Servidores</span>
            </button>
          )}

          {/* Clientes - oculto temporalmente */}
          {false && (
          <button onClick={() => handleNavigate('clients')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'clients' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
            </svg>
            <span className="font-medium">Clientes</span>
          </button>
          )}

          {(canViewBackups || canViewBackupLogs) && (
            <>
              <div className="pt-4 pb-2">
                <p className="text-xs text-slate-500 uppercase tracking-wider px-4">Respaldos</p>
              </div>

              {/* 1. Respaldos Clientes */}
              {canViewBackupLogs && (
                <button onClick={() => handleNavigate('ftp-explorer')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'ftp-explorer' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
                  {/* Ícono de Carpeta Comprimida / Zip */}
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11h-2m2 3h-2m1-5v9" />
                  </svg>
                  <span className="font-medium">Respaldos Clientes</span>
                </button>
              )}

              {/* 2. Logs de respaldos */}
              {canViewBackupLogs && (
                <button onClick={() => handleNavigate('backup-logs')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'backup-logs' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <span className="font-medium">Logs de respaldos</span>
                </button>
              )}

              {/* 3. Sincronización y Limpieza */}
              {canViewBackupLogs && (
                <button onClick={() => handleNavigate('sync-clean-logs')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'sync-clean-logs' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  <span className="font-medium">Sincronización y Limpieza</span>
                </button>
              )}

              {/* Resto: Módulos de Tareas Programadas (Panel Respaldos, Registrar, Reportes) */}
              {canViewBackups && (
                <>
                  {modulesVisibility.module_backups_panel && (
                    <button onClick={() => handleNavigate('backups')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'backups' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
                      <DashboardIcon />
                      <span className="font-medium">Panel Respaldos</span>
                      {pendingAlerts > 0 && <span className="ml-auto bg-red-500 text-white text-[10px] px-2 py-0.5 rounded-full animate-pulse">{pendingAlerts}</span>}
                    </button>
                  )}

                  {modulesVisibility.module_backups_register && (
                    <button onClick={() => handleNavigate('register')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'register' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
                      <ClockIcon />
                      <span className="font-medium">Registrar</span>
                    </button>
                  )}

                  {modulesVisibility.module_backups_reports && (
                    <button onClick={() => handleNavigate('reports')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'reports' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      <span className="font-medium">Reportes</span>
                    </button>
                  )}
                </>
              )}
            </>
          )}

          {/* Sección Admin - Solo ADMIN o usuarios autorizados */}
          {canViewAdmin && (
            <>
              <div className="pt-4 pb-2">
                <p className="text-xs text-slate-500 uppercase tracking-wider px-4">Administración</p>
              </div>
              <button onClick={() => handleNavigate('admin')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${activeTab === 'admin' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>
                <AdminIcon />
                <span className="font-medium">Administración</span>
              </button>
            </>
          )}
        </div>

        <div className="p-4 border-t border-slate-800 mt-auto">
          <button
            onClick={() => handleNavigate('profile')}
            className="w-full flex items-center gap-3 mb-4 px-2 hover:bg-slate-800 rounded-lg transition p-2"
          >
            <div className="text-blue-400"><UserCircleIcon /></div>
            <div className="overflow-hidden text-left">
              <p className="text-sm font-semibold truncate">{user.name} {user.lastName}</p>
              <p className="text-xs text-slate-500 uppercase tracking-wider">{ROLE_LABELS[user.role as UserRole] || user.role}</p>
            </div>
          </button>
          <button onClick={handleLogout} className="w-full py-2 px-4 rounded-lg bg-slate-800 hover:text-red-400 text-slate-400 text-sm font-medium transition">
            Cerrar Sesión
          </button>
        </div>
      </nav>

      <main className="flex-1 overflow-y-auto">
        <div className="max-w-7xl mx-auto p-6">
          {activeTab === 'home' && <Home user={user} onNavigate={handleNavigate} />}
          {activeTab === 'announcements' && (
            <Announcements 
              user={user} 
              targetId={selectedAnnouncementId} 
              onClearTarget={() => setSelectedAnnouncementId(undefined)} 
            />
          )}
          {activeTab === 'documents' && <DocumentRepository initialCategoryId={documentNavigation?.categoryId} initialCategoryName={documentNavigation?.categoryName} initialDocumentId={documentNavigation?.documentId} />}
          {activeTab === 'employees' && (
            <EmployeeDirectory
              user={user}
              onCurrentEmployeeUpdated={(emp) => setUser(prev => prev ? { ...prev, employee: emp } : prev)}
            />
          )}
          {activeTab === 'backups' && modulesVisibility.module_backups_panel && <Dashboard user={user} onRefresh={() => { }} onNavigateToRegister={(scheduleId) => {
            setSelectedTaskId(scheduleId);
            setActiveTab('register');
          }} />}
          {activeTab === 'register' && modulesVisibility.module_backups_register && <BackupRegistration user={user} preSelectedTaskId={selectedTaskId} onComplete={() => {
            setSelectedTaskId(undefined);
            setActiveTab('backups');
          }} />}
          {activeTab === 'admin' && <AdminPanel user={user} />}
          {activeTab === 'stats' && <AdminPanel user={user} initialTab="stats" />}
          {activeTab === 'profile' && (
            <AccountProfile
              user={user}
              onEmployeeUpdated={(emp) => setUser(prev => prev ? { ...prev, employee: emp } : prev)}
            />
          )}
          {activeTab === 'clients' && <ClientDirectory user={user} />}
          {activeTab === 'password-manager' && <PasswordManager user={user} />}
          {activeTab === 'vpn' && <VpnManagement user={user} />}
          {activeTab === 'server-monitoring' && canViewServerMonitoring && <ServerMonitoring user={user} />}
          {activeTab === 'reports' && modulesVisibility.module_backups_reports && <MonthlyReport user={user} />}
          {activeTab === 'backup-logs' && canViewBackupLogs && <BackupFtpLogs />}
          {activeTab === 'sync-clean-logs' && canViewBackupLogs && <SyncCleanLogs />}
          {activeTab === 'ftp-explorer' && canViewBackupLogs && <BackupFtpExplorer currentUser={user} />}
        </div>
      </main>
    </div>
  );
};

export default App;
