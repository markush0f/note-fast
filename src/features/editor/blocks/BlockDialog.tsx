import { Component, Fragment, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Dialog from '../../../shared/ui/Dialog';
import { useI18n } from '../../../shared/i18n';
import ChartForm, { fieldClass } from './ChartForm';
import type { BlockData } from './note-blocks';

class LoadBoundary extends Component<{ children: ReactNode; errorText: string; retryText: string }, { error: boolean; attempt: number }> {
  state = { error: false, attempt: 0 };
  static getDerivedStateFromError() { return { error: true }; }
  render() {
    return this.state.error ? <div role="alert">{this.props.errorText} <button className={fieldClass} onClick={() => this.setState({ error: false, attempt: this.state.attempt + 1 })}>{this.props.retryText}</button></div> : <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
  }
}
// A retry remounts this component, recreating a rejected React.lazy wrapper.
function LazySheet({ initial, onDirty, onApply, loadingText }: { initial: BlockData; onDirty: () => void; onApply: (data: BlockData) => void; loadingText: string }) {
  const [Editor] = useState(() => lazy(() => import('./SpreadsheetEditor')));
  return 'workbook' in initial ? <Suspense fallback={<p role="status">{loadingText}</p>}><Editor initial={initial} onDirty={onDirty} onApply={onApply} busy={false} /></Suspense> : null;
}
export default function BlockDialog({ initial, onApply, onClose }: { initial: BlockData; onApply: (data: BlockData) => string | null; onClose: () => void }) {
  const { t } = useI18n();
  const dirty = useRef(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  const close = () => { if (!dirty.current || window.confirm(t('block.discardConfirm'))) onClose(); };
  const apply = (data: BlockData) => { const message = onApply(data); if (message) setError(message); else onClose(); };
  return createPortal(<div onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === 'k' || (event.altKey && event.key.toLowerCase() === 'n'))) event.stopPropagation(); }}><Dialog wide title={'series' in initial ? t('block.editChart') : t('block.editSpreadsheet')} onClose={close}>
    <div className="mb-3 flex justify-end"><button className={fieldClass} onClick={close}>{t('common.cancel')}</button></div>
    {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
    {'series' in initial ? <ChartForm initial={initial} onDirty={() => { dirty.current = true; }} onApply={apply} busy={false} /> : <LoadBoundary errorText={t('block.sheetLoadError')} retryText={t('common.retry')}><LazySheet initial={initial} onDirty={() => { dirty.current = true; }} onApply={apply} loadingText={t('block.loadingSheet')} /></LoadBoundary>}
  </Dialog></div>, document.body);
}
