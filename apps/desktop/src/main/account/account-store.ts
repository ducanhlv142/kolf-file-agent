import { randomUUID } from "node:crypto";
import { closeSync,existsSync,fsyncSync,mkdirSync,openSync,readFileSync,renameSync,rmSync,statSync,writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { UUID,verifyLicense } from "./license";
import type { AccountSnapshot } from "../../shared/contracts";
interface LocalAccount {version:1;installationId:string;displayName:string;license:string|null;}
function name(value:unknown):string{
  if(typeof value!=="string"||value.length>80||[...value].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))throw new Error("Invalid local display name");
  const result=value.normalize("NFC").trim();if(!result||result.length>80)throw new Error("Display name is required");return result;
}
export class AccountStore{
  private state:LocalAccount;
  // The verifier key must be provided by a trusted distribution, never by renderer or license input.
  constructor(private readonly file:string,private readonly issuerKey:string|null=null,private readonly clock=()=>Math.floor(Date.now()/1000)){
    if(!existsSync(file)){this.state={version:1,installationId:randomUUID(),displayName:"Local user",license:null};this.persist(this.state);return;}
    if(statSync(file).size>16384)throw new Error("Local account file too large");
    const r=JSON.parse(readFileSync(file,"utf8")) as Partial<LocalAccount>;
    if(!r||r.version!==1||typeof r.installationId!=="string"||!UUID.test(r.installationId)||!(r.license===null||typeof r.license==="string"&&r.license.length<=8192))throw new Error("Invalid local account file");
    this.state={version:1,installationId:r.installationId,displayName:name(r.displayName),license:r.license};
  }
  private persist(next:LocalAccount):void{
    mkdirSync(dirname(this.file),{recursive:true});
    const temp=this.file+"."+randomUUID()+".tmp";
    try{const fd=openSync(temp,"wx",0o600);try{writeFileSync(fd,JSON.stringify(next));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,this.file);this.state=next;}
    finally{rmSync(temp,{force:true});}
  }
  snapshot():AccountSnapshot{
    const base:AccountSnapshot={mode:"local",installationId:this.state.installationId,displayName:this.state.displayName,issuerConfigured:this.issuerKey!==null,
      licenseStatus:this.issuerKey===null?"issuer-unconfigured":"none",license:null,cloudAuthenticated:false,cloudAvailable:false};
    if(!this.issuerKey||!this.state.license)return base;
    try{
      const claims=verifyLicense(this.state.license,this.issuerKey,this.state.installationId,this.clock());
      return {...base,licenseStatus:"valid",license:{licenseId:claims.licenseId,accountId:claims.accountId,expiresAt:new Date(claims.expiresAt*1000).toISOString(),features:claims.features}};
    }catch(e){return {...base,licenseStatus:e instanceof Error&&e.message==="License expired"?"expired":"invalid"};}
  }
  updateDisplayName(value:unknown):AccountSnapshot{this.persist({...this.state,displayName:name(value)});return this.snapshot();}
  importLicense(token:unknown):AccountSnapshot{
    if(!this.issuerKey)throw new Error("Trusted license issuer is not configured");
    if(typeof token!=="string")throw new Error("Invalid license input");
    verifyLicense(token,this.issuerKey,this.state.installationId,this.clock());
    this.persist({...this.state,license:token});return this.snapshot();
  }
  clearLicense():AccountSnapshot{this.persist({...this.state,license:null});return this.snapshot();}
}
