import {createRequire} from 'node:module';
const [major,minor]=process.versions.node.split('.').map(Number);
if(major<24||major===24&&minor<14){
  console.error('CoinK 需要 Node.js 24.14+，当前 '+process.version+'。请安装新版 LTS 后重新打开终端。');
  process.exit(1);
}
const require=createRequire(import.meta.url);
try{require('node:sqlite')}catch{console.error('缺少内置 SQLite，请安装官方 Node.js 24.14+。');process.exit(1)}
if(!process.argv.includes('--install')){
  try{require.resolve('tsx');require.resolve('express')}catch{console.error('请在项目根目录执行 npm ci。');process.exit(1)}
}
