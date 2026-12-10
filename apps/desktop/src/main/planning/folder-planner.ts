import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { DocumentCategory, DocumentClassification, FolderPlan, IntakeJob, ProjectView, RootView } from "../../shared/contracts";
import { folders, segment } from "../projects/project-policy";
import { inspectDirectory, isWithin } from "../runtime/root-policy";

const routes:Record<DocumentCategory,{fallback:string;terms:string[]}>={
  contract:{fallback:"Contracts",terms:["contracts","contract","hop dong"]},
  report:{fallback:"Reports",terms:["reports","report","bao cao"]},
  drawing:{fallback:"Technical/Drawings",terms:["drawings","drawing","ban ve"]},
  invoice:{fallback:"Financial/Invoices",terms:["invoices","invoice","hoa don","financial","finance","tai chinh"]},
  meeting_minutes:{fallback:"Administration/Meeting_Minutes",terms:["meeting minutes","minutes","bien ban hop","administration","hanh chinh"]},
  technical_specification:{fallback:"Technical/Specifications",terms:["specifications","specification","thong so ky thuat","yeu cau ky thuat","technical","ky thuat"]},
  correspondence:{fallback:"Correspondence",terms:["correspondence","thu tu","cong van","administration","hanh chinh"]},
  presentation:{fallback:"Presentations",terms:["presentations","presentation","thuyet trinh"]},
  spreadsheet:{fallback:"Spreadsheets",terms:["spreadsheets","spreadsheet","bang tinh"]},
  source_code:{fallback:"Source_Code",terms:["source code","code","ma nguon"]},
  manual:{fallback:"Technical/Manuals",terms:["manuals","manual","huong dan","documentation","tai lieu"]},
  other:{fallback:"Review",terms:["review","can xem xet"]},
  unknown:{fallback:"Review",terms:["review","can xem xet"]}
};
function key(s:string):string{
  return s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replaceAll("đ","d").replace(/^\d+[ _.-]+/,"").replace(/[_-]+/g," ").trim();
}
export function chooseFolder(category:DocumentCategory,configured:string[]):{folder:string;reason:"template"|"category-default"}{
  const route=routes[category];if(!route)throw new Error("Invalid document category");
  const valid=folders(configured);
  for(const term of route.terms){
    const matches=valid.filter(p=>key(p.split("/").at(-1)!)===term&&!p.split("/").some(s=>["archive","luu tru"].includes(key(s))));
    if(matches.length===1){
      const parent=matches[0]!,leaf=route.fallback.split("/").at(-1)!;
      const generic=["technical","ky thuat","financial","finance","tai chinh","administration","hanh chinh"].includes(term);
      if(generic&&parent.split("/").length<6&&parent.length+leaf.length+1<=240)
        return {folder:folders([parent+"/"+leaf])[0]!,reason:"category-default"};
      return {folder:parent,reason:"template"};
    }
    if(matches.length>1)break;
    // A configured parent can be implicit, e.g. Technical/Drawings.
    const parents=[...new Set(valid.flatMap(p=>p.split("/").map((_,i,a)=>a.slice(0,i+1).join("/"))))].filter(p=>key(p.split("/").at(-1)!)===term&&!p.split("/").some(s=>["archive","luu tru"].includes(key(s))));
    if(parents.length===1){
      const leaf=route.fallback.split("/").at(-1)!;
      const parent=parents[0]!;
      if(key(leaf)!==term&&parent.split("/").length<6&&parent.length+leaf.length+1<=240)return {folder:folders([parent+"/"+leaf])[0]!,reason:"category-default"};
      return {folder:parent,reason:"template"};
    }
  }
  return {folder:folders([route.fallback])[0]!,reason:"category-default"};
}
function exactSegment(value:string):string{
  if(segment(value)!==value)throw new Error("Noncanonical folder segment");
  return value;
}
function fileName(value:string):string{
  if(typeof value!=="string"||!value||value.length>255||value.trim()!==value||value==="."||value===".."||
    /[<>:"/\\|?*]/.test(value)||/[. ]$/.test(value)||Array.from(value).some(c=>c.charCodeAt(0)<32)||
    /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)(\.|$)/i.test(value))
    throw new Error("Unsafe destination filename");
  return value;
}
function stat(path:string){
  try{return lstatSync(path);}catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")return null;throw error;}
}
function samePath(a:string,b:string):boolean{return process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;}
export function buildFolderPlan(job:IntakeJob,classification:DocumentClassification,project:ProjectView,root:RootView,selectedFolder?:string):FolderPlan{
  if(job.state!=="queued"||job.fingerprint?.state!=="hashed"||classification.jobId!==job.id||classification.rootId!==job.rootId||
    classification.sourceSha256!==job.fingerprint.sha256)throw new Error("Classification is stale or unavailable");
  if(project.archived||!project.workspaceAvailable||root.role!=="workspace"||!root.available||root.id!==project.rootId||
    !project.workspacePath||!samePath(project.workspacePath,root.path))throw new Error("Workspace or project unavailable");
  inspectDirectory(root.path);
  const choice=selectedFolder===undefined?chooseFolder(classification.documentType,project.folders):(()=>{
    if(!folders(project.folders).includes(selectedFolder))throw new Error("Choose a registered project folder");
    return {folder:selectedFolder,reason:"template" as const};
  })();
  const parts=[exactSegment(project.folderName),...choice.folder.split("/").map(exactSegment)];
  const name=fileName(job.name);
  const relativeDestination=[...parts,name].join("/");
  const steps:FolderPlan["folders"]=[];
  const warnings:string[]=[];
  let missing=false,blocked=false;
  if(selectedFolder!==undefined)warnings.push("manual-folder-selection");
  if(classification.confidence<80)warnings.push("low-classification-confidence");
  if(!classification.evidence.length)warnings.push("no-classification-evidence");
  if(classification.warnings.length)warnings.push("classification-has-warnings");
  if(!classification.projectCandidates.some(p=>p.projectId===project.id))warnings.push("manual-project-selection");
  if(classification.projectCandidates.length>1)warnings.push("multiple-project-candidates");
  if(choice.reason==="category-default")warnings.push("new-folder-proposal");
  if(classification.documentType==="unknown"||classification.documentType==="other")warnings.push("unknown-document-category");
  let absolute=root.path;
  for(let i=0;i<parts.length;i++){
    absolute=join(absolute,parts[i]!);
    if(!isWithin(root.path,absolute))throw new Error("Destination escapes workspace");
    const relativePath=parts.slice(0,i+1).join("/");
    if(blocked){steps.push({relativePath,state:"blocked"});continue;}
    if(missing){steps.push({relativePath,state:"would-create"});continue;}
    const entry=stat(absolute);
    if(!entry){missing=true;steps.push({relativePath,state:"would-create"});continue;}
    if(entry.isSymbolicLink()||!entry.isDirectory()||!samePath(realpathSync.native(absolute),absolute)){
      blocked=true;warnings.push("unsafe-or-occupied-folder");steps.push({relativePath,state:"blocked"});continue;
    }
    steps.push({relativePath,state:"exists"});
  }
  const target=join(absolute,name);
  if(!isWithin(root.path,target))throw new Error("Destination escapes workspace");
  if(process.platform==="win32"&&target.length>=260){blocked=true;warnings.push("windows-path-too-long");}
  if(!blocked&&!missing&&stat(target)){blocked=true;warnings.push("destination-already-exists");}
  return {id:randomUUID(),createdAt:new Date().toISOString(),jobId:job.id,sourceRootId:job.rootId,sourceSha256:job.fingerprint.sha256,
    sourceSignature:job.signature,classificationAt:classification.classifiedAt,projectId:project.id,projectName:project.name,
    projectRevision:project.revision,workspaceRootId:root.id,relativeDestination,folders:steps,folderReason:choice.reason,
    status:blocked?"blocked":"review-required",warnings,mode:"dry-run"};
}
