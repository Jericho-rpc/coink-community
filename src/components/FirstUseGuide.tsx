import {useState} from 'react';
import {getScopedItem,setScopedItem} from '../storage';
import './FirstUseGuide.css';
export default function FirstUseGuide({symbol,interval,marketReady,hasAnswer,busy,input,onExample}:{symbol:string;interval:string;marketReady:boolean;hasAnswer:boolean;busy:boolean;input:string;onExample:()=>void}){
 const [open,setOpen]=useState(()=>{try{return getScopedItem('coink:first-use-guide:v1')!=='dismissed'}catch{return true}});
 const [warning,setWarning]=useState('');
 const dismiss=()=>{setOpen(false);try{setScopedItem('coink:first-use-guide:v1','dismissed')}catch{setWarning('此次已收起引导，浏览器未允许保存此偏好。')}};
 return <section className="first-use-guide" aria-label="首次研究引导">
  <header><strong>从第一轮研究开始</strong><button type="button" onClick={()=>open?dismiss():setOpen(true)}>{open?'跳过引导':'查看四步引导'}</button></header>
  {open&&<><ol><li><b>选市场与周期</b><p>当前 {symbol} · {interval}。使用图表上方切换；先核对行情来源、时间及数据状态。</p></li><li><b>写下问题，再确认发送</b><p>无需连接交易所、上传文件或开启麦克风。回答需要连接模型；只想查看行情时可点“核对数据”。</p><button type="button" disabled={busy||Boolean(input.trim())} onClick={onExample}>填入示例问题</button></li><li><b>查看证据与图形</b><p>{hasAnswer?'已出现研究回答，展开行情快照、图形依据和限制核对。':'发送后，核对回答的行情快照、图形依据和限制；不把候选结构当成交易信号。'}</p></li><li><b>核对已保存记录</b><p>回答显示“分析已保存”后，可从左侧“分析记录”重新打开。计划与预警仍需你单独确认。</p></li></ol><p role="status">{marketReady?'当前行情可供研究；请继续核对来源与时间。':'当前行情尚不可用于新研究，可先浏览历史记录或提问概念；不要据此判断市场。'}</p><details><summary>当前能力与未开放内容</summary><p>使用公开加密货币行情、手动台账和研究记录。未开放交易所私有账户连接、自动下单和实盘资产同步；内测不收取 credits。外部邮件或聊天通知延后，结果在消息中心查看。</p></details></>}
  {warning&&<p role="status">{warning}</p>}
 </section>;
}
