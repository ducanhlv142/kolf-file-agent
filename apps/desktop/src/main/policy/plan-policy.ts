import type { DocumentClassification, FolderPlan, IntakeJob, ParsedDocument, PlanPolicyDecision, ProjectView } from "../../shared/contracts";
import { matchProjects } from "../search/project-matcher";

export const POLICY_VERSION="m12-v1";
const AUTO_THRESHOLD=95, REVIEW_THRESHOLD=75, MATCH_THRESHOLD=90, MATCH_GAP=20;
const lowRisk=new Set(["report","presentation","manual","spreadsheet"]);
const blockedWarnings=new Set(["unsafe-or-occupied-folder","destination-already-exists","windows-path-too-long"]);
function score(n:number):boolean{return Number.isInteger(n)&&n>=0&&n<=100;}
function normalize(s:string):string{
  return " "+s.normalize("NFKD").toLowerCase().replaceAll("đ","d").replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/g," ")+" ";
}
function explicitProjectMatch(job:IntakeJob,document:ParsedDocument,project:ProjectView):boolean{
  const filename=normalize(job.name),body=normalize(document.text.slice(0,12000));
  return [project.name,...project.aliases].some(term=>{
    const normalized=normalize(term);
    return normalized.trim().length>=3&&filename.includes(normalized)&&body.includes(normalized);
  });
}
export function evaluatePlanPolicy(plan:FolderPlan,job:IntakeJob,classification:DocumentClassification,document:ParsedDocument,project:ProjectView,projects:readonly ProjectView[],duplicateCount:number):PlanPolicyDecision{
  const blocked:string[]=[],hold:string[]=[],review:string[]=[];
  const candidate=classification.projectCandidates.find(p=>p.projectId===project.id);
  const matches=matchProjects(job.name,document,projects);
  const match=matches.find(p=>p.projectId===project.id);
  const competing=Math.max(0,...matches.filter(p=>p.projectId!==project.id).map(p=>p.score));
  const independentScore=match?.score??0;
  const projectConfidence=candidate?.confidence??null;
  const effectiveConfidence=score(classification.confidence)&&projectConfidence!==null&&score(projectConfidence)
    ?Math.min(classification.confidence,projectConfidence):0;
  const result=(disposition:PlanPolicyDecision["disposition"],reasons:string[]):PlanPolicyDecision=>({
    policyVersion:POLICY_VERSION,disposition,reasons:[...new Set(reasons)],effectiveConfidence,documentConfidence:classification.confidence,
    projectConfidence,independentScore,competingScore:competing,duplicateCount,
    executionAllowed:false,approvalRequired:disposition==="review-required"||disposition==="auto-candidate",calibrated:false
  });
  if(plan.mode!=="dry-run"||plan.status!=="review-required"&&plan.status!=="blocked")blocked.push("invalid-plan-mode");
  if(plan.status==="blocked"||plan.folders.some(f=>f.state==="blocked")||plan.warnings.some(w=>blockedWarnings.has(w)))blocked.push("unsafe-destination");
  if(job.state!=="queued"||job.fingerprint?.state!=="hashed"||job.rootId!==plan.sourceRootId||
    job.id!==plan.jobId||job.signature!==plan.sourceSignature||job.fingerprint.sha256!==plan.sourceSha256||
    classification.jobId!==job.id||classification.rootId!==job.rootId||classification.sourceSha256!==plan.sourceSha256||
    classification.classifiedAt!==plan.classificationAt)blocked.push("stale-source-or-classification");
  if(project.archived||!project.workspaceAvailable||!projects.some(p=>p.id===project.id&&p.revision===project.revision&&!p.archived&&p.workspaceAvailable)||
    project.id!==plan.projectId||project.rootId!==plan.workspaceRootId||project.revision!==plan.projectRevision||
    plan.sourceRootId===plan.workspaceRootId)blocked.push("stale-or-unavailable-project");
  const parts=plan.relativeDestination.split("/");
  if(parts.length<3||parts[0]!==project.folderName||parts.at(-1)!==job.name||
    parts.some(p=>!p||p==="."||p===".."||/[<>:"\\|?*]/.test(p)||/[. ]$/.test(p)||Array.from(p).some(c=>c.charCodeAt(0)<32))||
    plan.folders.length!==parts.length-1||plan.folders.some((f,i)=>f.relativePath!==parts.slice(0,i+1).join("/")||
      !["exists","would-create","blocked"].includes(f.state)))blocked.push("invalid-plan-path");
  if(!score(classification.confidence)||classification.projectCandidates.some(p=>!score(p.confidence))||
    !Number.isSafeInteger(duplicateCount)||duplicateCount<0)blocked.push("invalid-policy-input");
  if(blocked.length)return result("blocked",blocked);

  const excerpt=document.text.slice(0,12000);
  const verified=(quote:string)=>typeof quote==="string"&&quote.trim().length>=8&&excerpt.includes(quote);
  if(document.state!=="ok"&&document.state!=="partial"||!excerpt.trim())hold.push("unreadable-source");
  if(!classification.evidence.some(e=>verified(e.quote)))hold.push("no-verified-evidence");
  if(classification.documentType==="unknown"||classification.documentType==="other")hold.push("unknown-category");
  if(classification.confidence<REVIEW_THRESHOLD||candidate&&candidate.confidence<REVIEW_THRESHOLD)hold.push("below-review-threshold");
  if(hold.length)return result("hold",hold);

  if(!candidate)review.push("manual-project-selection");
  if(effectiveConfidence<AUTO_THRESHOLD)review.push("below-auto-threshold");
  if(classification.projectCandidates.length!==1)review.push("ambiguous-project");
  if(!candidate?.evidence.some(verified))review.push("project-evidence-missing");
  if(independentScore<MATCH_THRESHOLD||independentScore-competing<MATCH_GAP||!explicitProjectMatch(job,document,project))
    review.push("independent-project-match-insufficient");
  if(document.state!=="ok"||document.warnings.length||classification.warnings.length||plan.warnings.length)review.push("source-or-plan-warnings");
  if(duplicateCount>0)review.push("duplicate-source");
  if(plan.folderReason!=="template"||plan.folders.some(f=>f.state!=="exists"))review.push("new-folder-required");
  if(!lowRisk.has(classification.documentType))review.push("sensitive-or-unlisted-category");
  if(review.length)return result("review-required",review);
  return result("auto-candidate",["high-confidence-corroborated","automation-locked-until-recovery-and-calibration"]);
}
