import {randomUUID} from 'node:crypto';
import type {LocalNotification} from '../shared/runtime.ts';
import type {Store} from './store.ts';

// The caller saves this alongside the state change that produced the notification.
export function addNotification(store:Store,notification:Omit<LocalNotification,'id'|'createdAt'|'read'>){
 const item={...notification,id:randomUUID(),createdAt:Math.floor(Date.now()/1000),read:false};
 store.data.notifications.unshift(item);store.data.notifications.length=Math.min(store.data.notifications.length,2000);
 return item;
}
