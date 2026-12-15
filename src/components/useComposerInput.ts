import { useCallback, useEffect, useRef, useState } from 'react';
import { attachmentSchema, IMAGE_ATTACHMENT_BYTES, TEXT_ATTACHMENT_BYTES, type AnalysisAttachment } from '../../shared/attachment';

export type ComposerAttachment = AnalysisAttachment;
type VoiceResult = { isFinal?: boolean; 0: { transcript: string } };
type VoiceEvent = { resultIndex?: number; results: ArrayLike<VoiceResult> };
type VoiceRecognition = {
  lang: string; interimResults: boolean;
  onresult: ((event: VoiceEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void; stop(): void; abort(): void;
};

/** Async input belongs to the draft that started it, including its chart scope. */
export function useComposerInput(scope: string, disabled: boolean, onText: (text: string) => void, toast: (text: string) => void) {
  const [attachment, setAttachment] = useState<ComposerAttachment | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const current = useRef({ scope, disabled, onText, toast }); current.current = { scope, disabled, onText, toast };
  const mounted = useRef(true), generation = useRef(0), reader = useRef<FileReader | null>(null);
  const recognition = useRef<VoiceRecognition | null>(null), stopping = useRef(false);

  const cancelPendingAttachment = useCallback(() => {
    generation.current++;
    const previous = reader.current; reader.current = null;
    if (previous) {
      previous.onload = previous.onerror = previous.onabort = null;
      if (previous.readyState === FileReader.LOADING) previous.abort();
    }
    if (mounted.current) setPendingAttachment(null);
  }, []);
  const cancelVoice = useCallback(() => {
    const previous = recognition.current; recognition.current = null; stopping.current = false;
    if (previous) {
      previous.onresult = previous.onend = previous.onerror = null;
      try { previous.abort(); } catch { /* The browser may already have ended it. */ }
    }
    if (mounted.current) setListening(false);
  }, []);
  const clearAttachment = useCallback(() => { cancelPendingAttachment(); setAttachment(null); }, [cancelPendingAttachment]);
  const adoptAttachment = useCallback((value: ComposerAttachment | null) => { cancelPendingAttachment(); setAttachment(value); }, [cancelPendingAttachment]);
  const cancelCapture = useCallback(() => { cancelPendingAttachment(); cancelVoice(); }, [cancelPendingAttachment, cancelVoice]);
  useEffect(() => { clearAttachment(); cancelVoice(); }, [scope, clearAttachment, cancelVoice]);
  useEffect(() => { if (disabled) cancelCapture(); }, [disabled, cancelCapture]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; cancelCapture(); };
  }, [cancelCapture]);

  const attach = useCallback((file?: File) => {
    if (!file || current.current.disabled) return;
    const inferred = ({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif'} as Record<string,string>)[file.name.split('.').at(-1)?.toLowerCase() || ''];
    const type = file.type || inferred || '', image = type.startsWith('image/');
    if (image && !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(type)) { current.current.toast('支持 PNG、JPG、WEBP、GIF 图片'); return; }
    if (!file.size) { current.current.toast('附件为空，请选择有内容的文件'); return; }
    if (file.name.length > 250) { current.current.toast('附件名称过长，请缩短到 250 个字符以内'); return; }
    if (file.size > (image ? IMAGE_ATTACHMENT_BYTES : TEXT_ATTACHMENT_BYTES)) { current.current.toast(image ? '图片最大 4 MB' : '文本附件最大 20 KB'); return; }
    if (!image && !/\.(txt|md|csv|json)$/i.test(file.name)) { current.current.toast('支持图片或 TXT、Markdown、CSV、JSON 文本'); return; }
    cancelPendingAttachment(); setAttachment(null); setPendingAttachment(file.name);
    const id = generation.current, owner = current.current.scope, operation = new FileReader(); reader.current = operation;
    const valid = () => mounted.current && !current.current.disabled && owner === current.current.scope && id === generation.current && reader.current === operation;
    operation.onload = () => {
      if (!valid()) return;
      reader.current = null; setPendingAttachment(null);
      let text = '';
      if (!image) {
        if (!(operation.result instanceof ArrayBuffer)) { current.current.toast('附件读取失败，请重新选择'); return; }
        try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(operation.result); }
        catch { current.current.toast('文本不是有效的 UTF-8，未读取或截断；请转换为 UTF-8 后上传'); return; }
      } else if (typeof operation.result !== 'string') { current.current.toast('附件读取失败，请重新选择'); return; }
      const parsed = attachmentSchema.safeParse(image ? { name: file.name, type, dataUrl: (operation.result as string).replace(/^data:[^;]*;base64,/, `data:${type};base64,`) } : { name: file.name, text });
      if (!parsed.success) { current.current.toast(parsed.error.issues[0]?.message || '附件内容无效，请重新选择'); return; }
      setAttachment(parsed.data);
    };
    operation.onerror = () => {
      if (!valid()) return;
      reader.current = null; setPendingAttachment(null); current.current.toast('附件读取失败，请重新选择');
    };
    try { if (image) operation.readAsDataURL(file); else operation.readAsArrayBuffer(file); }
    catch { if (valid()) { cancelPendingAttachment(); current.current.toast('附件读取失败，请重新选择'); } }
  }, [cancelPendingAttachment]);

  const voice = useCallback(() => {
    if (current.current.disabled) return;
    if (recognition.current) {
      if (stopping.current) return;
      stopping.current = true;
      try { recognition.current.stop(); }
      catch { cancelVoice(); current.current.toast('语音输入已停止，请重新开始'); }
      return;
    }
    const browser = window as typeof window & { SpeechRecognition?: new () => VoiceRecognition; webkitSpeechRecognition?: new () => VoiceRecognition };
    const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Speech) { current.current.toast('当前浏览器未提供语音识别，请使用文字输入'); return; }
    let operation: VoiceRecognition;
    try { operation = new Speech(); }
    catch { current.current.toast('语音识别未能启动，请检查麦克风权限'); return; }
    const owner = current.current.scope;
    const valid = () => mounted.current && !current.current.disabled && owner === current.current.scope && recognition.current === operation;
    operation.lang = 'zh-CN'; operation.interimResults = false;
    recognition.current = operation; stopping.current = false;
    let consumed = 0;
    operation.onresult = event => {
      if (!valid()) return;
      for (let index = Math.max(event.resultIndex ?? 0, consumed); index < event.results.length; index++) {
        const result = event.results[index]; if (result.isFinal === false) continue;
        const text = result[0]?.transcript;
        if (text) current.current.onText(text);
        consumed = index + 1;
      }
    };
    operation.onend = () => { if (recognition.current === operation) cancelVoice(); };
    operation.onerror = event => {
      if (!valid()) return;
      cancelVoice();
      if (event.error === 'aborted') return;
      const errors: Record<string, string> = { 'not-allowed': '麦克风或语音权限未开启，仍可使用文字输入', 'service-not-allowed': '浏览器不允许使用语音服务，仍可使用文字输入', 'audio-capture': '无法读取麦克风，仍可使用文字输入', 'no-speech': '未识别到语音，请重试或使用文字', network: '语音服务连接失败，仍可使用文字输入', 'language-not-supported': '语音服务不支持当前语言，请使用文字输入' };
      current.current.toast(errors[event.error] ?? '语音识别未完成，请重试');
    };
    try { operation.start(); setListening(true); }
    catch { cancelVoice(); current.current.toast('语音识别未能启动，请检查麦克风权限'); }
  }, [cancelVoice]);
  return { attachment, pendingAttachment, attach, clearAttachment, adoptAttachment, listening, voice, cancelCapture };
}
