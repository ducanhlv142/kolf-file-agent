import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { DocumentSummary, IntakeJob, ParsedDocument, SearchHit } from "../../shared/contracts";
import { validSummary } from "../documents/document-store";

export const MAX_INDEXED_DOCUMENTS=2000;
const MAX_INDEXED_CHARS=64*1024*1024;
const MAX_CHUNK_CHARS=1600;
const CHUNK_OVERLAP=160;
const MAX_CHUNKS_PER_DOCUMENT=32;
const QUERY_MAX=200;
const QUERY_TERMS=12;

type Chunk={section:string;body:string};
type IndexedRow={job_id:string;root_id:string;sha256:string;parser_version:number;chars:number};
type SearchRow={job_id:string;root_id:string;file_name:string;section:string;format:string;state:string;sha256:string;excerpt:string};
export function queryTokens(value:string):string[]{
  if(typeof value!=="string"||value.length>QUERY_MAX)throw new Error("Search query must be 200 characters or fewer");
  return [...new Set((value.normalize("NFKC").toLocaleLowerCase("vi-VN").match(/[\p{L}\p{N}]+/gu)??[])
    .slice(0,QUERY_TERMS).map(t=>t.slice(0,40)))];
}
function chunkDocument(parsed:ParsedDocument):Chunk[]{
  const result:Chunk[]=[];
  const units=parsed.units.length?parsed.units:[{label:"Document",kind:"document" as const,start:0,end:parsed.text.length}];
  for(const unit of units){
    const start=Math.max(0,Math.min(parsed.text.length,unit.start));
    const end=Math.max(start,Math.min(parsed.text.length,unit.end));
    let cursor=start;
    while(cursor<end&&result.length<MAX_CHUNKS_PER_DOCUMENT){
      let stop=Math.min(end,cursor+MAX_CHUNK_CHARS);
      if(stop<end){
        const candidate=parsed.text.slice(cursor,stop);
        const boundary=Math.max(candidate.lastIndexOf(" "),candidate.lastIndexOf("\n"),candidate.lastIndexOf("\t"));
        if(boundary>MAX_CHUNK_CHARS-240)stop=cursor+boundary;
      }
      const body=parsed.text.slice(cursor,stop).trim();
      if(body)result.push({section:unit.label.slice(0,300),body});
      if(stop>=end)break;
      cursor=Math.max(cursor+1,stop-CHUNK_OVERLAP);
    }
    if(result.length>=MAX_CHUNKS_PER_DOCUMENT)break;
  }
  return result;
}
export class SearchIndex{
  private readonly db:DatabaseSync;
  constructor(file:string){
    if(file!==":memory:")mkdirSync(dirname(file),{recursive:true});
    this.db=new DatabaseSync(file);
    try{
      this.db.exec("PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON;");
      const version=Number(this.db.prepare("PRAGMA user_version").get()?.user_version??0);
      if(version===0){
        this.db.exec(`BEGIN IMMEDIATE;
          CREATE TABLE indexed_documents(
            job_id TEXT PRIMARY KEY, root_id TEXT NOT NULL, file_name TEXT NOT NULL,
            sha256 TEXT NOT NULL, parser_version INTEGER NOT NULL, format TEXT NOT NULL,
            state TEXT NOT NULL, chars INTEGER NOT NULL, chunk_count INTEGER NOT NULL,
            indexed_at TEXT NOT NULL
          ) STRICT;
          CREATE INDEX indexed_documents_root ON indexed_documents(root_id);
          CREATE VIRTUAL TABLE search_chunks USING fts5(
            job_id UNINDEXED, root_id UNINDEXED, file_name, section, headings, body,
            sha256 UNINDEXED, format UNINDEXED, state UNINDEXED,
            tokenize='unicode61 remove_diacritics 2'
          );
          PRAGMA user_version=1;
          COMMIT;`);
      }else if(version!==1)throw new Error("Unsupported search index schema");
    }catch(error){this.db.close();throw error;}
  }
  private transaction(action:()=>void):void{
    this.db.exec("BEGIN IMMEDIATE");
    try{action();this.db.exec("COMMIT");}
    catch(error){try{this.db.exec("ROLLBACK");}catch(rollbackError){throw new AggregateError([error,rollbackError],"Search index transaction and rollback both failed");}throw error;}
  }
  isCurrent(jobId:string,summary:DocumentSummary):boolean{
    const row=this.db.prepare("SELECT sha256,parser_version,chars FROM indexed_documents WHERE job_id=?").get(jobId) as {sha256:string;parser_version:number;chars:number}|undefined;
    return Boolean(row&&row.sha256===summary.sha256&&row.parser_version===summary.parserVersion&&row.chars===summary.chars);
  }
  indexDocument(job:IntakeJob,parsed:ParsedDocument):void{
    const summary=job.document;
    if(!summary||!validSummary(summary)||job.fingerprint?.state!=="hashed"||job.fingerprint.sha256!==summary.sha256||
      parsed.format!==summary.format||parsed.state!==summary.state||parsed.text.length!==summary.chars||
      parsed.units.length!==summary.unitCount)throw new Error("Document does not match verified intake metadata");
    const chunks=chunkDocument(parsed);
    if(!chunks.length){this.removeJob(job.id);return;}
    const existing=this.db.prepare("SELECT chars FROM indexed_documents WHERE job_id=?").get(job.id) as {chars:number}|undefined;
    const count=Number(this.db.prepare("SELECT COUNT(*) AS n FROM indexed_documents").get()?.n??0);
    const total=Number(this.db.prepare("SELECT COALESCE(SUM(chars),0) AS n FROM indexed_documents").get()?.n??0);
    if(!existing&&count>=MAX_INDEXED_DOCUMENTS)throw new Error("Search index document capacity reached");
    if(total-(existing?.chars??0)+summary.chars>MAX_INDEXED_CHARS)throw new Error("Search index storage budget reached");
    const now=new Date().toISOString(),headings=parsed.headings.join(" ").slice(0,30000);
    this.transaction(()=>{
      this.db.prepare("DELETE FROM search_chunks WHERE job_id=?").run(job.id);
      this.db.prepare("DELETE FROM indexed_documents WHERE job_id=?").run(job.id);
      const insert=this.db.prepare("INSERT INTO search_chunks(job_id,root_id,file_name,section,headings,body,sha256,format,state) VALUES(?,?,?,?,?,?,?,?,?)");
      for(const chunk of chunks)insert.run(job.id,job.rootId,job.name,chunk.section,headings,chunk.body,summary.sha256,summary.format,summary.state);
      this.db.prepare("INSERT INTO indexed_documents(job_id,root_id,file_name,sha256,parser_version,format,state,chars,chunk_count,indexed_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(job.id,job.rootId,job.name,summary.sha256,summary.parserVersion,summary.format,summary.state,summary.chars,chunks.length,now);
    });
  }
  search(query:string,allowed:ReadonlyMap<string,{rootId:string;sha256:string}>,limit=20):SearchHit[]{
    const tokens=queryTokens(query);
    if(!tokens.length||!allowed.size)return [];
    const roots=[...new Set([...allowed.values()].map(x=>x.rootId))];
    if(!roots.length)return [];
    const match=tokens.map(t=>'"'+t.replace(/"/g,'""')+'"').join(" AND ");
    const placeholders=roots.map(()=>"?").join(",");
    const sql=`SELECT job_id,root_id,file_name,section,format,state,sha256,
      snippet(search_chunks,5,'','',' … ',22) AS excerpt,
      bm25(search_chunks,0.0,0.0,10.0,1.0,5.0,1.0,0.0,0.0,0.0) AS rank
      FROM search_chunks WHERE search_chunks MATCH ? AND root_id IN (${placeholders})
      ORDER BY rank ASC LIMIT ?`;
    const rows=this.db.prepare(sql).all(match,...roots,Math.min(150,Math.max(1,limit)*6)) as unknown as SearchRow[];
    const results:SearchHit[]=[],seen=new Set<string>();
    for(const row of rows){
      const permitted=allowed.get(row.job_id);
      if(!permitted||permitted.rootId!==row.root_id||permitted.sha256!==row.sha256||seen.has(row.job_id))continue;
      seen.add(row.job_id);
      results.push({jobId:row.job_id,rootId:row.root_id,fileName:row.file_name,section:row.section,
        format:row.format as SearchHit["format"],state:row.state as SearchHit["state"],
        sha256:row.sha256,excerpt:row.excerpt??"",projectCandidates:[]});
      if(results.length>=limit)break;
    }
    return results;
  }
  prune(keep:ReadonlyMap<string,{rootId:string;sha256:string;parserVersion:number}>):void{
    const rows=this.db.prepare("SELECT job_id,root_id,sha256,parser_version FROM indexed_documents").all() as unknown as IndexedRow[];
    const stale=rows.filter(r=>{const k=keep.get(r.job_id);return !k||k.rootId!==r.root_id||k.sha256!==r.sha256||k.parserVersion!==r.parser_version;});
    if(!stale.length)return;
    this.transaction(()=>{for(const row of stale){this.db.prepare("DELETE FROM search_chunks WHERE job_id=?").run(row.job_id);this.db.prepare("DELETE FROM indexed_documents WHERE job_id=?").run(row.job_id);}});
  }
  removeJob(id:string):void{
    this.transaction(()=>{this.db.prepare("DELETE FROM search_chunks WHERE job_id=?").run(id);this.db.prepare("DELETE FROM indexed_documents WHERE job_id=?").run(id);});
  }
  removeRoot(rootId:string):void{
    this.transaction(()=>{this.db.prepare("DELETE FROM search_chunks WHERE root_id=?").run(rootId);this.db.prepare("DELETE FROM indexed_documents WHERE root_id=?").run(rootId);});
  }
  stats():{indexedDocuments:number;indexedChunks:number;lastIndexedAt:string|null}{
    const docs=this.db.prepare("SELECT COUNT(*) AS n,MAX(indexed_at) AS last FROM indexed_documents").get() as {n:number;last:string|null};
    const chunks=this.db.prepare("SELECT COUNT(*) AS n FROM search_chunks").get() as {n:number};
    return {indexedDocuments:Number(docs.n),indexedChunks:Number(chunks.n),lastIndexedAt:docs.last??null};
  }
  close():void{this.db.close();}
}
