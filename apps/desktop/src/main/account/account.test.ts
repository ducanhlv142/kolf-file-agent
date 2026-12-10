import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { generateKeyPairSync,randomUUID,sign } from "node:crypto";
import { mkdtempSync,rmSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AccountStore } from "./account-store";
import { verifyLicense,type LicenseClaims } from "./license";
const {privateKey,publicKey}=generateKeyPairSync("ed25519");
const pem=publicKey.export({type:"spki",format:"pem"}).toString();
let dir:string,file:string,store:AccountStore,now:number;
beforeEach(()=>{dir=mkdtempSync(join(tmpdir(),"kolf-account-"));file=join(dir,"account.json");now=1767225600;store=new AccountStore(file,pem,()=>now);});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));
function claims(patch:Partial<LicenseClaims>={}):LicenseClaims{return {version:1,issuer:"kolf",audience:"kolf-file-agent",licenseId:randomUUID(),accountId:randomUUID(),installationId:store.snapshot().installationId,issuedAt:now-1,expiresAt:now+3600,features:["team-sync"],...patch};}
function token(c:LicenseClaims):string{const bytes=Buffer.from(JSON.stringify(c));return bytes.toString("base64url")+"."+sign(null,bytes,privateKey).toString("base64url");}
describe("M16 account and offline entitlement",()=>{
  it("creates a stable anonymous local installation without cloud authentication",()=>{
    const initial=store.snapshot();expect(initial).toMatchObject({mode:"local",licenseStatus:"none",cloudAuthenticated:false,cloudAvailable:false});
    expect(new AccountStore(file,pem).snapshot().installationId).toBe(initial.installationId);
  });
  it("persists a display name without changing installation identity",()=>{
    const id=store.snapshot().installationId;store.updateDisplayName(" Kolf ");expect(new AccountStore(file,pem).snapshot()).toMatchObject({displayName:"Kolf",installationId:id});
    expect(()=>store.updateDisplayName(" ")).toThrow();expect(()=>store.updateDisplayName("x".repeat(81))).toThrow();
  });
  it("defaults to local-only without a trusted issuer",()=>{
    const offline=new AccountStore(file);expect(offline.snapshot().licenseStatus).toBe("issuer-unconfigured");expect(()=>offline.importLicense(token(claims()))).toThrow(/issuer/i);
  });
  it("verifies a signed entitlement offline without activating cloud",()=>{
    const c=claims(),result=store.importLicense(token(c));expect(result).toMatchObject({licenseStatus:"valid",license:{accountId:c.accountId,features:["team-sync"]},cloudAuthenticated:false,cloudAvailable:false});
    expect(new AccountStore(file,pem,()=>now).snapshot().licenseStatus).toBe("valid");
  });
  it("rejects tampered payloads and signatures",()=>{
    const t=token(claims()),[,sig]=t.split(".");const changed=Buffer.from(JSON.stringify(claims())).toString("base64url")+"."+sig;
    expect(()=>store.importLicense(changed)).toThrow(/signature/i);expect(store.snapshot().licenseStatus).toBe("none");
  });
  it("rejects another installation",()=>{expect(()=>store.importLicense(token(claims({installationId:randomUUID()})))).toThrow(/claims/i);});
  it("rejects future and expired licenses",()=>{
    expect(()=>store.importLicense(token(claims({issuedAt:now+1})))).toThrow(/not yet/i);
    expect(()=>store.importLicense(token(claims({issuedAt:now-10,expiresAt:now})))).toThrow(/expired/i);
  });
  it("expires offline on subsequent reads but retains local profile",()=>{
    store.importLicense(token(claims()));now+=3600;expect(store.snapshot()).toMatchObject({licenseStatus:"expired",mode:"local",license:null});
  });
  it("clears entitlement without deleting local profile",()=>{
    store.importLicense(token(claims()));const id=store.snapshot().installationId;expect(store.clearLicense()).toMatchObject({licenseStatus:"none",installationId:id});
  });
  it("rejects unknown features, excessive duration and foreign audience",()=>{
    expect(()=>store.importLicense(token(claims({features:["admin" as never]})))).toThrow(/claims/i);
    expect(()=>store.importLicense(token(claims({expiresAt:now+367*86400})))).toThrow(/claims/i);
    expect(()=>store.importLicense(token(claims({audience:"other" as never})))).toThrow(/claims/i);
  });
  it("rejects a different signing key",()=>{
    const other=generateKeyPairSync("ed25519").publicKey.export({type:"spki",format:"pem"}).toString();
    expect(()=>verifyLicense(token(claims()),other,store.snapshot().installationId,now)).toThrow(/signature/i);
  });
  it("fails closed on corrupt local state",()=>{writeFileSync(file,"{bad");expect(()=>new AccountStore(file,pem)).toThrow();});
});
