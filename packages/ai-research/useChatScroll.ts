import { useLayoutEffect, useRef, useState } from 'react';

import { onStorageScopeChange } from '../../src/storage';
const positions = new Map<string,number>();
onStorageScopeChange(()=>positions.clear());
/** Follow new answers only while the reader stays near the end of this conversation. */
export function useChatScroll(contextKey:string,messageCount:number,busy:boolean,active:boolean,progress='',research=false) {
  const container=useRef<HTMLDivElement>(null),content=useRef<HTMLDivElement>(null);
  const follow=useRef(true),initialized=useRef(false);
  const readingTop=useRef(0),mountedBox=useRef<HTMLDivElement|null>(null);
  const lastUpdate=useRef<{messageCount:number;busy:boolean;progress:string}|null>(null);
  const [unread,setUnread]=useState(false);
  const reveal=(box:HTMLDivElement)=>{
    const card=content.current?.lastElementChild?.querySelector('.study-card');
    const top=card?box.scrollTop+card.getBoundingClientRect().top-box.getBoundingClientRect().top-6:box.scrollHeight;
    box.scrollTo({top,behavior:'instant'});readingTop.current=box.scrollTop;
  };
  const scrollToLatest=()=>{
    follow.current=true;setUnread(false);
    const box=container.current;if(box)reveal(box);
  };
  const onScroll=()=>{
    const box=container.current;if(!box||!active||!box.clientHeight)return;
    const movedUp=box.scrollTop<readingTop.current-1;
    readingTop.current=box.scrollTop;
    const gap=box.scrollHeight-box.scrollTop-box.clientHeight;
    follow.current=research?gap<4||follow.current&&!movedUp&&gap<32:gap<80;
    if(research&&!follow.current&&busy)setUnread(true);
    if(follow.current)setUnread(false);
  };
  useLayoutEffect(()=>{
    const top = positions.get(contextKey);
    follow.current=top===undefined;initialized.current=top!==undefined;readingTop.current=top??0;mountedBox.current=null;lastUpdate.current=null;setUnread(false);
    return () => {
      positions.delete(contextKey);
      if(research && !follow.current){
        positions.set(contextKey,readingTop.current);
        if(positions.size>80) positions.delete(positions.keys().next().value!);
      }
    };
  },[contextKey]);
  useLayoutEffect(()=>{
    const box=container.current;if(!box||!active)return;
    // React may detach the panel before this cleanup. A detached browser element
    // can report zero, so keep the last scroll event's offset in that case.
    return()=>{if(box.isConnected&&box.clientHeight)readingTop.current=box.scrollTop;};
  },[contextKey,active]);
  useLayoutEffect(()=>{
    const box=container.current;if(!box||!active){mountedBox.current=null;return;}
    const previous=lastUpdate.current;
    const updated=previous!==null&&(previous.messageCount!==messageCount||previous.busy!==busy||previous.progress!==progress);
    lastUpdate.current={messageCount,busy,progress};
    const remounted=mountedBox.current!==box;mountedBox.current=box;
    if(!messageCount&&!busy){box.scrollTo({top:0,behavior:'instant'});readingTop.current=0;follow.current=true;setUnread(false);initialized.current=true;return;}
    const selection=window.getSelection();
    if(research && selection && !selection.isCollapsed && content.current?.contains(selection.anchorNode)) follow.current=false;
    if(follow.current||!initialized.current)scrollToLatest();
    else{
      // The panel can unmount while this hook stays alive. Restore its last reading
      // position, and only announce unread content when the conversation changed.
      if(remounted)box.scrollTo({top:readingTop.current,behavior:'instant'});
      if(updated)setUnread(true);
    }
    initialized.current=true;
  },[contextKey,messageCount,busy,active,progress]);
  useLayoutEffect(()=>{
    if(!active||!content.current)return;
    const observer=new ResizeObserver(()=>{
      if(!container.current)return;
      if(research){
        const selection=window.getSelection();
        if(selection&&!selection.isCollapsed&&content.current?.contains(selection.anchorNode))follow.current=false;
        if(!follow.current){if(busy)setUnread(true);return;}
        if(!busy&&initialized.current&&content.current?.querySelector('details[open]'))return;
      }
      if(!follow.current)return;
      const box=container.current;
      // Opening evidence or a different tab is a reading action. Preserve the
      // reader's position; a newly delivered card is revealed by the effect above.
      if(!busy&&content.current?.lastElementChild?.querySelector('.study-card'))return;
      if(!messageCount&&!busy)box.scrollTop=0;else reveal(box);
    });
    observer.observe(content.current);if(container.current)observer.observe(container.current);return()=>observer.disconnect();
  },[active,messageCount,busy,research]);
  return {container,content,onScroll,unread,scrollToLatest};
}
