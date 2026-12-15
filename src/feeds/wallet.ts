import {check402,usdc,type Quote402} from '../../shared/data-market';
import {accountSessionVersion} from '../storage';
export type Provider={request:(req:{method:string;params?:unknown[]})=>Promise<unknown>};
export type Wallet={name:string;provider:Provider};
export async function connect(provider:Provider){
 const accounts=await provider.request({method:'eth_requestAccounts'});
 const address=Array.isArray(accounts)?accounts[0]:null;
 if(typeof address!=='string'||!/^0x[0-9a-f]{40}$/i.test(address))throw Error('Wallet unavailable');
 if(await provider.request({method:'eth_chainId'})!=='0x2105')throw Error('请在钱包中切换至 Base 主网 / Switch to Base');
 const balance=await provider.request({method:'eth_call',params:[{to:usdc,data:'0x70a08231'+address.slice(2).padStart(64,'0')},'latest']});
 return {address:address as `0x${string}`,balance:Number(BigInt(String(balance)))/1e6};
}
export async function sign(provider:Provider,address:`0x${string}`,q:Quote402){
 const rev=accountSessionVersion();const r=q.requirements;
 if(!q.enabled||!check402(r)||q.expires<=Date.now())throw Error('报价已失效 / Expired quote');
 const {ExactEvmScheme}=await import('@x402/evm/exact/client');
 const {createWalletClient,custom}=await import('viem');
 const client=createWalletClient({transport:custom(provider,{retryCount:0}),account:address});
 const signer=new ExactEvmScheme({address,async signTypedData(input){
  const {primaryType,domain,message:m}=input;
  if(domain.name!=='USD Coin'||String(domain.version)!=='2'||String(m.from).toLowerCase()!==address.toLowerCase()||!Number.isSafeInteger(Number(m.validBefore))||Number(m.validBefore)*1000>q.expires||Number(m.validBefore)*1000<=Date.now())throw Error('签名范围无效 / Invalid authorization');
  const accounts=await provider.request({method:'eth_accounts'});
  if(!Array.isArray(accounts)||accounts[0]!==address||await provider.request({method:'eth_chainId'})!=='0x2105'||primaryType!=='TransferWithAuthorization'||Number(domain.chainId)!==8453||String(domain.verifyingContract).toLowerCase()!==usdc||String(m.to).toLowerCase()!==r.payTo.toLowerCase()||String(m.value)!==r.amount||rev!==accountSessionVersion()||q.expires<=Date.now())throw Error('授权内容变化 / Authorization changed');
  return client.signTypedData(input as Parameters<typeof client.signTypedData>[0]);
 }});
 const remaining=Math.floor((q.expires-Date.now())/1000)-2;
 if(remaining<10)throw Error('请重新获取报价 / Refresh quote');
 const signed=await signer.createPaymentPayload(2,{...r,maxTimeoutSeconds:Math.min(remaining,r.maxTimeoutSeconds)});
 if(rev!==accountSessionVersion()||Date.now()>=q.expires)throw Error('授权过期 / Expired');
 return {id:q.id,signature:signed.payload.signature,authorization:signed.payload.authorization};
}
