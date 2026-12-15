import { memoryAssertionNames, type MemoryProvenance as Provenance } from '../../shared/memory-provenance';
import {useText} from '../language';

export default function MemoryProvenance({ value }: { value?: Provenance | null }) {
  const t=useText();
  const names={'user-statement':'User statement',observation:'Observation',hypothesis:'Hypothesis','verified-result':'User-marked result'};
  if (!value) return <p>{t('来源与性质：未提供。','Source and type not provided.')}</p>;
  return <div className="memory-provenance">
    <p>{t('性质：','Type: ')}{t(memoryAssertionNames[value.assertion],names[value.assertion])}</p>
    <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t('原来源（用户提供）：','Source supplied by user: ')}{value.source}</p>
    {value.verification && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t('验证依据（用户提供）：','Evidence supplied by user: ')}{value.verification}</p>}
    <small>{t('来源和依据未经系统核验或抓取。','Coink has not fetched or verified this information.')}</small>
  </div>;
}
