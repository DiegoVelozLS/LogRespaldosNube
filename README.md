# Intranet Listosoft — Plataforma Interna y Control de Respaldos

Aplicación web corporativa para la gestión operativa de **Listosoft**: intranet interna, repositorio documental conectado a Google Drive, gestor de claves cifrado, administración de accesos VPN WireGuard/Radmin, estado de servidores Windows y control/auditoría de respaldos en la nube.

> **Última actualización de la documentación:** Diciembre de 2026.

---

## Stack tecnológico

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS 4, TipTap (editor enriquecido), Recharts.
- **Backend / Base de datos / Auth:** Supabase (PostgreSQL, Row Level Security, funciones RPC, Google OAuth y Edge Functions en Deno).
- **Funciones Serverless adicionales (`api/`):** Endpoints Node.js compatibles con Vercel para el agente VPN y el aprovisionamiento de clientes.
- **Integraciones externas:** Google Drive API v3, Resend (notificaciones por correo), servidor FTP/FTPS y Azure Blob (vía AzCopy logs).

---

## Índice de documentación

La documentación detallada de cada módulo y de la infraestructura se encuentra en la carpeta `documentación/`:

| Documento | Contenido |
|---|---|
| [documentación/MODULO_VPN.md](documentación/MODULO_VPN.md) | Gestión VPN multi-servidor, túneles WireGuard y Radmin, generación de claves, agente de Windows Server y aprovisionamiento automático. |
| [documentación/MODULO_ESTADO_SERVIDORES.md](documentación/MODULO_ESTADO_SERVIDORES.md) | Estado de servidores Windows mediante reportes semanales JSON, umbrales de alerta y vista de auditoría. |
| [documentación/MODULO_RESPALDOS.md](documentación/MODULO_RESPALDOS.md) | Explorador de respaldos de clientes, auditoría de descargas (egress), logs automáticos, sincronización Azure/limpieza FTPS y tareas programadas. |
| [documentación/MODULO_GESTOR_CLAVES.md](documentación/MODULO_GESTOR_CLAVES.md) | Gestor de claves con mini-bóvedas, cifrado en base de datos, PIN diario, reseteo administrativo y auditoría. |
| [documentación/MODULO_INTRANET_Y_DOCUMENTOS.md](documentación/MODULO_INTRANET_Y_DOCUMENTOS.md) | Inicio, anuncios con correo (Resend), repositorio de documentos en Google Drive, favoritos, directorios y panel de administración. |
| [documentación/BASE_DE_DATOS_Y_PERMISOS.md](documentación/BASE_DE_DATOS_Y_PERMISOS.md) | Matriz de roles y permisos (RBAC), guía de scripts SQL, Edge Functions y referencia completa de variables de entorno. |
| [supabase/README-EMAIL.md](supabase/README-EMAIL.md) | Configuración puntual de la Edge Function `send-announcement-email` con Resend. |

---

## Ejecución local

### Requisitos previos

- **Node.js** 18 o superior
- Proyecto activo en **Supabase** con las tablas y políticas RLS aplicadas (ver [BASE_DE_DATOS_Y_PERMISOS.md](documentación/BASE_DE_DATOS_Y_PERMISOS.md)).

### Pasos

1. Instalar dependencias:
   ```bash
   npm install
   ```
2. Crear `.env.local` a partir de `.env.example` y configurar las variables del frontend:
   ```env
   VITE_SUPABASE_URL=https://tu-proyecto.supabase.co
   VITE_SUPABASE_ANON_KEY=tu_anon_key
   VITE_GOOGLE_API_KEY=tu_google_api_key
   VITE_GOOGLE_DRIVE_FOLDER_ID=id_carpeta_raiz_drive
   ```
3. Iniciar el servidor de desarrollo:
   ```bash
   npm run dev
   ```
4. Compilar para producción:
   ```bash
   npm run build
   npm run preview
   ```

---

## Estructura general del repositorio

```text
├── api/                 # Endpoints serverless (agente VPN y aprovisionamiento)
├── components/          # Vistas y modales de todos los módulos
├── documentación/       # Documentación técnica y operativa por módulo
├── public/              # Recursos estáticos (logo, favicon)
├── services/            # Clientes de Supabase, Google Drive y lógica de negocio
├── sql/                 # Migraciones, tablas, RPCs y políticas RLS
├── supabase/functions/  # Edge Functions (backup-ftp-logs, send-announcement-email)
├── types.ts             # Tipos e interfaces compartidas
└── utils/               # Utilidades (favoritos sincronizados)
```
