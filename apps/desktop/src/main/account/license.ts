import { createPublicKey, verify } from "node:crypto";
export type PaidFeature="team-sync"|"managed-account";
export interface LicenseClaims {version:1;issuer:"kolf";audience:"kolf-file-agent";licenseId:string;accountId:string;installationId:string;issuedAt:number;expiresAt:number;features:PaidFeature[];}
export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const allowed=new Set<PaidFeature>(["team-sync","managed-account"]);
const MAX_DURATION=366*86400;
function decode(s:string):Buffer{
  if(!/^[A-Za-z0-9_-]+$/.test(s))throw new Error("Invalid license encoding");
  const bytes=Buffer.from(s,"base64url");if(bytes.toString("base64url")!==s)throw new Error("Noncanonical license encoding");return bytes;
}
export function verifyLicense(token:string,publicKey:string,installationId:string,nowSeconds=Math.floor(Date.now()/1000)):LicenseClaims{
  if(typeof token!=="string"||token.length>8192||!UUID.test(installationId)||!Number.isSafeInteger(nowSeconds))throw new Error("Invalid license input");
  const parts=token.split(".");if(parts.length!==2)throw new Error("Invalid license format");
  const payload=decode(parts[0]!),sig=decode(parts[1]!);
  const key=createPublicKey(publicKey);
  if(key.asymmetricKeyType!=="ed25519"||sig.length!==64||!verify(null,payload,key,sig))throw new Error("Invalid license signature");
  const c=JSON.parse(payload.toString("utf8")) as Partial<LicenseClaims>;
  if(!c||c.version!==1||c.issuer!=="kolf"||c.audience!=="kolf-file-agent"||
    typeof c.licenseId!=="string"||!UUID.test(c.licenseId)||typeof c.accountId!=="string"||!UUID.test(c.accountId)||
    c.installationId!==installationId||typeof c.issuedAt!=="number"||!Number.isSafeInteger(c.issuedAt)||c.issuedAt<0||
    typeof c.expiresAt!=="number"||!Number.isSafeInteger(c.expiresAt)||c.expiresAt<=c.issuedAt||c.expiresAt-c.issuedAt>MAX_DURATION||
    !Array.isArray(c.features)||c.features.length>allowed.size||!c.features.every(f=>allowed.has(f))||new Set(c.features).size!==c.features.length)
    throw new Error("Invalid license claims");
  if(c.issuedAt>nowSeconds)throw new Error("License not yet valid");
  if(c.expiresAt<=nowSeconds)throw new Error("License expired");
  return {version:1,issuer:"kolf",audience:"kolf-file-agent",licenseId:c.licenseId,accountId:c.accountId,installationId,issuedAt:c.issuedAt,expiresAt:c.expiresAt,features:[...c.features]};
}
