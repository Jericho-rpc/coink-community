import { ThinkingOrb } from 'thinking-orbs';
import { useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useText } from '../language';
import './Thinking.css';

export default function Thinking() {
  const t = useText();
  const reduced = useReducedMotion();
  const [hidden, setHidden] = useState(document.hidden);
  useEffect(() => {
    const changed = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', changed);
    return () => document.removeEventListener('visibilitychange', changed);
  }, []);
  return <span className="ck-thinking" role="status">
    <ThinkingOrb aria-hidden="true" state="composing" size={20} style={{width:'1em',height:'1em'}} paused={hidden || !!reduced}/>
    <span>{t('思考中', 'Thinking')}<span aria-hidden="true">....</span></span>
  </span>;
}
