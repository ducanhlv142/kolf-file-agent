import { randomUUID } from "node:crypto";
import { mkdirSync, openSync, writeFileSync, fsyncSync, closeSync, renameSync, rmSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { DocumentSummary, ParsedDocument } from "../../shared/contracts";
import { MAX_TEXT, PARSER_VERSION } from "./parse";

const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const formats=["docx","xlsx","pptx","pdf","txt","csv","markdown","image","unknown"];
const states=["ok","partial","unsupported","encrypted","error"];
const kinds=["document","page","sheet","slide"];
export function validParsed(value:unknown):value is ParsedDocument {
  if(!value||typeof value!=="object")return false;
  const d=value as Partial<ParsedDocument>;
  if(!formats.includes(d.format??"")||!states.includes(d.state??"")||typeof d.text!=="string"||d.text.length>MAX_TEXT)return false;
  const size=d.text.length;
  return Array.isArray(d.headings)&&d.headings.length<=100&&d.headings.every(x=>typeof x==="string"&&x.length<=300)&&
    Array.isArray(d.warnings)&&d.warnings.length<=50&&d.warnings.every(x=>typeof x==="string"&&x.length<=100)&&
    Array.isArray(d.units)&&d.units.length<=100&&d.units.every(u=>u&&typeof u.label==="string"&&u.label.length<=300&&kinds.includes(u.kind)&&Number.isInteger(u.start)&&Number.isInteger(u.end)&&u.start>=0&&u.end>=u.start&&u.end<=size);
}
export function validSummary(value:unknown):value is DocumentSummary {
  if(!value||typeof value!=="object")return false;
  const d=value as Partial<DocumentSummary>;
  return formats.includes(d.format??"")&&states.includes(d.state??"")&&typeof d.sha256==="string"&&/^[a-f0-9]{64}$/.test(d.sha256)&&
    typeof d.parserVersion==="number"&&Number.isInteger(d.parserVersion)&&d.parserVersion>0&&
    typeof d.chars==="number"&&Number.isInteger(d.chars)&&d.chars>=0&&d.chars<=MAX_TEXT&&
    typeof d.unitCount==="number"&&Number.isInteger(d.unitCount)&&d.unitCount>=0&&d.unitCount<=100&&
    typeof d.extractedAt==="string"&&Array.isArray(d.warnings)&&d.warnings.length<=50&&d.warnings.every(x=>typeof x==="string"&&x.length<=100);
}
export class DocumentStore {
  constructor(private readonly folder:string){}
  private path(id:string):string {if(!idPattern.test(id))throw new Error("Invalid job ID");return join(this.folder,id+".json");}
  save(id:string,sha256:string,result:ParsedDocument):DocumentSummary {
    if(!validParsed(result)||!/^[a-f0-9]{64}$/.test(sha256))throw new Error("Invalid parser result");
    const summary:DocumentSummary={format:result.format,state:result.state,sha256,parserVersion:PARSER_VERSION,chars:result.text.length,unitCount:result.units.length,warnings:[...result.warnings],extractedAt:new Date().toISOString()};
    const dest=this.path(id);mkdirSync(this.folder,{recursive:true});
    const temporary=dest+"."+randomUUID()+".tmp";
    try{
      const fd=openSync(temporary,"wx",0o600);
      try{writeFileSync(fd,JSON.stringify({summary,result}),"utf8");fsyncSync(fd);}finally{closeSync(fd);}
      renameSync(temporary,dest);
    }finally{rmSync(temporary,{force:true});}
    return summary;
  }
  read(id:string,expected:DocumentSummary):ParsedDocument {
    const file=this.path(id);if(statSync(file).size>512*1024)throw new Error("Document cache exceeds limit");
    const value=JSON.parse(readFileSync(file,"utf8")) as {summary:unknown;result:unknown};
    if(!validSummary(value.summary)||!validParsed(value.result)||value.summary.sha256!==expected.sha256||
      value.summary.parserVersion!==expected.parserVersion||value.summary.extractedAt!==expected.extractedAt||
      value.result.text.length!==expected.chars||value.result.format!==expected.format||value.result.state!==expected.state||
      value.result.units.length!==expected.unitCount)throw new Error("Invalid document cache");
    return value.result;
  }
  remove(id:string):void {rmSync(this.path(id),{force:true});}
}
