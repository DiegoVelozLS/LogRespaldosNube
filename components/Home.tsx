import React, { useState, useEffect, useRef } from 'react';
import { User, Announcement, AnnouncementCategory, AnnouncementPriority, Employee, Document } from '../types';
import { announcementService } from '../services/announcementService';
import { supabaseDataService } from '../services/supabaseDataService';
import { googleDriveService } from '../services/googleDriveService';
import { FavoritesPanel } from './FavoritesPanel';
import { ImageLightboxModal } from './ImageLightboxModal';
import { sanitizeAnnouncementHtml } from '../utils/htmlSanitizer';

interface HomeProps {
  user: User;
  onNavigate: (tab: string, options?: { categoryId?: string; categoryName?: string; documentId?: string; announcementId?: string }) => void;
}

// Iconos SVG profesionales
const MegaphoneIcon = () => (
  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
  </svg>
);

const FolderIcon = () => (
  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
  </svg>
);

const UsersIcon = () => (
  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
  </svg>
);

const ServerIcon = () => (
  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01" />
  </svg>
);

const UserIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
  </svg>
);

const DocumentIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
  </svg>
);

const CalendarIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2-2v12a2 2 0 002 2z" />
  </svg>
);

const PhoneIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
  </svg>
);

const CakeIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 15.546c-.523 0-1.046.151-1.5.454a2.704 2.704 0 01-3 0 2.704 2.704 0 00-3 0 2.704 2.704 0 01-3 0 2.704 2.704 0 00-3 0 2.704 2.704 0 01-3 0 2.701 2.701 0 00-1.5-.454M9 6v2m3-2v2m3-2v2M9 3h.01M12 3h.01M15 3h.01M21 21v-7a2 2 0 00-2-2H5a2 2 0 00-2 2v7h18zm-3-9v-2a2 2 0 00-2-2H8a2 2 0 00-2 2v2h12z" />
  </svg>
);

const MailIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
  </svg>
);

const GlobeIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
  </svg>
);

const BoltIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M13 10V3L4 14h7v7l9-11h-7z" />
  </svg>
);

const COLLAPSED_CONTENT_MAX_HEIGHT = 220;

interface AnnouncementFeedItem {
  id: string;
  announcementId: string;
  type: 'announcement';
  title: string;
  contentHtml: string;
  coverImageUrl?: string;
  createdAt: string;
  category: AnnouncementCategory;
  categoryLabel: string;
  priority: AnnouncementPriority;
  owner: string;
  isPinned: boolean;
  deadline?: string;
}

interface DocumentFeedItem {
  id: string;
  documentId: string;
  type: 'document';
  title: string;
  description: string;
  createdAt: string;
  categoryLabel: string;
  owner: string;
  isPinned: false;
  fileUrl: string;
  parentFolderId?: string;
  categoryId: string;
  categoryName: string;
}

type FeedItem = AnnouncementFeedItem | DocumentFeedItem;

interface AnnouncementFeedCardProps {
  item: AnnouncementFeedItem;
  categoryColorClass: string;
  priorityDot: React.ReactNode;
  formattedDate: string;
  onOpenAnnouncement: (announcementId: string) => void;
  onOpenImage: (src: string, title?: string) => void;
}

