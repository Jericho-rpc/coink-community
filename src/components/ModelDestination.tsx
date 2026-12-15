import {useText} from '../language';
import { createContext, useContext } from 'react';
import type { PublicSettings } from '../../shared/types';
import { modelDestination } from '../../shared/model-destination';

export const ModelSettingsContext = createContext<PublicSettings | null>(null);

export default function ModelDestination({ automatic = false, compact = false }: { automatic?: boolean; compact?: boolean }) {
  const t=useText();
  const settings = useContext(ModelSettingsContext);
  // Older community responses can be derived from the user's public config.
  // A hosted label alone must never be presented as its underlying model.
  const destination = settings?.modelDestination ?? (settings && settings.baseUrl ? modelDestination(settings) : settings?.provider === 'local' ? { kind: 'local' as const } : null);
  const status = settings?.modelCapability?.status;
  if(compact&&destination?.kind==='remote')return <div className="model-destination compact-destination" aria-label={t('资料接收模型','Model destination')}>
    <span>{t('请求模型','Model')} · <strong>{destination.requestedModel}</strong></span>
    <span>{t('接收服务','Service')} · <strong>{destination.serviceOrigin}</strong></span>
    <span>{status==='paused'?t('服务已暂停','Paused'):status==='unavailable'?t('最近检查不可用','Last check failed'):status==='available'?t('最近检查可用','Available at last check'):t('连接尚未验证','Connection not verified')}</span>
    <p>{automatic?t('每次执行按当时配置发送，模型和服务可能变化。','Each run uses the current service and model, which may change.'):t('以提交时的配置为准。网关可能转发请求，模型标识不代表实际路由。','Settings at submission apply. Gateways may route requests to a different model.')}</p>
  </div>;
  return <div className="model-destination" aria-label={t('资料接收模型','Model destination')}>
    <b>{t('当前已读取的资料接收方','Destination')}</b>
    {destination?.kind === 'remote' ? <><p>{t('请求模型：','Requested model: ')}<strong>{destination.requestedModel}</strong><br/>{t('接收服务：','Service: ')}<strong>{destination.serviceOrigin}</strong></p>
      <p>{t('服务可能通过网关转发；此处是请求中的模型标识，不能证明底层模型身份。当前问题与主动添加的附件仍会发送给该服务，请勿填写不愿发送的内容。','This service receives your question and attachments. The requested model ID does not verify the underlying model. The service may use a gateway.')}</p></>
      : <p>{destination?.kind === 'local' ? t('模型未连接。请先在偏好与模型中配置。','No model connected. Configure a model in Settings.') : destination?.kind === 'unconfigured' ? t('尚未配置可用的模型接收方，当前不能发送远程模型请求。','No remote model configured.') : t('接收模型尚未核对，请先重新读取设置；Coink AI 名称不代表底层模型身份。','Reload settings to verify the destination. Coink AI is a display name.')}</p>}
    {destination?.kind === 'remote' && <p>{status === 'paused' ? t('模型服务已暂停，当前不能提交新分析。','Model service paused.') : status === 'unavailable' ? t('最近能力检查不可用，请在设置中核对后再试。','Last check failed. Review settings.') : status === 'available' ? t('最近能力检查可用；不保证下一次请求成功。','Available at last check.') : t('模型能力尚未验证；显示接收地址不代表已通过连接检查。','Connection not verified.')}</p>}
    <p>{automatic ? t('任务按每次运行时的模型配置发送；服务或请求模型可能随站方配置变更。授权资料范围前请核对当前接收方。','Each run uses the current service and model. Check the destination before allowing access.') : t('以上为当前已加载的配置；提交时采用服务端当时的配置。更改模型设置后请重新核对。','The server uses settings at submission time. Check again after changes.')}</p>
  </div>;
}
