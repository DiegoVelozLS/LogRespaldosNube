import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'h1',
  'h2',
  'h3',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
  'a',
  'span',
  'img',
  'code',
  'pre',
];

const ALLOWED_ATTR = [
  'href',
  'target',
  'rel',
  'style',
  'class',
  'src',
  'alt',
  'title',
  'width',
  'height',
];

/**
 * Normaliza contenido (HTML enriquecido o texto plano legado con saltos de línea)
 * y lo sanitiza con DOMPurify para renderizado seguro en Dashboard y Anuncios.
 */
export function sanitizeAnnouncementHtml(rawContent?: string | null): string {
  if (!rawContent) return '';

  const hasHtmlTags = /<[a-z][\s\S]*>/i.test(rawContent);
  const normalized = hasHtmlTags
    ? rawContent
    : rawContent
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br />');

  return DOMPurify.sanitize(normalized, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|\/)/i,
  });
}

/**
 * Extrae texto plano limpio (útil para búsqueda y validaciones).
 */
export function getAnnouncementPlainText(value?: string | null): string {
  if (!value) return '';
  const parser = new DOMParser();
  const text = parser.parseFromString(value, 'text/html').body.textContent || value;
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Verifica si un anuncio tiene contenido visible (texto, imagen inline o imagen de portada).
 */
export function hasAnnouncementContent(html?: string | null, coverImageUrl?: string | null): boolean {
  if (coverImageUrl && coverImageUrl.trim().length > 0) return true;
  if (!html) return false;
  if (getAnnouncementPlainText(html).length > 0) return true;
  return /<img\s+[^>]*src=/i.test(html);
}
