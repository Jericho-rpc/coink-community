import { Component, Suspense, lazy, useState, type ComponentType, type ReactNode } from 'react';
import { Spinner } from './UI';
import {useText} from '../language';
import { isFeatureAssetError, recoverRootAssetError } from '../feature-load-recovery';

class FeatureBoundary extends Component<{
  children: ReactNode; label: string; retry: () => void; t: ReturnType<typeof useText>;
}, { failed: boolean; error: unknown }> {
  state = { failed: false, error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { failed: true, error }; }
  render() {
    if (!this.state.failed) return this.props.children;
    const assetError = isFeatureAssetError(this.state.error);
    const {t}=this.props;
    return <section className="feature-error" role="alert">
      <p>{assetError ? t('页面资源需要更新','Page update required') : t(`${this.props.label}暂时无法打开。`,'Unable to open this page.')}</p>
      <p>{t(assetError ? '请重新加载页面获取当前版本。未提交的输入可能需要重新填写。' : '请重试，或切换到其他页面。重新加载后未提交的输入可能需要重新填写。','Reload for the latest version. Unsaved input may be lost.')}</p>
      <div>{!assetError && <button className="button" onClick={this.props.retry}>{t('重试加载','Retry')}</button>}
        <button className="button" onClick={() => window.location.reload()}>{t('重新加载页面','Reload page')}</button></div>
    </section>;
  }
}

/** Keep navigation and other open panels usable if a deferred module fails. */
export function loadFeature<P extends object>(load: () => Promise<{ default: ComponentType<P> }>, label: string, options: { recoverRootAssets?: boolean; fallback?:ReactNode } = {}) {
  const loadCurrent = async () => {
    try { return await load(); }
    catch (error) {
      if (options.recoverRootAssets) try {
        recoverRootAssetError(error, { storage: window.sessionStorage, reload: () => window.location.reload(), now: Date.now() });
      } catch { /* The manual recovery action remains usable if storage is unavailable. */ }
      throw error;
    }
  };
  return function DeferredFeature(props: P) {
    // Each mount gets its own lazy wrapper. A rejected first attempt must not
    // remain cached when this panel is closed and opened after recovery.
    const [feature, setFeature] = useState(() => ({ Content: lazy(loadCurrent), attempt: 0 }));
    const Content = feature.Content as ComponentType<P>;
    const retry = () => setFeature(previous => ({ Content: lazy(loadCurrent), attempt: previous.attempt + 1 }));
    const t=useText();
    return <FeatureBoundary key={feature.attempt} label={label} retry={retry} t={t}>
      <Suspense fallback={options.fallback ?? <div className="feature-loading" role="status" aria-live="polite"><Spinner /><span>{t(`正在打开${label}…`,'Loading…')}</span></div>}>
        <Content {...props} />
      </Suspense>
    </FeatureBoundary>;
  };
}
