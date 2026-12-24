# Módulo Intranet, Documentos, Directorios y Administración

Agrupa los módulos generales de comunicación interna, documentación corporativa en Google Drive, directorio de personal, perfil de cuenta y administración central.

---

## 1. Inicio (`Home.tsx`) y Favoritos

- **Ubicación:** menú lateral *Intranet → Inicio*.
- Muestra un **feed principal unificado** de **anuncios recientes/fijados** y **documentos recién publicados** desde Google Drive, diferenciados visualmente por color (azul/rojo para anuncios y verde esmeralda para documentos) para evitar que el muro quede vacío cuando no hay comunicados activos.
- **Tarjetas de anuncios enriquecidas:** renderizan HTML real sanitizado con `DOMPurify` (`utils/htmlSanitizer.ts`) —incluyendo negritas, subtítulos, colores, listas, citas, enlaces clickeables e imágenes—, muestran la **imagen de cabecera (portada)** cuando existe, incorporan botón automático **"Ver más / Contraer"** con degradado para anuncios largos y permiten ampliar cualquier imagen con `components/ImageLightboxModal.tsx`.
- Integra el panel de **Favoritos** (`components/FavoritesPanel.tsx`, `components/FavoriteStar.tsx`, `utils/favoritesService.ts`) sincronizado con Supabase (`sql/create_favorites_table.sql`), permitiendo acceder rápidamente a documentos o accesos frecuentes.
- Cada tarjeta incluye acceso directo al elemento en su módulo correspondiente (*Abrir en Anuncios* / *Abrir en Documentos*).

---

## 2. Anuncios (`Announcements.tsx`, `AnnouncementModal.tsx`)

- **Ubicación:** menú lateral *Intranet → Anuncios*.
- **Permisos:** todos los roles autenticados (`ADMIN`, `TECH`, `SOPORTE`) pueden publicar y editar anuncios; solo `ADMIN` puede eliminarlos (`sql/fix_announcement_permissions.sql`).
- **Características principales:**
  - Editor de texto enriquecido basado en **TipTap** (`components/RichTextEditor.tsx`) con encabezados, negrita, cursiva, tachado, **selector de color de texto**, listas, citas, enlaces e **imágenes dentro del cuerpo** (botón de subida, arrastrar y soltar o pegar capturas con `Ctrl+V`).
  - **Imagen de cabecera (portada) opcional** (`cover_image_url`) cargada desde `AnnouncementModal.tsx`, visible tanto en el Dashboard (`Home.tsx`) como en la vista de Anuncios (`Announcements.tsx`) con zoom/lightbox (`components/ImageLightboxModal.tsx`).
  - **Almacenamiento y optimización de imágenes (`utils/announcementImageUpload.ts`):** comprime y redimensiona automáticamente en el cliente (WebP/JPEG máx. 1600px, respetando GIFs) y sube al bucket público `announcement-images` de Supabase Storage (`sql/add_announcement_images.sql`), limpiando portadas antiguas al reemplazar o eliminar anuncios.
  - **Sanitización HTML (`utils/htmlSanitizer.ts`):** todo el contenido enriquecido se sanea con `DOMPurify` antes de renderizarse en `Home.tsx` y `Announcements.tsx`.
  - Categorías (`GENERAL`, `TECH`, `RRHH`, `ADMIN`, `URGENT`) y prioridades (`LOW`, `NORMAL`, `HIGH`, `URGENT`).
  - **Fecha de vigencia** (`deadline`) y opción de fijar anuncio (`isPinned`).
  - Visibilidad segmentada por roles (`visibleRoles`).
  - **Notificación por correo electrónico** opcional al publicar: permite enviar a todos los usuarios o a destinatarios seleccionados mediante `services/announcementService.ts` y la Edge Function `supabase/functions/send-announcement-email/index.ts` (Resend), incluyendo la imagen de portada e imágenes responsivas en el cuerpo del correo. Ver detalles de despliegue en [supabase/README-EMAIL.md](../supabase/README-EMAIL.md).

---

## 3. Repositorio de Documentos (`DocumentRepository.tsx`)

- **Ubicación:** menú lateral *Intranet → Documentos*.
- **Integración con Google Drive (`services/googleDriveService.ts`):**
  - Lee la estructura de carpetas y archivos desde la carpeta raíz configurada en `VITE_GOOGLE_DRIVE_FOLDER_ID` usando `VITE_GOOGLE_API_KEY` y el `provider_token` de Google OAuth (guardado en `localStorage` al iniciar sesión con Google y refrescado en segundo plano desde `App.tsx`).
  - Soporta **navegación jerárquica multinivel** (carpetas dentro de carpetas con botón *Volver* y ruta de migas de pan), además de archivos colocados directamente en la raíz.
  - Incluye **buscador global y filtros**, vista en cuadrícula/lista, marcado de **favoritos** y resolución de accesos directos (*shortcuts*) de Drive.
  - **Caché en `sessionStorage`:** TTL de **5 minutos** (`google_drive_folder_v3_*`) con límites de seguridad de recorrido (`DRIVE_MAX_DEPTH = 6`, `DRIVE_MAX_FOLDERS = 150`, `DRIVE_PAGE_SIZE = 1000`).

---

## 4. Directorio de Empleados y Clientes

- **Directorio de Empleados** (`components/EmployeeDirectory.tsx`): listado y edición de datos del personal (departamento, cargo, teléfono, extensión, cumpleaños, fecha de ingreso, foto). Tablas y políticas en `sql/create_employees_table.sql`, `sql/fix_employees_rls.sql`, `sql/fix_employee_delete_policy.sql` y `sql/fix_employee_rls_tech_soporte.sql`.
- **Directorio de Clientes** (`components/ClientDirectory.tsx`): gestión de clientes, empresas dueñas, RUC, base de datos, servidor y contactos (`sql/create_clients_table.sql`, `sql/create_client_contacts_table.sql`). *Nota:* el botón de acceso en el menú lateral de `App.tsx` se encuentra oculto temporalmente (`{false && ...}`).

---

## 5. Perfil de Cuenta (`AccountProfile.tsx`)

- Accesible haciendo clic en el nombre del usuario en la parte inferior del menú lateral.
- Permite consultar el perfil del usuario autenticado y actualizar sus datos/contraseña.

---

## 6. Panel de Administración (`AdminPanel.tsx`)

- **Ubicación:** menú lateral *Administración* (exclusivo para rol `ADMIN`).
- Se organiza en cinco pestañas principales:
  1. **Programaciones (`schedules`):** creación, edición y eliminación de tareas programadas de respaldo (`backup_schedules`) y toggles de visibilidad de los módulos de respaldos programados (`system_settings`).
  2. **Usuarios (`users`):** alta, edición de rol (`ADMIN`, `TECH`, `SOPORTE`), eliminación de usuarios y **reseteo de PIN de bóveda** con motivo obligatorio.
  3. **Auditoría Bóveda (`vault-audit`):** historial filtrable de accesos y cambios en el Gestor de Claves.
  4. **Config. Bóvedas (`vault-config`):** administración de mini-bóvedas, campos personalizados y políticas de acceso (`VaultConfiguration.tsx`).
  5. **Auditoría Descargas (`download-audit`):** panel de consumo de ancho de banda (GBs y costo estimado Azure) y listado/borrado de registros de descargas de respaldos (`BackupDownloadAudit.tsx`).
