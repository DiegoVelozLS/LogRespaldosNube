import React, { useEffect, useCallback, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import { uploadAnnouncementImage } from '../utils/announcementImageUpload';

interface RichTextEditorProps {
  content: string;
  onChange: (html: string) => void;
  placeholder?: string;
}

const TEXT_COLORS = [
  { label: 'Por defecto', value: '' },
  { label: 'Azul', value: '#2563eb' },
  { label: 'Rojo', value: '#dc2626' },
  { label: 'Verde', value: '#16a34a' },
  { label: 'Ámbar', value: '#d97706' },
  { label: 'Morado', value: '#7c3aed' },
  { label: 'Gris', value: '#475569' },
];

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  content,
  onChange,
  placeholder = 'Describe el anuncio detenidamente...'
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [showColorPicker, setShowColorPicker] = useState(false);

  const uploadAndInsertImages = useCallback(
    async (files: File[], targetEditor: ReturnType<typeof useEditor>) => {
      if (!targetEditor || files.length === 0) return;

      const imageFiles = files.filter((file) => file.type.startsWith('image/'));
      if (imageFiles.length === 0) return;

      setUploadError(null);
      setUploadingImage(true);

      try {
        for (const file of imageFiles) {
          const publicUrl = await uploadAnnouncementImage(file, 'inline');
          targetEditor
            .chain()
            .focus()
            .setImage({ src: publicUrl, alt: file.name || 'Imagen del anuncio' })
            .run();
        }
      } catch (err: any) {
        setUploadError(err?.message || 'No se pudo subir la imagen.');
      } finally {
        setUploadingImage(false);
      }
    },
    []
  );

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [2, 3],
        },
      }),
      TextStyle,
      Color,
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          class: 'text-blue-600 underline font-medium cursor-pointer',
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      }),
      Image.configure({
        inline: false,
        allowBase64: false,
        HTMLAttributes: {
          class: 'rounded-xl max-w-full h-auto my-3 border border-slate-200',
        },
      }),
    ],
    content,
    editorProps: {
      attributes: {
        class: 'rich-text-content px-4 py-3 min-h-[160px] max-h-[340px] overflow-y-auto focus:outline-none text-slate-700 text-sm leading-relaxed bg-white',
        'data-placeholder': placeholder,
      },
      handlePaste: (_view, event) => {
        const items = Array.from(event.clipboardData?.items || []);
        const files = items
          .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
          .map((item) => item.getAsFile())
          .filter((f): f is File => Boolean(f));

        if (files.length > 0 && editor) {
          event.preventDefault();
          void uploadAndInsertImages(files, editor);
          return true;
        }
        return false;
      },
      handleDrop: (_view, event) => {
        const files = Array.from(event.dataTransfer?.files || []).filter((f) =>
          f.type.startsWith('image/')
        );

        if (files.length > 0 && editor) {
          event.preventDefault();
          void uploadAndInsertImages(files, editor);
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      onChange(currentEditor.getHTML());
    },
  });

  useEffect(() => {
    if (!editor) return;
    const currentHTML = editor.getHTML();
    if (content !== currentHTML) {
      editor.commands.setContent(content || '');
    }
  }, [content, editor]);

  const setLink = useCallback(() => {
    if (!editor) return;
    const previousUrl = editor.getAttributes('link').href;
    const url = window.prompt('Ingresa la URL del enlace:', previousUrl || 'https://');

    if (url === null) {
      return;
    }

    if (url === '' || url === 'https://') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }

    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  }, [editor]);

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length > 0 && editor) {
      await uploadAndInsertImages(files, editor);
    }
  };

  if (!editor) {
    return (
      <div className="w-full h-40 bg-slate-50 border border-slate-200 rounded-xl animate-pulse flex items-center justify-center text-xs text-slate-400">
        Cargando editor...
      </div>
    );
  }

  const activeColor = editor.getAttributes('textStyle').color || '';

  return (
    <div className="border border-slate-200 rounded-xl bg-slate-50 overflow-hidden focus-within:ring-2 focus-within:ring-blue-500 focus-within:border-transparent transition shadow-xs">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1 p-2 bg-slate-100/90 border-b border-slate-200 text-slate-700">
        {/* Encabezados */}
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          className={`px-2 py-1 text-xs font-bold rounded hover:bg-white transition ${
            editor.isActive('heading', { level: 2 }) ? 'bg-white text-blue-600 shadow-xs' : ''
          }`}
          title="Título principal (H2)"
        >
          H2
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          className={`px-2 py-1 text-xs font-bold rounded hover:bg-white transition ${
            editor.isActive('heading', { level: 3 }) ? 'bg-white text-blue-600 shadow-xs' : ''
          }`}
          title="Subtítulo (H3)"
        >
          H3
        </button>

        <span className="w-px h-4 bg-slate-300 mx-1" />

        {/* Formatos básicos */}
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={`px-2 py-1 text-xs font-bold rounded hover:bg-white transition ${
            editor.isActive('bold') ? 'bg-white text-blue-600 shadow-xs' : ''
          }`}
          title="Negrita (Ctrl+B)"
        >
          B
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={`px-2 py-1 text-xs italic font-semibold rounded hover:bg-white transition ${
            editor.isActive('italic') ? 'bg-white text-blue-600 shadow-xs' : ''
          }`}
          title="Cursiva (Ctrl+I)"
        >
          I
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          className={`px-2 py-1 text-xs line-through rounded hover:bg-white transition ${
            editor.isActive('strike') ? 'bg-white text-blue-600 shadow-xs' : ''
          }`}
          title="Tachado"
        >
          S
        </button>

        {/* Color de texto */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowColorPicker((prev) => !prev)}
            className={`px-2 py-1 text-xs font-bold rounded hover:bg-white transition flex items-center gap-1 ${
              showColorPicker || activeColor ? 'bg-white shadow-xs' : ''
            }`}
            title="Color de texto"
          >
            <span style={{ color: activeColor || '#334155' }}>A</span>
            <span
              className="w-2.5 h-2.5 rounded-full border border-slate-300"
              style={{ backgroundColor: activeColor || '#334155' }}
            />
          </button>

          {showColorPicker && (
            <div className="absolute left-0 top-full mt-1 z-20 bg-white border border-slate-200 rounded-xl shadow-lg p-2 flex items-center gap-1.5">
              {TEXT_COLORS.map((colorItem) => (
                <button
                  key={colorItem.label}
                  type="button"
                  onClick={() => {
                    if (!colorItem.value) {
                      editor.chain().focus().unsetColor().run();
                    } else {
                      editor.chain().focus().setColor(colorItem.value).run();
                    }
                    setShowColorPicker(false);
                  }}
                  title={colorItem.label}
                  className={`w-6 h-6 rounded-full border transition hover:scale-110 flex items-center justify-center ${
                    activeColor === colorItem.value ? 'ring-2 ring-blue-500 ring-offset-1' : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: colorItem.value || '#ffffff' }}
                >
                  {!colorItem.value && <span className="text-[10px] font-bold text-slate-500">✕</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        <span className="w-px h-4 bg-slate-300 mx-1" />

        {/* Listas */}
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className={`p-1.5 rounded hover:bg-white transition ${
            editor.isActive('bulletList') ? 'bg-white text-blue-600 shadow-xs' : ''
          }`}
          title="Lista con viñetas"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16M2 6h.01M2 12h.01M2 18h.01" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          className={`p-1.5 rounded hover:bg-white transition ${
            editor.isActive('orderedList') ? 'bg-white text-blue-600 shadow-xs' : ''
          }`}
          title="Lista numerada"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 6h14M7 12h14M7 18h14M3 5v3m0-1.5h1.5M3 12h1.5a1 1 0 011 1v1a1 1 0 01-1 1H3m0 3h2.5" />
          </svg>
        </button>

        <span className="w-px h-4 bg-slate-300 mx-1" />

        {/* Cita */}
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          className={`p-1.5 rounded hover:bg-white transition ${
            editor.isActive('blockquote') ? 'bg-white text-blue-600 shadow-xs' : ''
          }`}
          title="Cita destacada"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
          </svg>
        </button>

        {/* Separador */}
        <button
          type="button"
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
          className="p-1.5 rounded hover:bg-white transition"
          title="Línea horizontal divisoria"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14" />
          </svg>
        </button>

        {/* Enlace */}
        <button
          type="button"
          onClick={setLink}
          className={`p-1.5 rounded hover:bg-white transition ${
            editor.isActive('link') ? 'bg-white text-blue-600 shadow-xs' : ''
          }`}
          title="Insertar o editar enlace"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
          </svg>
        </button>

        {/* Imagen inline */}
        <button
          type="button"
          disabled={uploadingImage}
          onClick={() => fileInputRef.current?.click()}
          className="px-2 py-1 text-xs font-medium rounded hover:bg-white transition flex items-center gap-1 disabled:opacity-50"
          title="Insertar imagen en el texto (también puedes arrastrar o pegar con Ctrl+V)"
        >
          {uploadingImage ? (
            <span className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          ) : (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          )}
          <span className="hidden sm:inline">{uploadingImage ? 'Subiendo...' : 'Imagen'}</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          multiple
          onChange={handleImageFileChange}
          className="hidden"
        />

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => editor.chain().focus().undo().run()}
            disabled={!editor.can().undo()}
            className="p-1.5 rounded hover:bg-white transition disabled:opacity-30 disabled:hover:bg-transparent"
            title="Deshacer (Ctrl+Z)"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a5 5 0 015 5v2m-15-7l4-4m-4 4l4 4" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().redo().run()}
            disabled={!editor.can().redo()}
            className="p-1.5 rounded hover:bg-white transition disabled:opacity-30 disabled:hover:bg-transparent"
            title="Rehacer (Ctrl+Y)"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 10H11a5 5 0 00-5 5v2m15-7l-4-4m4 4l-4 4" />
            </svg>
          </button>
        </div>
      </div>

      {uploadError && (
        <div className="px-3 py-2 bg-red-50 border-b border-red-200 text-xs text-red-700 flex items-center justify-between gap-2">
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            className="text-red-500 hover:text-red-700 font-semibold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Editor Body */}
      <EditorContent editor={editor} />

      <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-400 flex items-center justify-between">
        <span>Tip: puedes pegar capturas con Ctrl+V o arrastrar imágenes al texto.</span>
      </div>
    </div>
  );
};
