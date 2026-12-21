import { createClient } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import { BackupSchedule, BackupLog, User, BackupStatus, UserRole, BackupType, FrequencyType, ClientEntry, Server, Employee, ClientContact, VaultCategory, VaultCredential, VaultCredentialInput, VaultAuditLog } from '../types';

export const supabaseDataService = {
  parseSupabaseError: (error: any): string => {
    const message = error?.message || '';
    const details = error?.details || '';
    const hint = error?.hint || '';
    const code = error?.code || '';
    const combined = [message, details, hint, code].filter(Boolean).join(' | ');

    if (combined.toLowerCase().includes('sql vault key is not configured')) {
      return 'Falta configurar la llave de cifrado en la tabla sql_vault_config de Supabase.';
    }
    if (combined.toLowerCase().includes('not authorized for sql vault')) {
      return 'Tu usuario no tiene permisos para registrar credenciales en la boveda SQL.';
    }
    if (combined.toLowerCase().includes('only admin can delete sql credentials')) {
      return 'Solo ADMIN puede eliminar credenciales SQL.';
    }
    if (combined.toLowerCase().includes('function public.upsert_client_sql_credential') || combined.toLowerCase().includes('could not find the function')) {
      return 'La migracion SQL de la boveda no esta aplicada o esta desactualizada.';
    }
    if (combined.toLowerCase().includes('function public.delete_client_sql_credential') || combined.toLowerCase().includes('could not find the function')) {
      return 'La funcion de borrado de la boveda no esta aplicada o esta desactualizada en Supabase.';
    }
    if (combined.toLowerCase().includes('permission denied for function delete_client_sql_credential')) {
      return 'Tu usuario no tiene permiso para ejecutar la funcion de borrado. Reaplica el script SQL de la boveda.';
    }
    if (combined.toLowerCase().includes('credential not found')) {
      return 'La credencial ya no existe (posiblemente fue eliminada previamente).';
    }
    if (combined.toLowerCase().includes('only admins can reset vault pin')) {
      return 'Solo administradores pueden resetear el PIN de la boveda.';
    }
    if (combined.toLowerCase().includes('target user not found')) {
      return 'No se encontro el usuario objetivo para resetear su PIN.';
    }
    if (combined.toLowerCase().includes('idx_employees_user_id_unique')) {
      return 'Ese usuario de la intranet ya está vinculado a otro empleado.';
    }
    if (combined.toLowerCase().includes('duplicate key value violates unique constraint') || combined.toLowerCase().includes('idx_client_sql_credentials_company_name_uniq')) {
      return 'Ya existe un registro con este nombre de empresa en la bóveda. Prueba con otro nombre.';
    }

    return combined || 'Error desconocido al ejecutar la operación.';
  },

  // ==================== AUTHENTICATION ====================

  loginWithGoogle: async (): Promise<void> => {
    const redirectTo = window.location.origin;
    console.log('Iniciando login con Google, redirigiendo a:', redirectTo);
    
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectTo,
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
        scopes: 'https://www.googleapis.com/auth/drive.readonly'
      }
    });
    if (error) {
      console.error('Google login error:', error);
      throw error;
    }
  },

  // Obtiene o crea el perfil del usuario en public.users (para OAuth)
  getOrCreateUserProfile: async (authUser: { id: string; email?: string; user_metadata?: any }): Promise<User | null> => {
    try {
      console.log('getOrCreateUserProfile called with:', authUser.id, authUser.email);
      
      const emailObj = (authUser.email || '').trim().toLowerCase();

      // Validar dominio exclusivo de Listosoft
      if (emailObj && !emailObj.endsWith('@listosoft.com')) {
        console.error('Acceso denegado: Dominio no autorizado', authUser.email);
        await supabase.auth.signOut();
        return null;
      }
      // Primero intentar obtener el perfil existente
      const { data: existingProfile, error: fetchError } = await supabase
        .from('users')
        .select('*')
        .eq('id', authUser.id)
        .single();

      console.log('Existing profile query result:', existingProfile, 'Error:', fetchError);

      if (existingProfile) {
        const employee = await supabaseDataService.getEmployeeByUserId(existingProfile.id, existingProfile.email);
        return {
          id: existingProfile.id,
          name: existingProfile.name,
          lastName: existingProfile.last_name,
          email: existingProfile.email,
          role: existingProfile.role || 'SOPORTE',
          employee
        };
      }

      // Si no existe, crear nuevo perfil con rol SOPORTE por defecto
      const metadata = authUser.user_metadata || {};
      console.log('User metadata from Google:', metadata);
      
      // Google provee given_name y family_name directamente
      const firstName = metadata.given_name || metadata.name?.split(' ')[0] || 'Usuario';
      const lastName = metadata.family_name || metadata.name?.split(' ').slice(1).join(' ') || '';

      const insertData = {
        id: authUser.id,
        email: emailObj || '',
        name: firstName,
        last_name: lastName,
        role: 'SOPORTE'
      };
      console.log('Attempting to insert user:', insertData);

      const { data: newProfile, error: insertError } = await supabase
        .from('users')
        .insert(insertData)
        .select('*')
        .single();

      console.log('Insert result:', newProfile, 'Error:', insertError);

      if (insertError) {
        console.error('Error creating user profile:', insertError);
        return null;
      }

      if (newProfile) {
        const employee = await supabaseDataService.getEmployeeByUserId(newProfile.id, newProfile.email);
        return {
          id: newProfile.id,
          name: newProfile.name,
          lastName: newProfile.last_name,
          email: newProfile.email,
          role: newProfile.role || 'SOPORTE',
          employee
        };
      }
      return null;
    } catch (error) {
      console.error('getOrCreateUserProfile error:', error);
      return null;
    }
  },

  login: async (email: string, password: string): Promise<User | null> => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;

      if (data.user) {
        const { data: profile, error: profileError } = await supabase
          .from('users')
          .select('*')
          .eq('id', data.user.id)
          .single();

        if (profileError) throw profileError;

        if (profile) {
          const employee = await supabaseDataService.getEmployeeByUserId(profile.id, profile.email);
          return {
            id: profile.id,
            name: profile.name,
            lastName: profile.last_name,
            email: profile.email,
            role: profile.role || 'SOPORTE',
            employee
          };
        }
      }
      return null;
    } catch (error) {
      console.error('Login error:', error);
      return null;
    }
  },

  getCurrentUser: async (): Promise<User | null> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;

      const { data: profile, error } = await supabase
        .from('users')
        .select('*')
        .eq('id', user.id)
        .single();

      if (error) {
        // PGRST116 means zero rows found: the user is in Auth but not in public.users
        if (error.code === 'PGRST116') {
          console.warn('Usuario authenticado no existe en public.users. Intentando crearlo...');
          return await supabaseDataService.getOrCreateUserProfile(user);
        }
        throw error;
      }

      if (profile) {
        const employee = await supabaseDataService.getEmployeeByUserId(profile.id, profile.email);
        return {
          id: profile.id,
          name: profile.name,
          lastName: profile.last_name,
          email: profile.email,
          role: profile.role || 'SOPORTE',
          employee
        };
      }
      return null;
    } catch (error) {
      console.error('Get current user error:', error);
      return null;
    }
  },

  getGoogleToken: async (): Promise<string | null> => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      let token = session?.provider_token;
      
      // Si Supabase no nos da el token (ej: tras recargar la página), lo buscamos en el caché
      if (!token) {
        token = localStorage.getItem('google_provider_token') || undefined;
      }

      console.log('Google Token status:', token ? 'Token presente' : 'Token AUSENTE (null)');
      return token || null;
    } catch (error) {
      console.error('Error getting Google token:', error);
      return null;
    }
  },

  /**
   * Intenta refrescar la sesión de Supabase para obtener un nuevo token de Google
   * Útil cuando el token ha expirado
   */
  refreshGoogleToken: async (): Promise<string | null> => {
    try {
      console.log('Intentando refrescar sesión...');
      const { data: { session }, error } = await supabase.auth.refreshSession();
      
      if (error) {
        console.error('Error al refrescar sesión:', error);
        return null;
      }

      if (session?.provider_token) {
        // Guardar el nuevo token en localStorage
        localStorage.setItem('google_provider_token', session.provider_token);
        console.log('Token de Google refrescado exitosamente');
        return session.provider_token;
      }

      return null;
    } catch (error) {
      console.error('Error refreshing Google token:', error);
      return null;
    }
  },

  /**
   * Retorna URL para que el usuario reconecte su Google Drive
   * Útil cuando el token expira o no está disponible
   */
  getGoogleReconnectUrl: (): string => {
    const redirectTo = window.location.origin + window.location.pathname;
    return `${window.location.origin}?action=reconnect-google&redirect=${encodeURIComponent(redirectTo)}`;
  },

  /**
   * Fuerza re-autenticación con Google sin desconectar la sesión actual
   */
  reauthenticateGoogle: async (): Promise<void> => {
    try {
      console.log('Iniciando re-autenticación con Google...');
      const redirectTo = window.location.origin + window.location.pathname;
      
      await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectTo,
          queryParams: {
            access_type: 'offline',
            prompt: 'consent', // Fuerza a que Google muestre el diálogo de consentimiento
          },
          scopes: 'https://www.googleapis.com/auth/drive.readonly'
        }
      });
    } catch (error) {
      console.error('Error during Google re-authentication:', error);
      throw error;
    }
  },

  logout: async (): Promise<void> => {
    localStorage.removeItem('google_provider_token');
    await supabase.auth.signOut();
  },

  changePassword: async (userId: string, currentPassword: string, newPassword: string): Promise<boolean> => {
    try {
      // Supabase requiere que el usuario esté autenticado para cambiar contraseña
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Change password error:', error);
      return false;
    }
  },

  // ==================== SERVERS ====================

  getServers: async (): Promise<Server[]> => {
    try {
      const { data, error } = await supabase
        .from('servers')
        .select('*')
        .order('name', { ascending: true });

      if (error) throw error;
      return data || [];
    } catch (error) {
      console.error('Get servers error:', error);
      return [];
    }
  },

  saveServer: async (name: string): Promise<Server | null> => {
    try {
      const { data, error } = await supabase
        .from('servers')
        .insert({ name })
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Save server error:', error);
      return null;
    }
  },

  deleteServer: async (id: string): Promise<boolean> => {
    try {
      const { error } = await supabase
        .from('servers')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Delete server error:', error);
      return false;
    }
  },

  // ==================== USERS & AUTH ====================

  getUsers: async (): Promise<User[]> => {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (!data) return [];

      return data.map(u => ({
        id: u.id,
        name: u.name,
        lastName: u.last_name,
        email: u.email,
        role: u.role || 'SOPORTE'
      }));
    } catch (error) {
      console.error('Get users error:', error);
      return [];
    }
  },

  saveUser: async (user: { name: string; lastName: string; email: string; password: string; role: UserRole }): Promise<User | null> => {
    try {
      // Usar un cliente temporal para no cerrar la sesión del admin actual
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

      const tempSupabase = createClient(supabaseUrl, supabaseAnonKey);

      // Crear usuario en auth.users usando el cliente temporal
      const { data: authData, error: authError } = await tempSupabase.auth.signUp({
        email: user.email,
        password: user.password,
        options: {
          data: {
            name: user.name,
            last_name: user.lastName,
            role: user.role, // Mantenemos el nombre del rol por compatibilidad con el trigger anterior
          }
        }
      });

      if (authError) throw authError;
      if (!authData.user) return null;

      // El trigger automáticamente creará el registro en public.users
      // Esperar un momento y consultar usando el cliente PRINCIPAL (Admin)
      await new Promise(resolve => setTimeout(resolve, 1000));

      const { data: profile, error: profileError } = await supabase
        .from('users')
        .select('*')
        .eq('id', authData.user.id)
        .single();

      if (profileError) console.error('Profile fetch error:', profileError);

      if (profile) {
        return {
          id: profile.id,
          name: profile.name,
          lastName: profile.last_name,
          email: profile.email,
          role: profile.role as UserRole
        };
      }

      return null;
    } catch (error) {
      console.error('Save user error:', error);
      return null;
    }
  },

  updateUser: async (id: string, updates: Partial<Omit<User, 'id' | 'email'>> & { password?: string }): Promise<boolean> => {
    try {
      // 1. Actualizar datos del perfil usando función RPC segura
      console.log('=== INICIO UPDATE USER ===');
      console.log('ID del usuario a actualizar:', id);
      console.log('Datos a actualizar:', JSON.stringify(updates, null, 2));
      console.log('Rol que se enviará:', updates.role);

      const rpcParams = {
        target_user_id: id,
        new_name: updates.name || null,
        new_last_name: updates.lastName || null,
        new_role: updates.role || null
      };
      console.log('Parámetros RPC:', JSON.stringify(rpcParams, null, 2));

      const { data, error: profileError } = await supabase.rpc('admin_update_user', rpcParams);

      if (profileError) {
        console.error('=== ERROR EN UPDATE ===');
        console.error('Profile update error:', profileError);
        console.error('Error message:', profileError.message);
        console.error('Error code:', profileError.code);
        throw profileError;
      }

      console.log('=== UPDATE EXITOSO ===');
      console.log('Update result:', data);

      // 2. Si hay contraseña, actualizarla usando RPC seguro (auth.users)
      if (updates.password && updates.password.length >= 6) {
        const { error: passwordError } = await supabase.rpc('admin_update_password', {
          target_user_id: id,
          new_password: updates.password
        });

        if (passwordError) throw passwordError;
      }

      return true;
    } catch (error) {
      console.error('Update user error:', error);
      return false;
    }
  },

  deleteUser: async (id: string): Promise<boolean> => {
    try {
      // Usar la función RPC segura para eliminar de auth.users y public.users
      const { error } = await supabase.rpc('delete_user_completely', { target_user_id: id });

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Delete user error:', error);
      return false;
    }
  },

  // ==================== SCHEDULES ====================

  getSchedules: async (): Promise<BackupSchedule[]> => {
    try {
      const { data, error } = await supabase
        .from('backup_schedules')
        .select('*')
        .order('created_at', { ascending: true });

      if (error) throw error;
      if (!data) return [];

      return data.map(s => ({
        id: s.id,
        name: s.name,
        type: s.type as BackupType,
        frequency: s.frequency as FrequencyType,
        daysOfWeek: s.days_of_week || undefined,
        description: s.description || ''
      }));
    } catch (error) {
      console.error('Get schedules error:', error);
      return [];
    }
  },

  saveSchedule: async (schedule: Omit<BackupSchedule, 'id'>): Promise<BackupSchedule | null> => {
    try {
      const { data, error } = await supabase
        .from('backup_schedules')
        .insert({
          name: schedule.name,
          type: schedule.type,
          frequency: schedule.frequency,
          days_of_week: schedule.daysOfWeek || null,
          description: schedule.description
        } as any)
        .select()
        .single();

      if (error) throw error;
      if (!data) return null;

      return {
        id: data.id,
        name: data.name,
        type: data.type as BackupType,
        frequency: data.frequency as FrequencyType,
        daysOfWeek: data.days_of_week || undefined,
        description: data.description || ''
      };
    } catch (error) {
      console.error('Save schedule error:', error);
      return null;
    }
  },

  updateSchedule: async (id: string, updates: Partial<Omit<BackupSchedule, 'id'>>): Promise<boolean> => {
    try {
      const dbUpdates: Record<string, any> = {};
      if (updates.name) dbUpdates.name = updates.name;
      if (updates.type) dbUpdates.type = updates.type;
      if (updates.frequency) dbUpdates.frequency = updates.frequency;
      if (updates.daysOfWeek !== undefined) dbUpdates.days_of_week = updates.daysOfWeek || null;
      if (updates.description !== undefined) dbUpdates.description = updates.description;

      const { error } = await supabase
        .from('backup_schedules')
        .update(dbUpdates)
        .eq('id', id);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Update schedule error:', error);
      return false;
    }
  },

  deleteSchedule: async (id: string): Promise<boolean> => {
    try {
      const { error } = await supabase
        .from('backup_schedules')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Delete schedule error:', error);
      return false;
    }
  },

  // ==================== LOGS ====================

  getLogs: async (): Promise<BackupLog[]> => {
    try {
      const { data, error } = await supabase
        .from('backup_logs')
        .select(`
          *,
          schedule:backup_schedules(name),
          user:users(name, last_name)
        `)
        .order('timestamp', { ascending: false });

      if (error) throw error;
      if (!data) return [];

      return data.map((log: any) => ({
        id: log.id,
        scheduleId: log.schedule_id,
        status: log.status as BackupStatus,
        timestamp: log.timestamp,
        userId: log.user_id || '',
        userName: log.user ? `${log.user.name} ${log.user.last_name}` : 'Usuario eliminado',
        notes: log.notes || '',
        dateStr: log.date_str,
        scheduleName: log.schedule?.name || log.schedule_name || 'Tarea eliminada'
      }));
    } catch (error) {
      console.error('Get logs error:', error);
      return [];
    }
  },

  saveLog: async (log: Omit<BackupLog, 'id' | 'userName' | 'scheduleName'>): Promise<BackupLog | null> => {
    try {
      const { data, error } = await supabase
        .from('backup_logs')
        .insert({
          schedule_id: log.scheduleId,
          user_id: log.userId,
          status: log.status,
          notes: log.notes,
          date_str: log.dateStr,
          timestamp: log.timestamp
        } as any)
        .select(`
          *,
          schedule:backup_schedules(name),
          user:users(name, last_name)
        `)
        .single();

      if (error) throw error;
      if (!data) return null;

      const result: any = data;
      return {
        id: result.id,
        scheduleId: result.schedule_id,
        status: result.status as BackupStatus,
        timestamp: result.timestamp,
        userId: result.user_id || '',
        userName: result.user ? `${result.user.name} ${result.user.last_name}` : '',
        notes: result.notes || '',
        dateStr: result.date_str,
        scheduleName: result.schedule?.name || ''
      };
    } catch (error) {
      console.error('Save log error:', error);
      return null;
    }
  },

  deleteLog: async (id: string): Promise<boolean> => {
    try {
      const { error } = await supabase
        .from('backup_logs')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Delete log error:', error);
      return false;
    }
  },

  // ==================== HELPER FUNCTIONS ====================

  getTasksForDate: async (date: Date): Promise<{ schedule: BackupSchedule; log?: BackupLog }[]> => {
    try {
      const schedules = await supabaseDataService.getSchedules();
      const dateStr = date.toISOString().split('T')[0];
      const dayOfWeek = date.getDay(); // 0 = Domingo

      const { data: logs, error } = await supabase
        .from('backup_logs')
        .select(`
          *,
          schedule:backup_schedules(name),
          user:users(name, last_name)
        `)
        .eq('date_str', dateStr);

      if (error) throw error;
      if (!logs) return [];

      const logsMap = new Map(
        logs.map((log: any) => [
          log.schedule_id,
          {
            id: log.id,
            scheduleId: log.schedule_id,
            status: log.status as BackupStatus,
            timestamp: log.timestamp,
            userId: log.user_id || '',
            userName: log.user ? `${log.user.name} ${log.user.last_name}` : '',
            notes: log.notes || '',
            dateStr: log.date_str,
            scheduleName: log.schedule?.name || ''
          } as BackupLog
        ])
      );

      return schedules
        .filter(schedule => {
          if (schedule.frequency === FrequencyType.DAILY) return true;
          if (schedule.frequency === FrequencyType.WEEKLY || schedule.frequency === FrequencyType.CUSTOM) {
            return schedule.daysOfWeek?.includes(dayOfWeek) || false;
          }
          return false;
        })
        .map(schedule => ({
          schedule,
          log: logsMap.get(schedule.id)
        }));
    } catch (error) {
      console.error('Get tasks for date error:', error);
      return [];
    }
  },

  getMonthlyReport: async (year: number, month: number): Promise<BackupLog[]> => {
    try {
      let startDate: string;
      let endDate: string;

      if (month === -1) {
        // Todo el año
        startDate = `${year}-01-01`;
        endDate = `${year}-12-31`;
      } else {
        // Mes específico
        const start = new Date(year, month, 1);
        const end = new Date(year, month + 1, 0);
        startDate = start.toISOString().split('T')[0];
        endDate = end.toISOString().split('T')[0];
      }

      const { data, error } = await supabase
        .from('backup_logs')
        .select(`
          *,
          schedule:backup_schedules(name),
          user:users(name, last_name)
        `)
        .gte('date_str', startDate)
        .lte('date_str', endDate)
        .order('timestamp', { ascending: false });

      if (error) throw error;
      if (!data) return [];

      return data.map((log: any) => ({
        id: log.id,
        scheduleId: log.schedule_id,
        status: log.status as BackupStatus,
        timestamp: log.timestamp,
        userId: log.user_id || '',
        userName: log.user ? `${log.user.name} ${log.user.last_name}` : 'Usuario eliminado',
        notes: log.notes || '',
        dateStr: log.date_str,
        scheduleName: log.schedule?.name || log.schedule_name || 'Tarea eliminada'
      }));
    } catch (error) {
      console.error('Get monthly report error:', error);
      return [];
    }
  },

  // ==================== VAULT PIN ====================
  
  checkHasPin: async (): Promise<boolean> => {
    try {
      const { data, error } = await supabase.rpc('check_user_has_pin');
      if (error) throw error;
      return !!data;
    } catch (error) {
      console.error('Error checking vault pin:', error);
      return false;
    }
  },

  setupPin: async (pin: string): Promise<boolean> => {
    try {
      const { data, error } = await supabase.rpc('set_user_pin', { p_pin: pin });
      if (error) throw error;
      return !!data;
    } catch (error) {
      console.error('Error setting vault pin:', error);
      return false;
    }
  },

  validatePin: async (pin: string): Promise<boolean> => {
    try {
      const { data, error } = await supabase.rpc('verify_user_pin', { p_pin: pin });
      if (error) throw error;
      return !!data;
    } catch (error) {
      console.error('Error validating vault pin:', error);
      return false;
    }
  },

  adminResetUserPin: async (targetUserId: string, reason?: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const { data, error } = await supabase.rpc('admin_reset_user_vault_pin', {
        p_target_user_id: targetUserId,
        p_reason: reason || null
      });

      if (error) throw error;
      return { success: !!data };
    } catch (error) {
      const parsed = supabaseDataService.parseSupabaseError(error);
      console.error('Error resetting user vault pin:', { raw: error, parsed });
      return { success: false, error: parsed };
    }
  },

  // ==================== EMPLOYEES ====================

  getEmployeeByUserId: async (userId: string, email?: string): Promise<Employee | null> => {
    try {
      const mapRow = (e: any): Employee => ({
        id: e.id,
        userId: e.user_id || '',
        name: e.name,
        lastName: e.last_name,
        email: e.email,
        department: e.department,
        position: e.position,
        phone: e.phone,
        extension: e.extension,
        birthday: e.birthday,
        hireDate: e.hire_date,
        photoUrl: e.photo_url,
        role: e.role
      });

      const { data: linked, error: linkedError } = await supabase
        .from('employees')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (linkedError) throw linkedError;
      if (linked) return mapRow(linked);

      // Fallback: buscar por email si aún no estaba vinculado y vincular automáticamente
      if (email && email.trim()) {
        const { data: byEmail, error: emailError } = await supabase
          .from('employees')
          .select('*')
          .ilike('email', email.trim())
          .is('user_id', null)
          .limit(1)
          .maybeSingle();

        if (emailError) throw emailError;
        if (byEmail) {
          const { error: linkError } = await supabase
            .from('employees')
            .update({ user_id: userId })
            .eq('id', byEmail.id)
            .is('user_id', null);

          if (!linkError) {
            return mapRow({ ...byEmail, user_id: userId });
          }
          return mapRow(byEmail);
        }
      }

      return null;
    } catch (error) {
      console.error('Get employee by userId error:', error);
      return null;
    }
  },

  getEmployees: async (): Promise<Employee[]> => {
    try {
      const { data, error } = await supabase
        .from('employees')
        .select('*')
        .order('name', { ascending: true });

      if (error) throw error;
      if (!data) return [];

      return data.map(e => ({
        id: e.id,
        userId: e.user_id || '',
        name: e.name,
        lastName: e.last_name,
        email: e.email,
        department: e.department,
        position: e.position,
        phone: e.phone,
        extension: e.extension,
        birthday: e.birthday,
        hireDate: e.hire_date,
        photoUrl: e.photo_url,
        role: e.role
      }));
    } catch (error) {
      console.error('Get employees error:', error);
      return [];
    }
  },

  saveEmployee: async (employee: Omit<Employee, 'id'>): Promise<Employee | null> => {
    try {
      const { data, error } = await supabase
        .from('employees')
        .insert({
          user_id: employee.userId?.trim() || null,
          name: employee.name,
          last_name: employee.lastName,
          email: employee.email,
          department: employee.department,
          position: employee.position,
          phone: employee.phone || null,
          extension: employee.extension || null,
          birthday: employee.birthday || null,
          hire_date: employee.hireDate || null,
          photo_url: employee.photoUrl || null,
          role: employee.role || 'SOPORTE'
        })
        .select()
        .single();

      if (error) throw error;
      if (!data) return null;

      return {
        id: data.id,
        userId: data.user_id || '',
        name: data.name,
        lastName: data.last_name,
        email: data.email,
        department: data.department,
        position: data.position,
        phone: data.phone,
        extension: data.extension,
        birthday: data.birthday,
        hireDate: data.hire_date,
        photoUrl: data.photo_url,
        role: data.role
      };
    } catch (error) {
      console.error('Save employee error:', error);
      return null;
    }
  },

  updateEmployee: async (id: string, updates: Partial<Omit<Employee, 'id'>>): Promise<{ success: boolean; error?: string }> => {
    try {
      const dbUpdates: Record<string, any> = {};
      
      // Mapping fields manually with transformation logic
      if (updates.userId !== undefined) dbUpdates.user_id = updates.userId?.trim() || null;
      if (updates.name !== undefined) dbUpdates.name = updates.name;
      if (updates.lastName !== undefined) dbUpdates.last_name = updates.lastName;
      if (updates.email !== undefined) dbUpdates.email = updates.email;
      if (updates.department !== undefined) dbUpdates.department = updates.department;
      if (updates.position !== undefined) dbUpdates.position = updates.position;
      if (updates.phone !== undefined) dbUpdates.phone = updates.phone;
      if (updates.extension !== undefined) dbUpdates.extension = updates.extension;
      
      // Transform empty strings to null for date columns to avoid Postgres syntax errors
      if (updates.birthday !== undefined) dbUpdates.birthday = updates.birthday || null;
      if (updates.hireDate !== undefined) dbUpdates.hire_date = updates.hireDate || null;
      
      if (updates.photoUrl !== undefined) dbUpdates.photo_url = updates.photoUrl || null;
      if (updates.role !== undefined) dbUpdates.role = updates.role;

      const { error } = await supabase
        .from('employees')
        .update(dbUpdates)
        .eq('id', id);

      if (error) throw error;
      return { success: true };
    } catch (error) {
      console.error('Update employee error:', error);
      return { success: false, error: supabaseDataService.parseSupabaseError(error) };
    }
  },

  deleteEmployee: async (id: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const { error } = await supabase
        .from('employees')
        .delete()
        .eq('id', id);

      if (error) {
        console.error('Delete employee error:', error);
        return { success: false, error: error.message || 'Error desconocido al eliminar' };
      }
      return { success: true };
    } catch (error: any) {
      console.error('Delete employee error:', error);
      return { success: false, error: error?.message || 'Error desconocido al eliminar' };
    }
  },

  // ==================== CLIENTS (DIRECTORIO) ====================

  getClients: async (): Promise<ClientEntry[]> => {
    try {
      const { data, error } = await supabase
        .from('clients')
        .select('*')
        .order('client_name', { ascending: true });

      if (error) throw error;
      if (!data) return [];

      return data.map(c => ({
        id: c.id,
        clientName: c.client_name,
        clientRuc: c.client_ruc,
        ownerCompany: c.owner_company,
        ownerRuc: c.owner_ruc,
        dbName: c.db_name,
        server: c.server,
        group: c.group_code,
        subscriptionActive: c.subscription_active
      }));
    } catch (error) {
      console.error('Get clients error:', error);
      return [];
    }
  },

  saveClient: async (client: Omit<ClientEntry, 'id'>): Promise<ClientEntry | null> => {
    try {
      const { data, error } = await supabase
        .from('clients')
        .insert({
          client_name: client.clientName,
          client_ruc: client.clientRuc,
          owner_company: client.ownerCompany,
          owner_ruc: client.ownerRuc,
          db_name: client.dbName,
          server: client.server,
          group_code: client.group,
          subscription_active: client.subscriptionActive
        })
        .select()
        .single();

      if (error) throw error;
      if (!data) return null;

      return {
        id: data.id,
        clientName: data.client_name,
        clientRuc: data.client_ruc,
        ownerCompany: data.owner_company,
        ownerRuc: data.owner_ruc,
        dbName: data.db_name,
        server: data.server,
        group: data.group_code,
        subscriptionActive: data.subscription_active
      };
    } catch (error) {
      console.error('Save client error:', error);
      return null;
    }
  },

  updateClient: async (id: string, updates: Partial<Omit<ClientEntry, 'id'>>): Promise<boolean> => {
    try {
      const dbUpdates: Record<string, any> = {};
      if (updates.clientName) dbUpdates.client_name = updates.clientName;
      if (updates.clientRuc) dbUpdates.client_ruc = updates.clientRuc;
      if (updates.ownerCompany) dbUpdates.owner_company = updates.ownerCompany;
      if (updates.ownerRuc) dbUpdates.owner_ruc = updates.ownerRuc;
      if (updates.dbName) dbUpdates.db_name = updates.dbName;
      if (updates.server) dbUpdates.server = updates.server;
      if (updates.group) dbUpdates.group_code = updates.group;
      if (updates.subscriptionActive !== undefined) dbUpdates.subscription_active = updates.subscriptionActive;

      const { error } = await supabase
        .from('clients')
        .update(dbUpdates)
        .eq('id', id);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Update client error:', error);
      return false;
    }
  },

  deleteClient: async (id: string): Promise<boolean> => {
    try {
      const { error } = await supabase
        .from('clients')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Delete client error:', error);
      return false;
    }
  },

  // ==================== CLIENT CONTACTS ====================

  getClientContacts: async (clientId: string): Promise<ClientContact[]> => {
    try {
      const { data, error } = await supabase
        .from('client_contacts')
        .select('*')
        .eq('client_id', clientId)
        .order('name', { ascending: true });

      if (error) throw error;
      if (!data) return [];

      return data.map(c => ({
        id: c.id,
        clientId: c.client_id,
        name: c.name,
        position: c.position || '',
        email: c.email || '',
        phone: c.phone || '',
        notes: c.notes || undefined
      }));
    } catch (error) {
      console.error('Get client contacts error:', error);
      return [];
    }
  },

  saveClientContact: async (contact: Omit<ClientContact, 'id'>): Promise<ClientContact | null> => {
    try {
      const { data, error } = await supabase
        .from('client_contacts')
        .insert({
          client_id: contact.clientId,
          name: contact.name,
          position: contact.position,
          email: contact.email,
          phone: contact.phone,
          notes: contact.notes || null
        })
        .select()
        .single();

      if (error) throw error;
      if (!data) return null;

      return {
        id: data.id,
        clientId: data.client_id,
        name: data.name,
        position: data.position || '',
        email: data.email || '',
        phone: data.phone || '',
        notes: data.notes || undefined
      };
    } catch (error) {
      console.error('Save client contact error:', error);
      return null;
    }
  },

  updateClientContact: async (id: string, updates: Partial<Omit<ClientContact, 'id' | 'clientId'>>): Promise<boolean> => {
    try {
      const dbUpdates: Record<string, any> = {};
      if (updates.name !== undefined) dbUpdates.name = updates.name;
      if (updates.position !== undefined) dbUpdates.position = updates.position;
      if (updates.email !== undefined) dbUpdates.email = updates.email;
      if (updates.phone !== undefined) dbUpdates.phone = updates.phone;
      if (updates.notes !== undefined) dbUpdates.notes = updates.notes || null;

      const { error } = await supabase
        .from('client_contacts')
        .update(dbUpdates as any)
        .eq('id', id);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Update client contact error:', error);
      return false;
    }
  },

  deleteClientContact: async (id: string): Promise<boolean> => {
    try {
      const { error } = await supabase
        .from('client_contacts')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Delete client contact error:', error);
      return false;
    }
  },

  // ==================== MODULAR PASSWORD MANAGER (VAULT) ====================

  getAuthorizedVaultCategories: async (): Promise<VaultCategory[]> => {
    try {
      const { data, error } = await supabase.rpc('get_authorized_vault_categories');
      if (error) throw error;
      return data || [];
    } catch (error) {
      console.error('Get vault categories error:', error);
      return [];
    }
  },

  getVaultCredentials: async (vaultCategoryId: string): Promise<VaultCredential[]> => {
    try {
      const { data, error } = await supabase.rpc('get_vault_credentials', {
        p_vault_category_id: vaultCategoryId
      });

      if (error) throw error;
      if (!data) return [];

      return data.map((r: any) => ({
        id: r.id,
        vaultCategoryId: r.vault_category_id,
        title: r.title,
        username: r.username,
        metadata: r.metadata || {},
        notes: r.notes || undefined,
        updatedAt: r.updated_at,
        lastAccessedAt: r.last_accessed_at || undefined,
        lastPasswordRotationAt: r.last_password_rotation_at || undefined,
      }));
    } catch (error) {
      console.error('Get vault credentials error:', error);
      return [];
    }
  },

  upsertVaultCredential: async (payload: VaultCredentialInput): Promise<{ success: boolean; error?: string }> => {
    try {
      const { error } = await supabase.rpc('upsert_vault_credential', {
        p_id: payload.id || null,
        p_vault_category_id: payload.vaultCategoryId,
        p_title: payload.title,
        p_username: payload.username,
        p_password: payload.password || null,
        p_metadata: payload.metadata,
        p_notes: payload.notes || null,
      });

      if (error) throw error;
      return { success: true };
    } catch (error) {
      const parsed = supabaseDataService.parseSupabaseError(error);
      console.error('Upsert vault credential error:', {
        raw: error,
        parsed,
      });
      return { success: false, error: parsed };
    }
  },

  revealVaultPassword: async (credentialId: string): Promise<string | null> => {
    try {
      const { data, error } = await supabase.rpc('reveal_vault_password', {
        p_credential_id: credentialId,
      });

      if (error) throw error;
      return (data as string) || null;
    } catch (error) {
      console.error('Reveal vault password error:', error);
      return null;
    }
  },

  deleteVaultCredential: async (credentialId: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const { error } = await supabase.rpc('delete_vault_credential', {
        p_credential_id: credentialId,
      });

      if (error) throw error;
      return { success: true };
    } catch (error) {
      const parsed = supabaseDataService.parseSupabaseError(error);
      console.error('Delete vault credential error:', {
        raw: error,
        parsed,
      });
      return { success: false, error: parsed };
    }
  },

  getVaultAuditLogs: async (): Promise<VaultAuditLog[]> => {
    try {
      const { data, error } = await supabase.rpc('get_vault_audit_logs');

      if (error) throw error;

      return (data || []).map((row: any) => ({
        id: row.id,
        credentialId: row.credential_id,
        credentialTitle: row.credential_title || 'Registro administrativo',
        vaultCategoryId: row.vault_category_id,
        vaultCategoryName: row.vault_category_name || 'Administración',
        actorUserId: row.actor_user_id,
        actorName: row.actor_name,
        action: row.action,
        createdAt: row.created_at
      }));
    } catch (error) {
      console.error('Error fetching vault audit logs:', error);
      return [];
    }
  },

  // ==================== FAVORITES ====================

  /**
   * Obtiene todos los favoritos del usuario autenticado desde Supabase.
   * Los devuelve ordenados por posición ascendente.
   */
  getUserFavorites: async (): Promise<any[]> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];

      const { data, error } = await supabase
        .from('favorites')
        .select('*')
        .eq('user_id', user.id)
        .order('position', { ascending: true });

      if (error) throw error;

      return (data || []).map((row: any) => ({
        id: row.item_id,
        type: row.type as 'document' | 'folder',
        name: row.name,
        categoryId: row.category_id,
        category: row.category_name,
        description: row.description,
        fileUrl: row.file_url,
        addedAt: new Date(row.created_at).getTime(),
      }));
    } catch (error) {
      console.error('Error fetching user favorites:', error);
      return [];
    }
  },

  /**
   * Agrega un ítem a favoritos del usuario en Supabase.
   * Si ya existe (upsert), no duplica.
   * La posición se asigna al final de la lista actual.
   */
  addUserFavorite: async (favorite: {
    id: string;
    type: 'document' | 'folder';
    name: string;
    categoryId?: string;
    category?: string;
    description?: string;
    fileUrl?: string;
  }): Promise<boolean> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return false;

      // Calcular la próxima posición
      const { count } = await supabase
        .from('favorites')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.id);

      const nextPosition = count ?? 0;

      const { error } = await supabase
        .from('favorites')
        .upsert({
          user_id: user.id,
          item_id: favorite.id,
          type: favorite.type,
          name: favorite.name,
          category_id: favorite.categoryId ?? null,
          category_name: favorite.category ?? null,
          description: favorite.description ?? null,
          file_url: favorite.fileUrl ?? null,
          position: nextPosition,
        }, { onConflict: 'user_id,item_id' });

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Error adding user favorite:', error);
      return false;
    }
  },

  /**
   * Elimina un ítem de favoritos del usuario en Supabase.
   */
  removeUserFavorite: async (itemId: string): Promise<boolean> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return false;

      const { error } = await supabase
        .from('favorites')
        .delete()
        .eq('user_id', user.id)
        .eq('item_id', itemId);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Error removing user favorite:', error);
      return false;
    }
  },

  /**
   * Guarda el orden completo de favoritos actualizando la columna `position`
   * de cada ítem. Se llama tras un reordenamiento por drag & drop.
   */
  saveUserFavoritesOrder: async (orderedIds: string[]): Promise<boolean> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return false;

      // Actualizar cada posición de forma paralela
      const updates = orderedIds.map((itemId, index) =>
        supabase
          .from('favorites')
          .update({ position: index })
          .eq('user_id', user.id)
          .eq('item_id', itemId)
      );

      await Promise.all(updates);
      return true;
    } catch (error) {
      console.error('Error saving favorites order:', error);
      return false;
    }
  },
};
