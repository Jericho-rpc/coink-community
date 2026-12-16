import type {ReactNode} from 'react';
export function AssistantMessage({role,meta,children}:{role:string;meta?:string;children:ReactNode}){
 return <article className={'chat-message '+role}>{meta&&role==='assistant'&&<small className="message-context">{meta}</small>}{children}</article>;
}
