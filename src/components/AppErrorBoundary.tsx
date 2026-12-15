import { Component, type ReactNode } from 'react';
import { getLanguage } from '../language';

export default class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    const en=getLanguage()==='en';
    return <main className="app-error" role="alert" style={{ padding: '48px 24px', maxWidth: 640, margin: '0 auto', lineHeight: 1.9 }}>
      <h1>{en?'Page unavailable':'页面暂时无法显示'}</h1>
      <p>{en?'Your saved analyses and account records are safe. Reload the page. You may need to re-enter unsaved changes.':'已保存的分析和账户记录仍保留。请重新加载页面；未提交的输入可能需要重新填写。'}</p>
      <button className="button primary" onClick={() => window.location.reload()}>{en?'Reload':'重新加载'}</button>
    </main>;
  }
}
