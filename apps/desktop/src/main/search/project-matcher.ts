import type { ParsedDocument, ProjectView, ProjectCandidate } from "../../shared/contracts";

function normalize(value:string):string{
  return " "+value.normalize("NFKD").toLocaleLowerCase("vi-VN").replace(/đ/g,"d")
    .replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/g," ")+" ";
}
function has(haystack:string,needle:string):boolean{
  const key=normalize(needle);
  return key.length>2&&haystack.includes(key);
}
export function matchProjects(fileName:string,document:ParsedDocument,projects:readonly ProjectView[]):ProjectCandidate[]{
  const file=normalize(fileName),headings=normalize(document.headings.join(" ")),body=normalize(document.text.slice(0,12000));
  const matches:ProjectCandidate[]=[];
  for(const project of projects){
    if(project.archived||!project.workspaceAvailable)continue;
    let score=0;const reasons:string[]=[];
    const names=[project.name,...project.aliases];
    for(const name of names){
      if(has(file,name)){score=Math.max(score,100);reasons.push(name===project.name?"Tên dự án khớp tên tệp":"Bí danh khớp tên tệp");}
      else if(has(headings,name)){score=Math.max(score,90);reasons.push(name===project.name?"Tên dự án khớp tiêu đề":"Bí danh khớp tiêu đề");}
      else if(has(body,name)){score=Math.max(score,72);reasons.push(name===project.name?"Tên dự án xuất hiện trong nội dung":"Bí danh xuất hiện trong nội dung");}
    }
    if(has(file,project.folderName)){score=Math.max(score,60);reasons.push("Tên thư mục dự kiến khớp tên tệp");}
    let keywordScore=0;
    for(const keyword of project.keywords.slice(0,20)){
      if(has(file,keyword))keywordScore+=16;
      else if(has(headings,keyword))keywordScore+=10;
      else if(has(body,keyword))keywordScore+=4;
      if(keywordScore>=28)break;
    }
    if(keywordScore){score=Math.min(100,score+keywordScore);reasons.push("Khớp từ khóa dự án");}
    if(score>=16)matches.push({projectId:project.id,name:project.name,folderName:project.folderName,score:Math.min(100,score),reasons:[...new Set(reasons)].slice(0,3)});
  }
  return matches.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).slice(0,5);
}
