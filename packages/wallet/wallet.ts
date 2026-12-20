import {check402,usdc,facilitator,permit2,proxy402,type Quote402} from '../../shared/data-market';
import {accountSessionVersion} from '../../src/storage';
export type Provider={request:(req:{method:string;params?:unknown[]})=>Promise<unknown>};
export type WalletSession={address:`0x${string}`;provider:()=>Promise<Provider>};
export async function sign(provider:Provider,address:`0x${string}`,q:Quote402){
 const rev=accountSessionVersion();const r=q.requirements;
 if(!q.enabled||!check402(r)||q.expires<=Date.now())throw Error('报价已失效 / Expired quote');
 const {ExactEvmScheme}=await import('@x402/evm/exact/client');
 const {createWalletClient,createPublicClient,custom}=await import('viem');
 const client=createWalletClient({transport:custom(provider,{retryCount:0}),account:address});
 const rpc=createPublicClient({transport:custom(provider,{retryCount:0})});
 const same=(a:unknown,b:string)=>String(a).toLowerCase()===b.toLowerCase();
 const deadline=(n:unknown)=>Number.isSafeInteger(Number(n))&&Number(n)*1000<=q.expires&&Number(n)*1000>Date.now();
 let permitDeadline='';
 const signer:ConstructorParameters<typeof ExactEvmScheme>[0]={address,readContract:args=>rpc.readContract(args),async signTypedData(input){
  const {primaryType,domain,message:m}=input;
  const accounts=await provider.request({method:'eth_accounts'});
  if(!Array.isArray(accounts)||!same(accounts[0],address)||await provider.request({method:'eth_chainId'})!=='0x2105'||Number(domain.chainId)!==8453||rev!==accountSessionVersion()||q.expires<=Date.now())throw Error('授权内容变化 / Authorization changed');
  const coin=domain.name==='USD Coin'&&String(domain.version)==='2'&&same(domain.verifyingContract,usdc);
  let valid=false;
  if(r.scheme==='exact'){
   valid=coin&&primaryType==='TransferWithAuthorization'&&same(m.from,address)&&same(m.to,r.payTo)&&String(m.value)===r.amount&&deadline(m.validBefore);
  }else if(primaryType==='PermitWitnessTransferFrom'){
   const token=m.permitted as Record<string,unknown>,w=m.witness as Record<string,unknown>;
   valid=domain.name==='Permit2'&&same(domain.verifyingContract,permit2)&&same(m.spender,proxy402)&&same(token.token,usdc)&&String(token.amount)===r.amount&&same(w.to,r.payTo)&&same(w.facilitator,facilitator)&&String(w.validAfter)==='0'&&deadline(m.deadline);
   permitDeadline=String(m.deadline);
  }else if(primaryType==='Permit'&&q.sponsor){
   valid=coin&&same(m.owner,address)&&same(m.spender,permit2)&&String(m.value)===r.amount&&deadline(m.deadline)&&String(m.deadline)===permitDeadline;
  }
  if(!valid)throw Error('签名范围无效 / Invalid authorization');
  return client.signTypedData(input as Parameters<typeof client.signTypedData>[0]);
 }};
 const remaining=Math.floor((q.expires-Date.now())/1000)-2;
 if(remaining<10)throw Error('请重新获取报价 / Refresh quote');
 const limits={...r,maxTimeoutSeconds:Math.min(remaining,r.maxTimeoutSeconds)};
 const signed=r.scheme==='exact'?await new ExactEvmScheme(signer).createPaymentPayload(2,limits):
   await new (await import('@x402/evm/upto/client')).UptoEvmScheme(signer).createPaymentPayload(2,limits,q.sponsor?{extensions:{eip2612GasSponsoring:{info:{version:'1'}}}}:undefined);
 if(rev!==accountSessionVersion()||Date.now()>=q.expires||await provider.request({method:'eth_chainId'})!=='0x2105')throw Error('授权过期 / Expired');
 const accounts=await provider.request({method:'eth_accounts'});
 if(!Array.isArray(accounts)||!same(accounts[0],address)||rev!==accountSessionVersion())throw Error('账户变化 / Account changed');
 return {id:q.id,...signed.payload,extensions:signed.extensions};
}
