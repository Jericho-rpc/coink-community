// Keep the original controls (and their listeners). Only the trigger is a movable layout tile.
export function installDeckMenus(bar: HTMLElement, decks: HTMLElement[], zh:boolean, choose:(tf:string)=>void) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const periods=document.createElement('div');periods.className='ck-periods';
  const summaries = new Map<string, HTMLElement>();
  let active: {button: HTMLButtonElement; deck: HTMLElement} | undefined;
  function close() {
    if (!active) return;
    active.button.setAttribute('aria-expanded', 'false');
    active.deck.classList.remove('ck-open');
    active = undefined;
  }
  function position() {
    if (!active) return;
    const {button, deck} = active;
    const r = button.getBoundingClientRect();
    const left = Math.max(6, Math.min(r.left, innerWidth - deck.offsetWidth - 6));
    const below = r.bottom + 5;
    const top = below + deck.offsetHeight > innerHeight - 6 && r.top > innerHeight - r.bottom
      ? Math.max(6, r.top - deck.offsetHeight - 5) : below;
    deck.style.left = `${left}px`;
    deck.style.top = `${top}px`;
  }
  bar.classList.add('ck-menus');
  for (const deck of decks) {
    const id = deck.dataset.deck!;
    if(id==='tools'){deck.hidden=true;continue;}
    delete deck.dataset.deck;
    deck.id = 'ck-menu-' + id;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.deck = id;
    button.className = 'ck-trigger';
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', deck.id);
    const name = document.createElement('span');
    name.textContent = deck.querySelector('legend')!.textContent;
    button.append(name);
    if (['market', 'time', 'heat'].includes(id)) {
      const value = document.createElement('b');
      button.append(value);
      summaries.set(id, value);
    }
    if(id==='time'){
      button.setAttribute('aria-label',zh?'更多周期':'More intervals');
      const seg=deck.querySelector<HTMLElement>('.seg')!;
      const source=new Map(Array.from(seg.querySelectorAll('button:not(.chart-type)'),b=>[b.textContent!,b]));
      const choices=document.createElement('div');choices.className='ck-options';
      const make=(tf:string)=>{
        const b=document.createElement('button');b.type='button';b.dataset.tf=tf;
        b.textContent=tf?tf.replace(/[hdw]/,x=>x.toUpperCase()):zh?'分时':'Line';
        if(tf&&!source.has(tf)){
          b.disabled=true;
          b.title=tf==='30s'?(zh?'缺少完整的逐笔或秒级数据':'Tick history required'):(zh?'日历周期尚未完成回放校验':'Calendar replay not verified');
        }
        b.onclick=()=>{choose(tf);close()};return b;
      };
      for(const tf of ['','30s','1m','3m','5m','15m','30m','1h','2h','4h'])periods.append(make(tf));
      for(const [label,...ids] of [[zh?'秒':'Seconds','30s'],[zh?'分钟':'Minutes','1m','3m','5m','15m','30m'],[zh?'小时':'Hours','1h','2h','4h','6h','8h','12h'],[zh?'日及以上':'Days and longer','1d','3d','1w','1M']]){
        const h=document.createElement('small');h.textContent=label!;choices.append(h,...ids.map(make));
      }
      seg.before(choices);deck.before(periods);
    }
    deck.before(button);
    const open = () => {
      close();
      active = {button, deck};
      deck.classList.add('ck-open');
      button.setAttribute('aria-expanded', 'true');
      position();
    };
    button.onclick = () => active?.button === button ? close() : open();
    button.onkeydown = e => {
      if (e.key !== 'ArrowDown') return;
      e.preventDefault(); open();
      deck.querySelector<HTMLElement>('button:enabled,select:enabled')?.focus();
    };
    if (id === 'time') deck.addEventListener('click', e => {
      const choice = (e.target as Element).closest('button');
      if (choice?.classList.contains('on') && choice.textContent?.trim()) close();
    });
    if (id === 'market') deck.addEventListener('change', e => {
      if ((e.target as Element).matches('select.market')) close();
    });
    if (id === 'tools') deck.querySelector('.bar-collapse')?.addEventListener('click', close, {signal});
  }
  const outside = (e: Event) => {
    if (active && !active.button.contains(e.target as Node) && !active.deck.contains(e.target as Node)) close();
  };
  document.addEventListener('pointerdown', outside, {capture:true, signal});
  document.addEventListener('focusin', outside, {signal});
  document.addEventListener('keydown', e => {
    if (!active || e.key !== 'Escape' || e.defaultPrevented) return;
    const {button} = active; close(); button.focus();
  }, {signal});
  window.addEventListener('resize', position, {signal});
  window.addEventListener('blur', close, {signal});
  // The site header lives outside the map. A click on non-focusable content need not blur the frame.
  if (parent !== window) {
    try { parent.document.addEventListener('pointerdown', close, {capture:true, signal}); } catch { /* remote embed */ }
  }
  function dispose() { close(); lifetime.abort(); bar.classList.remove('ck-menus'); }
  window.addEventListener('pagehide', e => { if (!e.persisted) dispose(); }, {signal});
  return {dispose, update(id: string, value: string,line=false) {
    if(id==='time')for(const b of bar.querySelectorAll<HTMLElement>('[data-tf]')){
      const on=b.dataset.tf===(line?'':value);
      if(b.getAttribute('aria-pressed')!==String(on))b.setAttribute('aria-pressed',String(on));
    }
    const node = summaries.get(id);
    if (node && node.textContent !== value) node.textContent = value;
  }};
}
