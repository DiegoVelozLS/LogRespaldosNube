-- ================================================================
-- SOPORTE DE IMÁGENES PARA ANUNCIOS (PORTADA + INLINE)
-- ================================================================
-- 1. Agrega columna cover_image_url a public.announcements
-- 2. Crea el bucket público 'announcement-images' en Supabase Storage
-- 3. Configura políticas RLS coherentes con public.announcements
-- ================================================================

BEGIN;

-- 1. Columna opcional de imagen de cabecera (portada) en anuncios
ALTER TABLE public.announcements
  ADD COLUMN IF NOT EXISTS cover_image_url TEXT;

COMMENT ON COLUMN public.announcements.cover_image_url IS
  'URL pública (Supabase Storage) de la imagen de cabecera/portada del anuncio';

-- 2. Crear bucket público en Supabase Storage (idempotente)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'announcement-images',
  'announcement-images',
  true,
  5242880, -- 5 MB máximo por imagen
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 3. Políticas RLS para storage.objects en el bucket 'announcement-images'
DROP POLICY IF EXISTS "announcement_images_public_select" ON storage.objects;
DROP POLICY IF EXISTS "announcement_images_authenticated_insert" ON storage.objects;
DROP POLICY IF EXISTS "announcement_images_authenticated_update" ON storage.objects;
DROP POLICY IF EXISTS "announcement_images_authenticated_delete" ON storage.objects;

-- Lectura pública (necesaria para mostrar imágenes en Dashboard, Anuncios y Correos)
CREATE POLICY "announcement_images_public_select"
ON storage.objects
FOR SELECT
TO public
USING (bucket_id = 'announcement-images');

-- Subida: cualquier usuario autenticado presente en public.users (igual que crear/editar anuncios)
CREATE POLICY "announcement_images_authenticated_insert"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'announcement-images'
  AND EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid())
);

-- Actualización: cualquier usuario autenticado presente en public.users
CREATE POLICY "announcement_images_authenticated_update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'announcement-images'
  AND EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid())
)
WITH CHECK (
  bucket_id = 'announcement-images'
  AND EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid())
);

-- Eliminación: usuarios autenticados en public.users (para poder reemplazar/quitar portada al editar)
CREATE POLICY "announcement_images_authenticated_delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'announcement-images'
  AND EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid())
);

COMMIT;

-- Verificación rápida
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id = 'announcement-images';
