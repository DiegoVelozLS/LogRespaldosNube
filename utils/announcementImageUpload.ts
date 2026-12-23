import { supabase } from '../services/supabaseClient';

export const ANNOUNCEMENT_IMAGES_BUCKET = 'announcement-images';
const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_IMAGE_WIDTH = 1600;
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export type AnnouncementImageFolder = 'covers' | 'inline';

/**
 * Comprime y redimensiona imágenes pesadas en el navegador antes de subirlas.
 * Los GIFs se suben sin procesar para preservar animaciones.
 */
async function optimizeImageFile(file: File): Promise<{ blob: Blob; contentType: string; ext: string }> {
  if (file.type === 'image/gif') {
    return { blob: file, contentType: 'image/gif', ext: 'gif' };
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      let { width, height } = img;
      if (width > MAX_IMAGE_WIDTH) {
        height = Math.round((height * MAX_IMAGE_WIDTH) / width);
        width = MAX_IMAGE_WIDTH;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ blob: file, contentType: file.type, ext: file.name.split('.').pop() || 'png' });
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      // Preferir WebP por mejor compresión manteniendo transparencia
      canvas.toBlob(
        (webpBlob) => {
          if (webpBlob && webpBlob.size < file.size) {
            resolve({ blob: webpBlob, contentType: 'image/webp', ext: 'webp' });
            return;
          }

          // Fallback al formato original si WebP no reduce tamaño o no está soportado
          if (file.size <= MAX_UPLOAD_SIZE_BYTES && width === img.width) {
            const fallbackExt = file.type === 'image/png' ? 'png' : 'jpg';
            resolve({ blob: file, contentType: file.type, ext: fallbackExt });
            return;
          }

          canvas.toBlob(
            (jpegBlob) => {
              if (!jpegBlob) {
                reject(new Error('No se pudo procesar la imagen seleccionada.'));
                return;
              }
              resolve({ blob: jpegBlob, contentType: 'image/jpeg', ext: 'jpg' });
            },
            'image/jpeg',
            0.85
          );
        },
        'image/webp',
        0.84
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('El archivo seleccionado no es una imagen válida.'));
    };

    img.src = objectUrl;
  });
}

/**
 * Valida, optimiza y sube una imagen de anuncio al bucket público de Supabase Storage.
 * Devuelve la URL pública lista para usar en Dashboard, Anuncios y correos.
 */
export async function uploadAnnouncementImage(
  file: File,
  folder: AnnouncementImageFolder = 'inline'
): Promise<string> {
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    throw new Error('Formato no soportado. Usa imágenes JPG, PNG, WebP o GIF.');
  }

  if (file.size > MAX_UPLOAD_SIZE_BYTES * 2) {
    throw new Error('La imagen supera el límite máximo permitido (10 MB antes de compresión).');
  }

  const { blob, contentType, ext } = await optimizeImageFile(file);

  if (blob.size > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error('La imagen sigue superando los 5 MB después de optimizarla. Intenta con una imagen más liviana.');
  }

  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const filePath = `${folder}/${uniqueSuffix}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(ANNOUNCEMENT_IMAGES_BUCKET)
    .upload(filePath, blob, {
      contentType,
      cacheControl: '31536000',
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`Error al subir la imagen: ${uploadError.message}`);
  }

  const { data } = supabase.storage
    .from(ANNOUNCEMENT_IMAGES_BUCKET)
    .getPublicUrl(filePath);

  if (!data?.publicUrl) {
    throw new Error('No se pudo obtener la URL pública de la imagen subida.');
  }

  return data.publicUrl;
}

/**
 * Elimina una imagen del bucket si pertenece a announcement-images.
 * Falla de forma silenciosa para no bloquear ediciones/eliminaciones de anuncios.
 */
export async function deleteAnnouncementImage(publicUrl?: string | null): Promise<void> {
  if (!publicUrl) return;

  try {
    const marker = `/storage/v1/object/public/${ANNOUNCEMENT_IMAGES_BUCKET}/`;
    const idx = publicUrl.indexOf(marker);
    if (idx === -1) return;

    const storagePath = decodeURIComponent(publicUrl.slice(idx + marker.length));
    if (!storagePath) return;

    await supabase.storage.from(ANNOUNCEMENT_IMAGES_BUCKET).remove([storagePath]);
  } catch (error) {
    console.warn('No se pudo eliminar la imagen anterior de Storage:', error);
  }
}
