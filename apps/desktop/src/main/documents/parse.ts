import { extname } from "node:path";
import { SaxesParser } from "saxes";
import { fromBuffer, type Entry, type ZipFile } from "yauzl";
import type { DocumentFormat, ParsedDocument } from "../../shared/contracts";

export const PARSER_VERSION = 1;
export const MAX_TEXT = 32000;
export const MAX_DOCUMENT_BYTES = 24 * 1024 * 1024;
const MAX_XML = 8 * 1024 * 1024;
const MAX_TOTAL_XML = 32 * 1024 * 1024;
const MAX_ENTRIES = 2000;
const MAX_UNITS = 100;
const MAX_ROWS = 200;
const MAX_CELLS = 50;

export function formatFor(name: string): DocumentFormat {
  const ext = extname(name).toLowerCase().slice(1);
  if (ext === "md" || ext === "markdown") return "markdown";
  if (ext === "txt" || ext === "csv" || ext === "docx" || ext === "xlsx" || ext === "pptx" || ext === "pdf") return ext;
  if (["png","jpg","jpeg","tiff","tif","bmp","webp"].includes(ext)) return "image";
  return "unknown";
}
export function outcome(format: DocumentFormat, state: ParsedDocument["state"], warning: string): ParsedDocument {
  return {format,state,text:"",headings:[],units:[],warnings:[warning]};
}
class Builder {
  text = "";
  headings: string[] = [];
  units: ParsedDocument["units"] = [];
  warnings = new Set<string>();
  append(value: string) {
    if (value.length > MAX_TEXT - this.text.length) this.warnings.add("text-limit");
    this.text += value.slice(0,Math.max(0,MAX_TEXT-this.text.length));
  }
  heading(value: string) {
    if (value.trim() && this.headings.length < 100) this.headings.push(value.trim().slice(0,300));
  }
  unit(label: string, kind: ParsedDocument["units"][number]["kind"], action: () => void) {
    const start = this.text.length;
    action();
    this.units.push({label:label.slice(0,300),kind,start,end:this.text.length});
  }
  finish(format: DocumentFormat): ParsedDocument {
    if (!this.text.trim()) this.warnings.add("no-extractable-text");
    return {format,state:this.warnings.size ? "partial" : "ok",text:this.text,headings:this.headings,units:this.units,warnings:[...this.warnings]};
  }
}
function decode(bytes: Uint8Array): string {
  if (bytes[0]===0xff && bytes[1]===0xfe) return new TextDecoder("utf-16le",{fatal:true}).decode(bytes);
  if (bytes[0]===0xfe && bytes[1]===0xff) return new TextDecoder("utf-16be",{fatal:true}).decode(bytes);
  return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
}
type Tag = {local:string; uri:string; attributes:Record<string,{local:string;uri:string;value:string}>};
function attr(tag: Tag, key: string): string {
  return Object.values(tag.attributes).find(a=>a.local===key)?.value ?? "";
}
function xml(bytes: Uint8Array, handlers: {open?:(t:Tag)=>void; close?:(t:Tag)=>void; text?:(s:string)=>void}) {
  const p = new SaxesParser({xmlns:true});
  let depth=0;
  p.on("doctype",()=>{throw new Error("DTD forbidden");});
  p.on("error",e=>{throw e;});
  p.on("opentag",tag=>{if (++depth>128) throw new Error("XML depth limit"); handlers.open?.(tag);});
  p.on("closetag",tag=>{handlers.close?.(tag);depth--;});
  p.on("text",s=>handlers.text?.(s));
  p.on("cdata",s=>handlers.text?.(s));
  p.write(decode(bytes)).close();
}
function relevant(path:string,format:DocumentFormat):boolean {
  if (path==="[Content_Types].xml") return true;
  if (format==="docx") return path==="word/document.xml";
  if (format==="xlsx") return /^(xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/sheet\d+\.xml))$/.test(path);
  return /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml)$/.test(path);
}
async function zipParts(bytes: Uint8Array,format:DocumentFormat):Promise<Map<string,Buffer>> {
  const zip = await new Promise<ZipFile>((resolve,reject)=>fromBuffer(Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength),{lazyEntries:true,autoClose:false,validateEntrySizes:true,strictFileNames:true},(e,z)=>e||!z?reject(e??new Error("ZIP open failed")):resolve(z)));
  return await new Promise((resolve,reject)=>{
    const parts = new Map<string,Buffer>(); let count=0,total=0,finished=false;
    const fail=(e:unknown)=>{if(finished)return;finished=true;zip.close();reject(e);};
    zip.on("error",fail);
    zip.on("end",()=>{if(finished)return;finished=true;zip.close();resolve(parts);});
    zip.on("entry",(entry:Entry)=>{
      try {
        if(++count>MAX_ENTRIES) throw new Error("ZIP entry limit");
        if (!relevant(entry.fileName,format)) {zip.readEntry();return;}
        if ((entry.generalPurposeBitFlag&1)!==0) throw new Error("Encrypted ZIP");
        if(parts.has(entry.fileName)||entry.uncompressedSize>MAX_XML||total+entry.uncompressedSize>MAX_TOTAL_XML) throw new Error("ZIP XML limit");
        zip.openReadStream(entry,(e,stream)=>{
          if(e||!stream){fail(e??new Error("ZIP stream failed"));return;}
          const chunks:Buffer[]=[];let size=0;
          stream.on("data",(chunk:Buffer)=>{
            size+=chunk.length;
            if(size>MAX_XML||total+size>MAX_TOTAL_XML){stream.destroy();fail(new Error("ZIP expansion limit"));return;}
            chunks.push(chunk);
          });
          stream.on("error",fail);
          stream.on("end",()=>{if(finished)return;total+=size;parts.set(entry.fileName,Buffer.concat(chunks));zip.readEntry();});
        });
      }catch(e){fail(e);}
    });
    zip.readEntry();
  });
}
function required(parts:Map<string,Buffer>,name:string):Buffer {
  const part=parts.get(name);if(!part)throw new Error("Missing OOXML part");return part;
}
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
function namespace(tag:Tag,uri:string):boolean {
  return tag.uri===uri || tag.uri===uri.replace("http://schemas.openxmlformats.org/","http://purl.oclc.org/ooxml/").replace("/2006/main","/main");
}
function word(parts:Map<string,Buffer>,b:Builder) {
  let paragraph="", inText=false, heading=false, inCell=false, inRow=false;
  b.unit("Document body","document",()=>xml(required(parts,"word/document.xml"),{
    open:t=>{
      if(!namespace(t,W))return;
      if(t.local==="p"){paragraph="";heading=false;}
      if(t.local==="pStyle")heading=/^(heading|title|tiêu đề)/i.test(attr(t,"val"));
      if(t.local==="t")inText=true;
      if(t.local==="tab")paragraph+="\t";
      if(t.local==="br")paragraph+="\n";
      if(t.local==="tc")inCell=true;
      if(t.local==="tr")inRow=true;
    },
    text:s=>{if(inText)paragraph=(paragraph+s).slice(0,MAX_TEXT+1);},
    close:t=>{
      if(!namespace(t,W))return;
      if(t.local==="t")inText=false;
      if(t.local==="p"){if(heading)b.heading(paragraph);b.append(paragraph+(inCell?" ":"\n"));paragraph="";}
      if(t.local==="tc"){inCell=false;b.append("\t");}
      if(t.local==="tr"){inRow=false;b.append("\n");}
      if(t.local==="tbl"&&!inRow)b.append("\n");
    }
  }));
  b.warnings.add("main-body-only");
}
function sharedStrings(parts:Map<string,Buffer>):string[] {
  const source=parts.get("xl/sharedStrings.xml");if(!source)return [];
  const values:string[]=[];let current="",capture=false;
  xml(source,{open:t=>{if(namespace(t,S)&&t.local==="si")current="";if(namespace(t,S)&&t.local==="t")capture=true;},text:s=>{if(capture)current=(current+s).slice(0,MAX_TEXT+1);},close:t=>{
    if(namespace(t,S)&&t.local==="t")capture=false;
    if(namespace(t,S)&&t.local==="si"){if(values.length>=100000)throw new Error("Shared string limit");values.push(current);}
  }});
  return values;
}
function rels(parts:Map<string,Buffer>,name:string):Map<string,string> {
  const result=new Map<string,string>();const data=parts.get(name);if(!data)return result;
  xml(data,{open:t=>{if(t.local==="Relationship"&&attr(t,"TargetMode")!=="External")result.set(attr(t,"Id"),attr(t,"Target"));}});
  return result;
}
function resolvePart(base:string,target:string):string {
  if(target.startsWith("/"))return target.slice(1);
  return base+"/"+target;
}
function spreadsheet(parts:Map<string,Buffer>,b:Builder) {
  const shared=sharedStrings(parts), relations=rels(parts,"xl/_rels/workbook.xml.rels");
  const sheets:{label:string;path:string}[]=[];
  xml(required(parts,"xl/workbook.xml"),{open:t=>{
    if(namespace(t,S)&&t.local==="sheet"){
      const id=Object.values(t.attributes).find(a=>a.local==="id"&&a.uri.includes("relationships"))?.value??"";
      const target=relations.get(id);
      if(target)sheets.push({label:attr(t,"name"),path:resolvePart("xl",target)});
      else b.warnings.add("unresolved-sheet");
    }
  }});
  if(sheets.length>MAX_UNITS)b.warnings.add("unit-limit");
  for(const sheet of sheets.slice(0,MAX_UNITS)){
    const data=parts.get(sheet.path);if(!data){b.warnings.add("unresolved-sheet");continue;}
    b.unit(sheet.label,"sheet",()=>{
      b.append("[Sheet: "+sheet.label+"]\n");
      let row=0,cell=0,type="",ref="",value="",capture=false,formula=false;
      xml(data,{open:t=>{
        if(!namespace(t,S))return;
        if(t.local==="row"){row++;cell=0;if(row>MAX_ROWS)b.warnings.add("row-limit");}
        if(t.local==="c"){cell++;if(cell>MAX_CELLS)b.warnings.add("cell-limit");type=attr(t,"t");ref=attr(t,"r");value="";formula=false;}
        if(t.local==="f")formula=true;
        if(t.local==="v"||t.local==="t")capture=true;
      },text:s=>{if(capture&&row<=MAX_ROWS&&cell<=MAX_CELLS)value=(value+s).slice(0,2000);},close:t=>{
        if(!namespace(t,S))return;
        if(t.local==="v"||t.local==="t")capture=false;
        if(t.local==="c"&&row<=MAX_ROWS&&cell<=MAX_CELLS){
          if(type==="s"){const index=Number(value);value=Number.isInteger(index)&&index>=0&&shared[index]!==undefined?shared[index]:"[unresolved string]";}
          if(formula)b.warnings.add("cached-formulas-only");
          b.append(ref+"="+value+"\t");
        }
        if(t.local==="row"&&row<=MAX_ROWS)b.append("\n");
      }});
    });
  }
}
function presentation(parts:Map<string,Buffer>,b:Builder) {
  const relations=rels(parts,"ppt/_rels/presentation.xml.rels"),slides:string[]=[];
  xml(required(parts,"ppt/presentation.xml"),{open:t=>{
    if(namespace(t,P)&&t.local==="sldId"){
      const id=Object.values(t.attributes).find(a=>a.local==="id"&&a.uri.includes("relationships"))?.value??"";
      const target=relations.get(id);if(target)slides.push(resolvePart("ppt",target));else b.warnings.add("unresolved-slide");
    }
  }});
  if(slides.length>MAX_UNITS)b.warnings.add("unit-limit");
  for(const [index,path] of slides.slice(0,MAX_UNITS).entries()){
    const data=parts.get(path);if(!data){b.warnings.add("unresolved-slide");continue;}
    b.unit("Slide "+(index+1),"slide",()=>{
      let capture=false;b.append("[Slide "+(index+1)+"]\n");
      xml(data,{open:t=>{if(namespace(t,A)&&t.local==="t")capture=true;},text:s=>{if(capture)b.append(s);},close:t=>{if(namespace(t,A)&&t.local==="t")capture=false;if(namespace(t,A)&&t.local==="p")b.append("\n");}});
    });
  }
  b.warnings.add("slide-text-only");
}
async function pdf(bytes:Uint8Array,b:Builder) {
  if(!Buffer.from(bytes.subarray(0,1024)).includes(Buffer.from("%PDF-")))throw new Error("Invalid PDF header");
  const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task=getDocument({data:new Uint8Array(bytes),useSystemFonts:false,useWorkerFetch:false,disableFontFace:true});
  try{
    const doc=await task.promise;
    if(doc.numPages>MAX_UNITS)b.warnings.add("unit-limit");
    for(let i=1;i<=Math.min(doc.numPages,MAX_UNITS);i++){
      if(b.text.length>=MAX_TEXT){b.warnings.add("text-limit");break;}
      const page=await doc.getPage(i);
      try{
        const data=await page.getTextContent();
        const start=b.text.length;
        b.unit("Page "+i,"page",()=>{for(const item of data.items)if("str" in item)b.append(item.str+(item.hasEOL?"\n":" "));b.append("\n");});
        if(!b.text.slice(start).trim())b.warnings.add("page-without-text-ocr-needed");
      }finally{page.cleanup();}
    }
  }finally{await task.destroy();}
}
function csv(text:string,b:Builder) {
  // Comma-separated RFC-style quoted fields, including embedded newline/escaped quotes.
  let row=0,col=0,field="",quoted=false,closed=false,started=false;
  const emit=()=>{col++;if(row<MAX_ROWS&&col<=MAX_CELLS)b.append(field.replace(/\r?\n/g,"\\n")+"\t");else b.warnings.add("table-limit");field="";closed=false;started=false;};
  const endRow=()=>{emit();if(row<MAX_ROWS)b.append("\n");row++;col=0;};
  for(let i=0;i<text.length;i++){
    const c=text[i]!;
    if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;}
    else if(c==="," ){emit();}
    else if(c==="\r"||c==="\n"){if(c==="\r"&&text[i+1]==="\n")i++;endRow();}
    else if(c==='"'&&!started&&!closed){quoted=true;started=true;}
    else {if(closed||c==='"')throw new Error("Malformed CSV");field+=c;started=true;}
    if(field.length>MAX_TEXT){field=field.slice(0,MAX_TEXT);b.warnings.add("cell-limit");}
  }
  if(quoted)throw new Error("Unclosed CSV quote");
  if(started||closed||col>0)endRow();
}
export async function parseDocument(name:string,bytes:Uint8Array):Promise<ParsedDocument> {
  const format=formatFor(name),b=new Builder();
  if(format==="image")return outcome(format,"unsupported","ocr-not-installed");
  if(format==="unknown")return outcome(format,"unsupported","unsupported-format");
  if(bytes.length>MAX_DOCUMENT_BYTES)return outcome(format,"error","size-limit");
  try{
    if(format==="txt"||format==="markdown"||format==="csv"){
      const text=decode(bytes);
      if(text.includes("\0"))return outcome(format,"error","binary-or-invalid-text");
      b.unit(name,format==="csv"?"sheet":"document",()=>{
        if(format==="csv")csv(text,b);
        else {b.append(text);if(format==="markdown")for(const line of text.split(/\r?\n/)){const m=/^#{1,6}\s+(.+)$/.exec(line);if(m?.[1])b.heading(m[1]);}}
      });
    }else if(format==="pdf")await pdf(bytes,b);
    else {
      // OLE compound file may be an encrypted Office package or mislabeled legacy format.
      if(Buffer.from(bytes.subarray(0,8)).equals(Buffer.from("d0cf11e0a1b11ae1","hex")))return outcome(format,"unsupported","ole-or-encrypted-office");
      const parts=await zipParts(bytes,format);required(parts,"[Content_Types].xml");
      if(format==="docx")word(parts,b);else if(format==="xlsx")spreadsheet(parts,b);else presentation(parts,b);
    }
    return b.finish(format);
  }catch(error){
    const message=error instanceof Error?error.message:"";
    if((error instanceof Error&&error.name==="PasswordException")||/encrypted ZIP/i.test(message))return outcome(format,"encrypted","password-required");
    if(/limit/i.test(message))return outcome(format,"error","resource-limit");
    return outcome(format,"error","invalid-or-unreadable-document");
  }
}
