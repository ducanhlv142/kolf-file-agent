import type { ProjectDraft, ProjectTemplate } from "../../shared/contracts";
const templates: Record<ProjectTemplate, readonly string[]> = {
  general: ["01_Administration","02_Technical","03_Financial","04_Contracts","05_Reports","99_Archive"],
  engineering: ["01_Project_Documents","02_Technical/Drawings","02_Technical/Datasheets","03_Contracts","04_Testing/FAT","04_Testing/SAT","05_Reports","99_Archive"],
  software: ["01_Planning","02_Architecture","03_Documentation","04_Testing","05_Releases","99_Archive"]
};
export function templateFolders(template: ProjectTemplate): string[] { return [...templates[template]]; }
export function identity(value: string): string { return value.normalize("NFKC").trim().toLocaleLowerCase("en-US").replace(/\s+/g," "); }
function text(value: unknown,max:number,required=false): string {
  if(typeof value!=="string"||value.length>max||Array.from(value).some(c=>c.charCodeAt(0)<32&&c!=="\n"&&c!=="\t"))throw new Error("Invalid project text");
  const result=value.normalize("NFC").trim();
  if(required&&!result)throw new Error("Required project field");
  return result;
}
export function segment(value: unknown):string {
  const name=text(value,100,true);
  if(name==="."||name===".."||/[<>:"/\\|?*]/.test(name)||/[. ]$/.test(name)||
    Array.from(name).some(c=>c.charCodeAt(0)<32)||
    /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)(\.|$)/i.test(name))throw new Error("Invalid Windows folder segment");
  return name;
}
function terms(value: unknown,max:number):string[] {
  if(!Array.isArray(value)||value.length>max)throw new Error("Too many project terms");
  const map=new Map<string,string>();
  for(const item of value){const term=text(item,120,true);if(/[\r\n\t]/.test(term))throw new Error("Invalid term");map.set(identity(term),term);}
  return [...map.values()];
}
export function folders(value: unknown):string[] {
  if(!Array.isArray(value)||value.length>100)throw new Error("Invalid folder template");
  const seen=new Set<string>(),result:string[]=[];
  for(const item of value){
    if(typeof item!=="string"||item.length>240)throw new Error("Invalid folder path");
    const parts=item.split("/");if(parts.length>6)throw new Error("Folder depth limit");
    const normalized=parts.map(segment).join("/");
    const key=identity(normalized);if(seen.has(key))throw new Error("Duplicate folder");
    seen.add(key);result.push(normalized);
  }
  return result;
}
export function validateDraft(input:unknown):ProjectDraft {
  if(!input||typeof input!=="object")throw new Error("Invalid project");
  const d=input as Partial<ProjectDraft>;
  const name=text(d.name,120,true);if(/[\r\n\t]/.test(name))throw new Error("Invalid project name");
  if(typeof d.rootId!=="string"||!d.rootId||d.rootId.length>100)throw new Error("Invalid workspace");
  return {name,rootId:d.rootId,folderName:segment(d.folderName),description:text(d.description,2000),
    aliases:terms(d.aliases,40).filter(a=>identity(a)!==identity(name)),keywords:terms(d.keywords,60),folders:folders(d.folders)};
}
