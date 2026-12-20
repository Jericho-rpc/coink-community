// Run only in the local installation. Never replace an existing encryption key.
import {existsSync,readFileSync,appendFileSync,lstatSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
const file=resolve('.env');
if(existsSync(file)&&!lstatSync(file).isFile())throw Error('Expected a regular .env');
const text=existsSync(file)?readFileSync(file,'utf8'):'';
const env={...parseEnv(text),...process.env};
const db=resolve(env.DATA_DIR||'data','news.sqlite');
if(env.COINK_DATA_ENCRYPTION_KEY||parseEnv(text).COINK_DATA_ENCRYPTION_KEY)throw Error('已配置密钥，未更改。Existing key was not changed.');
if(existsSync(db)){
  const d=new DatabaseSync(db,{readOnly:true});
  try{if(d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='coink_source_keys'").get() && d.prepare('SELECT 1 FROM coink_source_keys LIMIT 1').get())throw Error('已有加密数据，请恢复原 .env。Restore the original key.');}finally{d.close()}
}
appendFileSync(file,'\nCOINK_DATA_ENCRYPTION_KEY='+randomBytes(48).toString('base64url')+'\n',{mode:0o600,flush:true});
console.log('已配置。请单独备份 .env 并重启。Back up .env separately and restart.');
