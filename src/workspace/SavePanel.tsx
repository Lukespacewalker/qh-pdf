import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { CompressionLevel, PdfOutputSettings } from '../domain/exportOptions';
import { createSelectedExportWorkspace, type WorkspaceState } from '../domain/workspace';
import type { ImportedDocument, PdfEngine } from '../engine/PdfEngine';
import { useI18n } from '../i18n/i18n';
import { initialOutputDraft, OutputOptions, outputSettings } from './OutputOptions';
import { OutputPreviewDialog } from './OutputPreviewDialog';
import { Icon } from '../components/Icon';

export type SaveTarget = 'all' | 'selected';
export interface DownloadChoices { target: SaveTarget; protect: boolean }
export interface DownloadChoiceProps {
  choices: DownloadChoices;
  onChoicesChange: (next: DownloadChoices) => void;
  onSettingsEdit: () => void;
}

export function SavePanel({ choices, onChoicesChange, onSettingsEdit, count, selectedCount, locked, exporting, onSave, onCancel, saveButtonRef, engine, workspace, documents, children }: {
  count: number; selectedCount: number; locked: boolean; exporting: boolean;
  onSave: (target: SaveTarget, password?: string, output?: PdfOutputSettings) => Promise<boolean>; onCancel: () => void;
  saveButtonRef: RefObject<HTMLButtonElement | null>;
  engine: PdfEngine; workspace: WorkspaceState; documents: ReadonlyMap<string, ImportedDocument>; children: ReactNode;
} & DownloadChoiceProps) {
  const { t } = useI18n();
  const { target, protect } = choices;
  const [draft, setDraft] = useState(initialOutputDraft);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<{ message: string; field?: 'password' | 'confirm' } | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [preview, setPreview] = useState<{ workspace: WorkspaceState; output: PdfOutputSettings; opener: HTMLButtonElement } | null>(null);
  const outputCount = target === 'all' ? count : selectedCount;
  const compress = draft.compression !== 'off';
  const action = target === 'selected'
    ? (compress ? 'Compress & download selected pages ({count})' : 'Download selected pages ({count})')
    : (compress ? 'Compress & download all pages ({count})' : 'Download all pages ({count})');
  const validPassword = password.length > 0 && !password.includes('\0') && new TextEncoder().encode(password).length <= 127;
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: error.field ? 'nearest' : 'center', behavior: 'instant' });
  }, [error]);
  const passwordError = error?.field && <p ref={errorRef} className="notice" id="password-error" role="alert">{t(error.message)}</p>;

  async function submit() {
    if (locked || !outputCount) return;
    setError(null);
    if (protect && !validPassword) {
      setError({ field: 'password', message: password ? 'Enter a password up to 127 UTF-8 bytes (roughly 127 English characters).' : 'Enter a password to protect this download.' });
      passwordRef.current?.focus();
      return;
    }
    if (protect && password !== confirm) {
      setError({ field: 'confirm', message: 'The passwords do not match.' });
      confirmRef.current?.focus();
      return;
    }
    try {
      const output = outputSettings(draft, outputCount);
      if (await onSave(target, protect ? password : undefined, output)) { setPassword(''); setConfirm(''); }
    } catch (error) { setError({ message: error instanceof Error ? error.message : 'Export failed' }); }
  }

  function openPreview(opener: HTMLButtonElement) {
    try {
      const snapshot = target === 'selected' ? createSelectedExportWorkspace(workspace) : {
        pages: workspace.pages.map(page => ({ ...page, ...(page.crop && { crop: { ...page.crop } }) })), selectedPageIds: [],
      };
      setPreview({ workspace: snapshot, output: outputSettings(draft, snapshot.pages.length), opener });
      setError(null);
    } catch (error) { setError({ message: error instanceof Error ? error.message : 'Invalid output settings' }); }
  }

  return <section className="save-panel" aria-labelledby="save-title">
    <div className="save-summary"><h2 id="save-title">{t('Save PDF')}</h2>
      <a href="#document-heading">{t('Back to pages')}</a>
    </div>
    <div className="save-settings" onChange={onSettingsEdit}>
      <div className="save-controls">
        <label className="field">{t('Pages to download')}
          <select id="export-pages" name="export-pages" value={target} disabled={locked} onChange={event => { onChoicesChange({ ...choices, target: event.target.value as SaveTarget }); setError(null); }}>
            <option value="all">{t('All pages ({count})', { count })}</option>
            <option value="selected" disabled={!selectedCount && target !== 'selected'}>{t('Selected pages ({count})', { count: selectedCount })}</option>
          </select>
        </label>
        <div className="field">
          <label htmlFor="compression-level">{t('Compression level')}</label>
          <select id="compression-level" name="compression" aria-describedby="compression-hint" value={draft.compression} disabled={locked}
            onChange={event => { setDraft({ ...draft, compression: event.target.value as CompressionLevel }); setError(null); }}>
            <option value="off">{t('Off')}</option>
            <option value="lossless">{t('Lossless · keep image quality')}</option>
            <option value="balanced">{t('Balanced · good image quality')}</option>
            <option value="small">{t('Smaller file · lower image quality')}</option>
          </select>
          <p className="save-options-note" id="compression-hint">{t({
            off: 'Choose Balanced for scans and photos.',
            lossless: 'Keeps image quality. Scans may stay the same size.',
            balanced: 'Compresses images while keeping their pixel dimensions.',
            small: 'Reduces image quality and can resize large JPEGs. Check fine print after saving.',
          }[draft.compression])}</p>
        </div>
      </div>
      <label className="check-label password-toggle"><input type="checkbox" checked={protect} disabled={locked}
        onChange={event => { onChoicesChange({ ...choices, protect: event.target.checked }); setPassword(''); setConfirm(''); setError(null); }} />{t('Set a password to open the PDF')}</label>
      {protect ? <div className="password-fields">
        <label className="field">{t('New PDF password')}<input ref={passwordRef} name="new-password" type="password" value={password} autoComplete="new-password" disabled={locked}
          aria-invalid={error?.field === 'password' || undefined} aria-describedby={error?.field === 'password' ? 'password-error' : undefined}
          onChange={event => { setPassword(event.target.value); setError(null); }} /></label>
        {error?.field === 'password' && passwordError}
        <label className="field">{t('Confirm password')}<input ref={confirmRef} name="confirm-password" type="password" value={confirm} autoComplete="new-password" disabled={locked}
          aria-invalid={error?.field === 'confirm' || undefined} aria-describedby={error?.field === 'confirm' ? 'password-error' : undefined}
          onChange={event => { setConfirm(event.target.value); setError(null); }} /></label>
        {error?.field === 'confirm' && passwordError}
        <p>{t('Keep this password somewhere safe. We cannot recover it. It is never saved with your workspace.')}</p>
      </div> : <p className="save-note">{t('Your next download will open without a password, even if an original file had one.')}</p>}
      <OutputOptions draft={draft} onChange={next => { setDraft(next); setError(null); }} count={outputCount} disabled={locked} />
    </div>
    {!outputCount && <p className="notice" role="status">{t('Select at least one page, or choose All pages to download the whole document.')}</p>}
    {error && !error.field && <p ref={errorRef} className="notice" role="alert">{t(error.message)}</p>}
    <div className="save-actions">
      {protect && validPassword && password === confirm && <span className="password-status" role="status"><Icon name="lock" />{t('Password is set')}</span>}
      {exporting ? <button className="btn danger" onClick={onCancel}>{t('Cancel export')}</button> : <>
        <button className="btn" disabled={locked || !outputCount} onClick={event => openPreview(event.currentTarget)}><Icon name="eye" />{t('Preview export')}</button>
        <button ref={saveButtonRef} className="btn primary" disabled={locked || !outputCount} onClick={() => void submit()}><Icon name="download" />{t(action, { count: outputCount })}</button>
      </>}
    </div>
    {children}
    {preview && <OutputPreviewDialog workspace={preview.workspace} output={preview.output} documents={documents} engine={engine}
      opener={preview.opener} onClose={() => setPreview(null)} />}
  </section>;
}