const AnnouncementFeedCard: React.FC<AnnouncementFeedCardProps> = ({
  item,
  categoryColorClass,
  priorityDot,
  formattedDate,
  onOpenAnnouncement,
  onOpenImage,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;

    const checkOverflow = () => {
      setIsOverflowing(el.scrollHeight > COLLAPSED_CONTENT_MAX_HEIGHT + 8);
    };

    checkOverflow();

    const imgs = Array.from(el.querySelectorAll('img'));
    imgs.forEach((img) => img.addEventListener('load', checkOverflow));

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(checkOverflow) : null;
    observer?.observe(el);

    return () => {
      imgs.forEach((img) => img.removeEventListener('load', checkOverflow));
      observer?.disconnect();
    };
  }, [item.contentHtml]);

  const handleRichContentClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && target.tagName === 'IMG') {
      const img = target as HTMLImageElement;
      if (img.src) {
        onOpenImage(img.src, img.alt || item.title);
      }
    }
  };

  return (
    <article
      className={`bg-white rounded-2xl shadow-sm border overflow-hidden hover:shadow-md transition ${
        item.priority === AnnouncementPriority.URGENT
          ? 'border-red-200 ring-1 ring-red-100'
          : item.isPinned
            ? 'border-blue-200 ring-1 ring-blue-100'
            : 'border-slate-200'
      }`}
    >
      {/* Cabecera con imagen de portada (si existe) */}
      {item.coverImageUrl ? (
        <div
          onClick={() => onOpenImage(item.coverImageUrl!, item.title)}
          className="relative group cursor-zoom-in border-b border-slate-200 bg-slate-100 overflow-hidden"
        >
          <img
            src={item.coverImageUrl}
            alt={item.title}
            className="w-full max-h-72 object-cover block transition-transform duration-300 group-hover:scale-[1.01]"
          />
          <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
            <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-blue-600 text-white shadow-xs">
              Anuncio
            </span>
            <span className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-full border backdrop-blur-xs ${categoryColorClass}`}>
              {item.categoryLabel}
            </span>
            {item.isPinned && (
              <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-white/95 text-blue-700 border border-blue-200 shadow-xs">
                📌 Destacado
              </span>
            )}
          </div>
          <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-slate-900/70 text-white text-[11px] font-medium opacity-85 group-hover:opacity-100 transition flex items-center gap-1">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v6m3-3H7" />
            </svg>
            Ampliar
          </div>
        </div>
      ) : (
        <div
          className={`px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${
            item.priority === AnnouncementPriority.URGENT
              ? 'bg-red-50/80 border-red-100'
              : item.isPinned
                ? 'bg-blue-50/70 border-blue-100'
                : 'bg-slate-50/80 border-slate-100'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-blue-600 text-white">
              Anuncio
            </span>
            <span className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-full border ${categoryColorClass}`}>
              {item.categoryLabel}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 font-medium">
              {priorityDot}
              {item.priority === AnnouncementPriority.URGENT
                ? 'Urgente'
                : item.priority === AnnouncementPriority.HIGH
                  ? 'Prioridad alta'
                  : item.priority === AnnouncementPriority.LOW
                    ? 'Prioridad baja'
                    : 'Normal'}
            </span>
            {item.isPinned && (
              <span className="text-[11px] font-semibold text-blue-700">📌 Destacado</span>
            )}
          </div>
          <span className="text-xs text-slate-500">{formattedDate}</span>
        </div>
      )}

      {/* Cuerpo del anuncio */}
      <div className="p-5 space-y-3">
        {item.coverImageUrl && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
              {priorityDot}
              {item.priority === AnnouncementPriority.URGENT
                ? 'Prioridad urgente'
                : item.priority === AnnouncementPriority.HIGH
                  ? 'Prioridad alta'
                  : item.priority === AnnouncementPriority.LOW
                    ? 'Prioridad baja'
                    : 'Prioridad normal'}
            </span>
            <span>{formattedDate}</span>
          </div>
        )}

        <h3 className="text-lg font-bold text-slate-800 leading-snug">
          {item.title}
        </h3>

        {item.contentHtml && (
          <div
            ref={contentRef}
            onClick={handleRichContentClick}
            className={`rich-text-content rich-text-content-interactive text-sm text-slate-700 leading-relaxed overflow-hidden transition-all duration-300 ${
              !expanded && isOverflowing ? 'announcement-fade-mask' : ''
            }`}
            style={!expanded && isOverflowing ? { maxHeight: `${COLLAPSED_CONTENT_MAX_HEIGHT}px` } : undefined}
            dangerouslySetInnerHTML={{ __html: item.contentHtml }}
          />
        )}
      </div>

      {/* Pie de tarjeta */}
      <div className="px-5 py-3 bg-slate-50/80 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-slate-500">
          <span>
            Por <strong className="text-slate-700 font-semibold">{item.owner}</strong>
          </span>
          {item.deadline && (
            <>
              <span>•</span>
              <span className="text-indigo-600 font-medium">
                Vigente hasta {new Date(item.deadline).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isOverflowing && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold hover:bg-slate-100 transition cursor-pointer"
            >
              {expanded ? 'Contraer ↑' : 'Ver más ↓'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenAnnouncement(item.announcementId)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-blue-600 hover:bg-blue-50 font-semibold transition cursor-pointer"
          >
            <span>Abrir en Anuncios</span>
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
      </div>
    </article>
  );
};

const Home: React.FC<HomeProps> = ({ user, onNavigate }) => {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [recentDocuments, setRecentDocuments] = useState<Document[]>([]);
  const [docCount, setDocCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [loadingDocuments, setLoadingDocuments] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title?: string } | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const [employeesData, announcementsData, googleToken] = await Promise.all([
          supabaseDataService.getEmployees(),
          announcementService.getAnnouncements(),
          supabaseDataService.getGoogleToken()
        ]);

        setEmployees(employeesData);
        setAnnouncements(announcementsData);

        void announcementService.ensureBirthdayAnnouncements(employeesData).catch(error => {
          console.error('Birthday announcements error:', error);
        });

        setLoadingDocuments(true);
        void Promise.allSettled([
          googleDriveService.getTotalDocumentCount(googleToken || undefined).then(count => {
            setDocCount(count || 0);
          }).catch(err => {
            console.error('Counter error:', err);
          }),
          googleDriveService.getRecentDocuments(googleToken || undefined, 4).then(docs => {
            setRecentDocuments(docs || []);
          }).catch(err => {
            console.error('Recent documents error:', err);
          })
        ]).finally(() => {
          setLoadingDocuments(false);
        });
      } catch (error) {
        console.error('Error loading dashboard data:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-20">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Sincronizando información</span>
        </div>
      </div>
    );
  }

  const visibleAnnouncements = announcements.filter(
    a => (!a.deadline || new Date(a.deadline) >= new Date())
  ).sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const getCategoryColor = (category: AnnouncementCategory) => {
    switch (category) {
      case AnnouncementCategory.URGENT: return 'bg-red-100 text-red-700 border-red-300';
      case AnnouncementCategory.TECH: return 'bg-blue-100 text-blue-700 border-blue-300';
      case AnnouncementCategory.RRHH: return 'bg-purple-100 text-purple-700 border-purple-300';
      case AnnouncementCategory.ADMIN: return 'bg-amber-100 text-amber-700 border-amber-300';
      default: return 'bg-slate-100 text-slate-700 border-slate-300';
    }
  };

  const getCategoryLabel = (category: AnnouncementCategory) => {
    switch (category) {
      case AnnouncementCategory.URGENT: return 'Urgente';
      case AnnouncementCategory.TECH: return 'Técnico';
      case AnnouncementCategory.RRHH: return 'RRHH';
      case AnnouncementCategory.ADMIN: return 'Administrativo';
      default: return 'General';
    }
  };

  const getPriorityIndicator = (priority: AnnouncementPriority) => {
    switch (priority) {
      case AnnouncementPriority.URGENT: return <span className="w-2 h-2 rounded-full bg-red-500" />;
      case AnnouncementPriority.HIGH: return <span className="w-2 h-2 rounded-full bg-orange-500" />;
      case AnnouncementPriority.NORMAL: return <span className="w-2 h-2 rounded-full bg-green-500" />;
      default: return <span className="w-2 h-2 rounded-full bg-slate-400" />;
    }
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffHours < 1) return 'Hace unos minutos';
    if (diffHours < 24) return `Hace ${diffHours} hora${diffHours > 1 ? 's' : ''}`;
    if (diffDays === 1) return 'Ayer';
    if (diffDays < 7) return `Hace ${diffDays} días`;
    return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const totalEmployees = employees.length;
  const totalDocuments = docCount;
  const pinnedAnnouncements = visibleAnnouncements.filter(a => a.isPinned).length;
  const documentFeed: DocumentFeedItem[] = recentDocuments
    .slice(0, 4)
    .map((document) => ({
      id: `document-${document.id}`,
      documentId: document.id,
      type: 'document' as const,
      title: document.name,
      description: document.description || `Nuevo documento disponible en la carpeta ${document.category}.`,
      createdAt: document.createdAt,
      categoryLabel: document.category,
      owner: 'Documentación',
      isPinned: false,
      fileUrl: document.fileUrl,
      parentFolderId: document.parentFolderId,
      categoryId: document.parentFolderId || 'root',
      categoryName: document.category,
    }));

  const announcementFeed: AnnouncementFeedItem[] = visibleAnnouncements.map((announcement) => ({
    id: `announcement-${announcement.id}`,
    announcementId: announcement.id,
    type: 'announcement' as const,
    title: announcement.title,
    contentHtml: sanitizeAnnouncementHtml(announcement.content),
    coverImageUrl: announcement.coverImageUrl,
    createdAt: announcement.createdAt,
    category: announcement.category,
    categoryLabel: getCategoryLabel(announcement.category),
    priority: announcement.priority,
    owner: announcement.createdByName,
    isPinned: announcement.isPinned,
    deadline: announcement.deadline,
  }));

  const activityFeed: FeedItem[] = Array.from(
    new Map<string, FeedItem>(
      [...announcementFeed, ...documentFeed].map((item) => [item.id, item])
    ).values()
  )
    .sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    })
    .slice(0, 6);

  const activityCount = activityFeed.length;

  return (
    <div className="space-y-6">
      {/* Header de bienvenida */}
      <div className="bg-gradient-to-r from-blue-600 to-blue-800 rounded-2xl p-6 text-white shadow-lg">
        <h1 className="text-2xl font-bold mb-2">
          Bienvenido, {user.name}
        </h1>
        <p className="text-blue-100">
          Intranet Corporativa de Listosoft - {new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </p>
      </div>

      {/* Widgets de acceso rápido */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          onClick={() => onNavigate('announcements')}
          className="bg-white rounded-xl p-5 shadow-sm border border-slate-200 hover:shadow-md hover:border-blue-300 transition text-left cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-blue-100 rounded-xl flex items-center justify-center text-blue-600">
              <MegaphoneIcon />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">{activityCount}</p>
              <p className="text-sm text-slate-500">Novedades</p>
            </div>
          </div>
          {pinnedAnnouncements > 0 && (
            <p className="mt-3 text-xs text-blue-600 font-medium flex items-center gap-1">
              <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
              </svg>
              {pinnedAnnouncements} importante{pinnedAnnouncements > 1 ? 's' : ''}
            </p>
          )}
          <p className="mt-3 text-xs text-slate-500 flex items-center gap-1.5">
            {loadingDocuments ? (
              <span className="inline-flex items-center gap-1.5 text-blue-600">
                <span className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin"></span>
                Actualizando documentos...
              </span>
            ) : (
              'Anuncios + documentos recientes'
            )}
          </p>
        </button>

        <button
          onClick={() => onNavigate('documents')}
          className="bg-white rounded-xl p-5 shadow-sm border border-slate-200 hover:shadow-md hover:border-green-300 transition text-left"
        >
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-green-100 rounded-xl flex items-center justify-center text-green-600">
              <FolderIcon />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">{totalDocuments}</p>
              <p className="text-sm text-slate-500">Documentos</p>
            </div>
          </div>
          <p className="mt-3 text-xs text-green-600 font-medium">
            Repositorio corporativo
          </p>
        </button>

        <button
          onClick={() => onNavigate('employees')}
          className="bg-white rounded-xl p-5 shadow-sm border border-slate-200 hover:shadow-md hover:border-purple-300 transition text-left"
        >
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-purple-100 rounded-xl flex items-center justify-center text-purple-600">
              <UsersIcon />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">{totalEmployees}</p>
              <p className="text-sm text-slate-500">Colaboradores</p>
            </div>
          </div>
          <p className="mt-3 text-xs text-purple-600 font-medium">
            Directorio de empleados
          </p>
        </button>

        <button
          onClick={() => onNavigate('password-manager')}
          className="bg-white rounded-xl p-5 shadow-sm border border-slate-200 hover:shadow-md hover:border-amber-300 transition text-left"
        >
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-amber-100 rounded-xl flex items-center justify-center text-amber-600">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-800">Claves</p>
              <p className="text-sm text-slate-500">Gestor Seguro</p>
            </div>
          </div>
          <p className="mt-3 text-xs text-amber-600 font-medium">
            Bóveda de credenciales SQL
          </p>
        </button>
      </div>

      {/* Sección de actividad reciente */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Feed principal */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <MegaphoneIcon /> Actividad reciente
            </h2>
            <div className="flex items-center gap-3">
              {loadingDocuments && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <span className="w-3 h-3 border-2 border-slate-400 border-t-transparent rounded-full animate-spin"></span>
                  Cargando documentos
                </span>
              )}
              <button
                onClick={() => onNavigate('documents')}
                className="text-sm text-green-600 hover:text-green-800 font-medium"
              >
                Ver documentación
              </button>
              <button
                onClick={() => onNavigate('announcements')}
                className="text-sm text-blue-600 hover:text-blue-800 font-medium"
              >
                Ver anuncios
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {loading ? (
              <div className="bg-white rounded-xl p-8 text-center border border-slate-200">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
                <p className="text-slate-500 mt-2 text-sm">Cargando novedades...</p>
              </div>
            ) : activityFeed.length === 0 ? (
              <div className="bg-white rounded-xl p-8 text-center border border-slate-200">
                <p className="text-slate-500 text-sm">No hay novedades disponibles por el momento.</p>
              </div>
            ) : (
              activityFeed.map((item) => {
                if (item.type === 'announcement') {
                  return (
                    <AnnouncementFeedCard
                      key={item.id}
                      item={item}
                      categoryColorClass={getCategoryColor(item.category)}
                      priorityDot={getPriorityIndicator(item.priority)}
                      formattedDate={formatDate(item.createdAt)}
                      onOpenAnnouncement={(announcementId) =>
                        onNavigate('announcements', { announcementId })
                      }
                      onOpenImage={(src, title) => setLightboxImage({ src, title })}
                    />
                  );
                }

                return (
                  <article
                    key={item.id}
                    className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden hover:shadow-md hover:border-green-200 transition"
                  >
                    {/* Cabecera unificada para documentos */}
                    <div className="px-5 py-2.5 bg-green-50/70 border-b border-green-100 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-green-600 text-white">
                          Documento
                        </span>
                        <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full border bg-white text-green-700 border-green-200">
                          {item.categoryLabel}
                        </span>
                      </div>
                      <span className="text-xs text-slate-500">{formatDate(item.createdAt)}</span>
                    </div>

                    {/* Cuerpo del documento */}
                    <div className="p-5 flex items-start gap-3.5">
                      <div className="w-11 h-11 rounded-xl bg-green-100 text-green-600 flex items-center justify-center shrink-0">
                        <DocumentIcon />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="text-base font-bold text-slate-800 leading-snug break-words">
                          {item.title}
                        </h3>
                        <p className="text-sm text-slate-600 leading-relaxed">
                          {item.description}
                        </p>
                      </div>
                    </div>

                    {/* Pie de tarjeta unificado */}
                    <div className="px-5 py-3 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
                      <span className="text-slate-500">
                        Por <strong className="text-slate-700 font-semibold">{item.owner}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate('documents', {
                            categoryId: item.categoryId || 'root',
                            categoryName: item.categoryName || item.categoryLabel,
                            documentId: item.documentId,
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-green-700 hover:bg-green-50 font-semibold transition cursor-pointer"
                      >
                        <span>Abrir en Documentos</span>
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>

        {/* Panel lateral */}
        <div className="space-y-6">
          {/* Accesos rápidos */}
          <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200">
            <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
              <BoltIcon /> Accesos Rápidos
            </h3>
            <div className="space-y-2">
              <button
                onClick={() => onNavigate('profile')}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-50 transition text-left"
              >
                <span className="text-slate-500"><UserIcon /></span>
                <span className="text-sm text-slate-700">Mi Perfil</span>
              </button>
              <a
                href="https://control-asistencias-prod.web.app/employee/permissions"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-50 transition text-left"
              >
                <span className="text-slate-500"><DocumentIcon /></span>
                <span className="text-sm text-slate-700">Solicitar Permiso</span>
              </a>
              <a
                href="https://calendar.google.com"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-50 transition text-left"
              >
                <span className="text-slate-500"><CalendarIcon /></span>
                <span className="text-sm text-slate-700">Calendario</span>
              </a>
              <button
                onClick={() => onNavigate('employees')}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-50 transition text-left"
              >
                <span className="text-slate-500"><PhoneIcon /></span>
                <span className="text-sm text-slate-700">Contactos</span>
              </button>
            </div>
          </div>

          {/* Panel de Favoritos */}
          <FavoritesPanel 
            onNavigateToFolder={(folderId, folderName) => onNavigate('documents', { categoryId: folderId, categoryName: folderName })}
          />

          {/* Cumpleaños del mes */}
          <div className="bg-white rounded-xl p-5 shadow-sm border border-slate-200">
            <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
              <CakeIcon /> Cumpleaños del Mes
            </h3>
            <div className="space-y-3">
              {employees
                .filter(e => {
                  if (!e.birthday) return false;
                  const [year, month, day] = e.birthday.split('-').map(Number);
                  const now = new Date();
                  return month === now.getMonth() + 1;
                })
                .slice(0, 3)
                .map(employee => (
                  <div key={employee.id} className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-purple-100 rounded-full flex items-center justify-center text-purple-600">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-800">
                        {employee.name} {employee.lastName}
                      </p>
                      <p className="text-xs text-slate-500">
                        {(() => {
                          if (!employee.birthday) return '-';
                          const [year, month, day] = employee.birthday.split('-').map(Number);
                          const date = new Date(year, month - 1, day);
                          return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
                        })()}
                      </p>
                    </div>
                  </div>
                ))}
              {employees.filter(e => {
                if (!e.birthday) return false;
                const [year, month, day] = e.birthday.split('-').map(Number);
                return month === new Date().getMonth() + 1;
              }).length === 0 && (
                  <p className="text-sm text-slate-500 text-center py-2">
                    No hay cumpleaños este mes
                  </p>
                )}
            </div>
          </div>

          {/* Info de la empresa */}
          <div className="bg-slate-800 rounded-xl p-5 text-white">
            <div className="flex items-center gap-3 mb-4">
              <img src="/assets/Logo-Listosoft.png" alt="Listosoft" className="h-8 w-auto" />
            </div>
            <p className="text-sm text-slate-300 mb-3">
              Soluciones tecnológicas para tu negocio
            </p>
            <div className="text-xs text-slate-400 space-y-2">
              <p className="flex items-center gap-2">
                <MailIcon /> info@listosoft.com
              </p>
              <p className="flex items-center gap-2">
                <PhoneIcon /> (02) 123-4567
              </p>
              <p className="flex items-center gap-2">
                <GlobeIcon /> www.listosoft.com
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Lightbox para ampliar imágenes de anuncios */}
      <ImageLightboxModal
        src={lightboxImage?.src || null}
        title={lightboxImage?.title}
        alt={lightboxImage?.title}
        onClose={() => setLightboxImage(null)}
      />
    </div>
  );
};

export default Home;
