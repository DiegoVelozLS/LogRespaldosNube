import React, { useEffect, useState } from 'react';
import { Employee, User } from '../types';
import { supabaseDataService } from '../services/supabaseDataService';

interface AccountProfileProps {
  user: User;
  onEmployeeUpdated?: (employee: Employee | null) => void;
}

const AccountProfile: React.FC<AccountProfileProps> = ({ user, onEmployeeUpdated }) => {
  const [employee, setEmployee] = useState<Employee | null>(user.employee ?? null);
  const [isLoadingEmployee, setIsLoadingEmployee] = useState(!user.employee);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [formData, setFormData] = useState({
    phone: user.employee?.phone || '',
    extension: user.employee?.extension || '',
    birthday: user.employee?.birthday || '',
  });

  useEffect(() => {
    let isMounted = true;
    const loadEmployee = async () => {
      setIsLoadingEmployee(true);
      const linked = await supabaseDataService.getEmployeeByUserId(user.id, user.email);
      if (!isMounted) return;
      setEmployee(linked);
      setFormData({
        phone: linked?.phone || '',
        extension: linked?.extension || '',
        birthday: linked?.birthday || '',
      });
      if (onEmployeeUpdated) {
        onEmployeeUpdated(linked);
      }
      setIsLoadingEmployee(false);
    };

    loadEmployee();
    return () => {
      isMounted = false;
    };
  }, [user.id, user.email]);

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return 'No registrado';
    const [year, month, day] = dateStr.split('-').map(Number);
    if (!year || !month || !day) return dateStr;
    const date = new Date(year, month - 1, day);
    return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  };

  const handleSaveSelfProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee) return;

    setIsSaving(true);
    setFeedback(null);
    const result = await supabaseDataService.updateEmployee(employee.id, {
      phone: formData.phone.trim(),
      extension: formData.extension.trim(),
      birthday: formData.birthday,
    });

    if (result.success) {
      const updated: Employee = {
        ...employee,
        phone: formData.phone.trim() || undefined,
        extension: formData.extension.trim() || undefined,
        birthday: formData.birthday || undefined,
      };
      setEmployee(updated);
      if (onEmployeeUpdated) {
        onEmployeeUpdated(updated);
      }
      setIsEditing(false);
      setFeedback({ type: 'success', message: 'Tus datos se actualizaron y ya se reflejan en el Directorio de Empleados.' });
    } else {
      setFeedback({ type: 'error', message: result.error || 'No se pudieron guardar los cambios.' });
    }
    setIsSaving(false);
  };

  const displayName = employee?.name || user.name;
  const displayLastName = employee?.lastName || user.lastName;
  const initials = `${displayName?.[0] || ''}${displayLastName?.[0] || ''}`.toUpperCase();

  return (
    <div className="space-y-8 animate-fadeIn">
      <div>
        <h2 className="text-3xl font-bold text-slate-800">Mi Cuenta</h2>
        <p className="text-slate-500">Información de tu perfil de usuario y ficha de colaborador</p>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-sm font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.message}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Avatar y Resumen */}
        <div className="lg:col-span-1">
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 text-center">
            <div className="w-32 h-32 bg-gradient-to-br from-blue-500 to-blue-600 rounded-full flex items-center justify-center mx-auto mb-4 text-white text-5xl font-bold overflow-hidden">
              {employee?.photoUrl ? (
                <img src={employee.photoUrl} alt={displayName} className="w-full h-full object-cover" />
              ) : (
                initials
              )}
            </div>
            <h3 className="text-2xl font-bold text-slate-800">
              {displayName} {displayLastName}
            </h3>
            {employee?.position && (
              <p className="text-slate-600 font-medium mt-1">{employee.position}</p>
            )}
            {employee?.department && (
              <p className="text-sm text-slate-400 mt-0.5">{employee.department}</p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <span className="inline-block px-4 py-1.5 bg-blue-50 text-blue-600 rounded-full text-xs font-bold uppercase tracking-wider">
                {user.role}
              </span>
              {employee && (
                <span className="inline-block px-3 py-1.5 bg-emerald-50 text-emerald-700 rounded-full text-xs font-semibold">
                  Vinculado al Directorio
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Información Detallada */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-xl font-bold text-slate-800">Información Personal</h3>
              {employee && !isEditing && (
                <button
                  type="button"
                  onClick={() => {
                    setFormData({
                      phone: employee.phone || '',
                      extension: employee.extension || '',
                      birthday: employee.birthday || '',
                    });
                    setFeedback(null);
                    setIsEditing(true);
                  }}
                  className="px-4 py-2 text-sm font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg transition"
                >
                  Editar mis datos
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Nombre</label>
                <p className="text-lg font-semibold text-slate-800">{displayName}</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Apellido</label>
                <p className="text-lg font-semibold text-slate-800">{displayLastName}</p>
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Correo Electrónico</label>
                <p className="text-lg font-semibold text-slate-800">{user.email}</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Rol del Sistema</label>
                <p className="text-lg font-semibold text-slate-800">
                  {user.role === 'ADMIN' ? 'Administrador' :
                   user.role === 'TECH' ? 'Técnico' : 'Soporte'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">ID de Usuario</label>
                <p className="text-sm font-mono text-slate-600 break-all">#{user.id}</p>
              </div>
            </div>

            {/* Sección de datos del Directorio de Empleados */}
            <div className="pt-6 border-t border-slate-100">
              <h4 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-4">
                Ficha de Colaborador
              </h4>

              {isLoadingEmployee ? (
                <p className="text-sm text-slate-400">Cargando ficha de colaborador...</p>
              ) : !employee ? (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-600">
                  Tu cuenta aún no está vinculada a una ficha en el <strong>Directorio de Empleados</strong>. Cuando se vincule (automáticamente por tu correo corporativo o desde el Directorio), verás aquí tu departamento, cargo, teléfono y fecha de nacimiento.
                </div>
              ) : isEditing ? (
                <form onSubmit={handleSaveSelfProfile} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">
                        Teléfono
                      </label>
                      <input
                        type="tel"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        placeholder="Ej: 0991234567"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">
                        Extensión
                      </label>
                      <input
                        type="text"
                        value={formData.extension}
                        onChange={(e) => setFormData({ ...formData, extension: e.target.value })}
                        placeholder="Ej: 104"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">
                        Fecha de Nacimiento
                      </label>
                      <input
                        type="date"
                        value={formData.birthday}
                        onChange={(e) => setFormData({ ...formData, birthday: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsEditing(false)}
                      disabled={isSaving}
                      className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition disabled:opacity-60"
                    >
                      {isSaving ? 'Guardando...' : 'Guardar Cambios'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Departamento</label>
                    <p className="text-base font-semibold text-slate-800">{employee.department || 'No asignado'}</p>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Cargo</label>
                    <p className="text-base font-semibold text-slate-800">{employee.position || 'No asignado'}</p>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Teléfono</label>
                    <p className="text-base font-semibold text-slate-800">{employee.phone || 'No registrado'}</p>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Extensión</label>
                    <p className="text-base font-semibold text-slate-800">{employee.extension ? `Ext. ${employee.extension}` : 'No registrada'}</p>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Fecha de Nacimiento</label>
                    <p className="text-base font-semibold text-slate-800">{formatDate(employee.birthday)}</p>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Fecha de Ingreso</label>
                    <p className="text-base font-semibold text-slate-800">{formatDate(employee.hireDate)}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Permisos según el rol */}
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200">
            <h3 className="text-xl font-bold text-slate-800 mb-6">Permisos y Accesos</h3>

            <div className="space-y-3">
              {user.role === 'ADMIN' && (
                <>
                  <div className="flex items-center gap-3 p-3 bg-green-50 rounded-lg">
                    <svg className="w-5 h-5 text-green-600" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                    <span className="text-sm font-medium text-slate-700">Gestión completa de usuarios</span>
                  </div>
                  <div className="flex items-center gap-3 p-3 bg-green-50 rounded-lg">
                    <svg className="w-5 h-5 text-green-600" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                    <span className="text-sm font-medium text-slate-700">Programación y edición de respaldos</span>
                  </div>
                  <div className="flex items-center gap-3 p-3 bg-green-50 rounded-lg">
                    <svg className="w-5 h-5 text-green-600" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                    <span className="text-sm font-medium text-slate-700">Acceso a todas las estadísticas</span>
                  </div>
                </>
              )}

              {user.role === 'TECH' && (
                <>
                  <div className="flex items-center gap-3 p-3 bg-green-50 rounded-lg">
                    <svg className="w-5 h-5 text-green-600" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                    <span className="text-sm font-medium text-slate-700">Registro de respaldos</span>
                  </div>
                  <div className="flex items-center gap-3 p-3 bg-green-50 rounded-lg">
                    <svg className="w-5 h-5 text-green-600" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                    <span className="text-sm font-medium text-slate-700">Vista de calendario y tareas</span>
                  </div>
                </>
              )}

              {user.role === 'SOPORTE' && (
                <>
                  <div className="flex items-center gap-3 p-3 bg-green-50 rounded-lg">
                    <svg className="w-5 h-5 text-green-600" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                    <span className="text-sm font-medium text-slate-700">Acceso a Intranet</span>
                  </div>
                  <div className="flex items-center gap-3 p-3 bg-green-50 rounded-lg">
                    <svg className="w-5 h-5 text-green-600" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                    <span className="text-sm font-medium text-slate-700">Anuncios, documentos y directorio</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AccountProfile;
