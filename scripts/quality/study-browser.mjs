// Only serves a standalone browser page. No market, user-data or model routes.
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
// Exercise the real seat loop and verification in Chrome with controlled replies.
// The isolated bundle has no provider, environment, budget ledger or network.
const offline={
  './model.ts':`export function reviewTurn(){throw Error('Unexpected provider request')}`,
  './model-governance.ts':`export const withModelRun=(_,run)=>run(),isModelGovernanceError=()=>false`,
  './study-models.ts':`export const inStudyRole=(_role,_id,_name,run)=>run(),studyModels=()=>[],supportsStudyEffort=()=>false`,
  'node:crypto':`export const randomUUID=()=>crypto.randomUUID()`
};
const bundle=await build({entryPoints:[fileURLToPath(new URL('./study-browser.ts',import.meta.url))],bundle:true,platform:'browser',write:false,target:'es2023',
  outdir:'checks',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'offline-study',setup(ctx){
    ctx.onResolve({filter:/./},a=>/[\\/]study-review\.ts$/.test(a.importer)&&Object.hasOwn(offline,a.path)?{path:a.path,namespace:'offline'}:undefined);
    ctx.onLoad({filter:/./,namespace:'offline'},a=>({contents:offline[a.path]}));
  }}]});
const html=`<!doctype html><html lang="zh"><meta charset="utf-8"><title>Coink · 浏览器离线检查</title>
<link rel="stylesheet" href="/checks.css"><style>*{box-sizing:border-box}body{font:15px/1.8 system-ui;background:#101218;color:#e4e7ee;max-width:1000px;margin:3vh auto;padding:0 18px}h1{font-size:23px}h2{font-size:17px}body>button,#preview nav button{padding:8px 14px;background:#d4deff;border:0;border-radius:6px;cursor:pointer}#preview{float:right;max-width:100%;margin:0 0 14px 12px}#preview nav{display:flex;gap:4px}#preview .chat-scroll{max-height:76vh;overflow:auto;scrollbar-width:thin}#preview header{align-items:center}.results>li{break-inside:avoid;font-size:13px}#preview output{display:block;color:#c3d1ff;font-size:12px}</style>
<h1>Coink · 市场研究核验</h1><p>离线固定样本 · 不连接交易所或模型 · 非真实研判</p>
<button>运行浏览器检查</button><h2>等待开始</h2><div id="preview"></div><ol class="results"></ol><script src="/checks.js"></script></html>`;
const server=createServer((req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; frame-ancestors 'none'");
  res.setHeader('Cache-Control','no-store');
  if(req.url==='/')res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(html);
  else if(req.url==='/checks.js')res.writeHead(200,{'Content-Type':'text/javascript;charset=utf-8'}).end(bundle.outputFiles.find(f=>f.path.endsWith('.js')).contents);
  else if(req.url==='/checks.css')res.writeHead(200,{'Content-Type':'text/css;charset=utf-8'}).end(bundle.outputFiles.find(f=>f.path.endsWith('.css')).contents);
  else res.writeHead(404).end();
});
server.listen(0,'127.0.0.1',()=>console.log(`Open http://127.0.0.1:${server.address().port}/`));
