import { ShieldCheck } from 'lucide-react';

export default function ExchangeAccount() {
  return <section className="exchange-panel">
    <div className="exchange-heading"><span className="exchange-icon"><ShieldCheck size={21}/></span>
      <div><h3>研究预算与手工台账</h3>
        <p>MVP使用公开行情与手工台账，不接入交易所私有账户，不下单，也不发送交易指令。</p>
        <p>参考余额由你设置，持仓与成交由你记录；记录开仓、平仓只更新台账。旧版连接资料保留，本版本不用于连接或同步资产。</p>
      </div>
    </div>
  </section>;
}
