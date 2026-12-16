import { useCallback, useEffect, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { ImportedDocument, PdfEngine } from '../engine/PdfEngine';
import type { ThumbnailScheduler } from '../engine/ThumbnailScheduler';
import type { WorkspacePage } from '../domain/workspace';
import { croppedSize } from '../domain/crop';
import { useI18n } from '../i18n/i18n';
import { useWorkspaceStore } from './useWorkspaceStore';
import { Icon } from '../components/Icon';

export function PageCard({ page, index, doc, engine, scheduler, disabled, selectionDisabled, last, onPreview }: {
  page: WorkspacePage; index: number; doc: ImportedDocument; engine: PdfEngine; scheduler: ThumbnailScheduler; disabled: boolean; selectionDisabled: boolean; last: boolean;
  onPreview: (pageId: string, opener: HTMLButtonElement) => void;
}) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: page.id, disabled });
  const [thumb, setThumb] = useState('');
  const [previewFailed, setPreviewFailed] = useState(false);
  const [cardNode, setCardNode] = useState<HTMLElement | null>(null);
  const [thumbnailPriority, setThumbnailPriority] = useState<number | null>(null);
  const selected = useWorkspaceStore(s => s.history.present.selectedPageIds.includes(page.id));
  const select = useWorkspaceStore(s => s.select);
  const move = useWorkspaceStore(s => s.move);
  const source = doc.pages[page.sourcePageIndex];
  const sideways = page.rotation === 90 || page.rotation === 270;
  const size = source && croppedSize(sideways ? source.height : source.width, sideways ? source.width : source.height, page.crop);
  const orientation = size && (size.width === size.height ? 'Square' : size.width > size.height ? 'Landscape' : 'Portrait');
  const maxEdge = index === 0 && last ? 1024 : 480;
  const setCardRef = useCallback((node: HTMLElement | null) => {
    setNodeRef(node);
    setCardNode(node);
  }, [setNodeRef]);

  useEffect(() => {
    if (!cardNode) return;
    if (typeof IntersectionObserver === 'undefined') {
      setThumbnailPriority(100);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) {
        setThumbnailPriority(null);
        return;
      }
      const visible = entry.boundingClientRect.bottom >= 0 && entry.boundingClientRect.top <= window.innerHeight;
      setThumbnailPriority(visible ? 100 : 10);
    }, { rootMargin: '600px 0px' });
    observer.observe(cardNode);
    return () => observer.disconnect();
  }, [cardNode]);

  useEffect(() => {
    setThumb('');
    setPreviewFailed(false);
    if (thumbnailPriority === null) return;
    let url = '';
    let disposed = false;
    const controller = new AbortController();
    const job = scheduler.schedule(() => engine.renderPage(doc, page.sourcePageIndex, {
      maxWidth: maxEdge, maxHeight: maxEdge, rotation: page.rotation, crop: page.crop, signal: controller.signal,
    }), thumbnailPriority);
    job.promise.then(blob => {
      if (disposed) return;
      url = URL.createObjectURL(blob);
      setThumb(url);
    }).catch(error => {
      if (!disposed && (!(error instanceof DOMException) || error.name !== 'AbortError')) setPreviewFailed(true);
    });
    return () => {
      disposed = true;
      controller.abort();
      job.cancel();
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc, engine, page.sourcePageIndex, page.crop, page.rotation, maxEdge, scheduler, thumbnailPriority]);

  return <article ref={setCardRef} className={`card ${selected ? 'selected' : ''} ${isDragging ? 'dragging' : ''}`}
    style={{ transform: CSS.Transform.toString(transform), transition }} aria-label={t('Page {page} from {file}', { page: index + 1, file: doc.fileName })}
    onFocusCapture={event => {
      const toolbar = document.querySelector<HTMLElement>('.toolbar');
      if (!toolbar || getComputedStyle(toolbar).position !== 'sticky' || !(event.target instanceof HTMLElement)) return;
      if (!event.target.matches(':focus-visible')) return;
      const toolbarRect = toolbar.getBoundingClientRect();
      const targetRect = event.target.getBoundingClientRect();
      if (targetRect.top < toolbarRect.bottom + 8 && targetRect.bottom > toolbarRect.top) {
        event.target.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
    }}>
    <div className="card-top-controls">
      <span className="num">{index + 1}</span>
      <button ref={setActivatorNodeRef} className="drag-handle" {...attributes} {...listeners}
        aria-label={t('Drag page {page} to reorder', { page: index + 1 })} disabled={disabled}><span aria-hidden="true">⠿</span> {t('Drag')}</button>
      <label className="page-selection">
        <input type="checkbox" checked={selected} disabled={selectionDisabled}
          aria-label={selected
            ? t('Remove page {page} from selection ({file})', { page: index + 1, file: doc.fileName })
            : t('Add page {page} from {file} to selection', { page: index + 1, file: doc.fileName })}
          onChange={() => select(page.id, { additive: true, range: false })} />
        <span>{selected ? t('Selected') : t('Select')}</span>
      </label>
    </div>
    <button className="page-thumbnail"
      aria-label={t('Select page {page} from {file}', { page: index + 1, file: doc.fileName })}
      disabled={selectionDisabled} aria-pressed={selected}
      onClick={event => select(page.id, { additive: event.ctrlKey || event.metaKey, range: event.shiftKey })}>
      {thumb && <img src={thumb} alt="" draggable={false} />}
      {previewFailed && <span role="status">{t('Preview unavailable')}</span>}
    </button>
    <div className="meta"><strong title={doc.fileName}>{doc.fileName}</strong>
      <span>{orientation && t(orientation)}{page.rotation ? ` · ${page.rotation}°` : ''}</span>
    </div>
    <div className="page-actions">
      <button className="btn page-preview-button" type="button" disabled={disabled}
        aria-label={t('Preview page {page} from {file}', { page: index + 1, file: doc.fileName })}
        onClick={event => onPreview(page.id, event.currentTarget)}><Icon name="eye" />{t('Preview')}</button>
      <button className="btn" onClick={() => move(page.id, -1)} disabled={disabled || index === 0} aria-label={t('Move page {page} left', { page: index + 1 })}><Icon name="left" /></button>
      <button className="btn" onClick={() => move(page.id, 1)} disabled={disabled || last} aria-label={t('Move page {page} right', { page: index + 1 })}><Icon name="right" /></button>
    </div>
  </article>;
}
