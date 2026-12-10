import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { ProjectDraft, ProjectRecord, ProjectView, RootView } from "../../shared/contracts";
import { identity, validateDraft } from "./project-policy";

const MAX_PROJECTS=500;
type Row={id:string;root_id:string;name:string;folder_name:string;description:string;aliases:string;keywords:string;folders:string;archived:number;created_at:string;updated_at:string;revision:number};
export class ProjectStore {
  private readonly db:DatabaseSync;
  constructor(file:string,private readonly roots:()=>RootView[]){
    if(file!==":memory:")mkdirSync(dirname(file),{recursive:true});
    this.db=new DatabaseSync(file);
    try{
      this.db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;");
      const version=Number(this.db.prepare("PRAGMA user_version").get()?.user_version);
      if(version===0){
        this.db.exec(`BEGIN IMMEDIATE;
          CREATE TABLE projects (
            id TEXT PRIMARY KEY, root_id TEXT NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL,
            folder_name TEXT NOT NULL, folder_key TEXT NOT NULL, description TEXT NOT NULL,
            aliases TEXT NOT NULL, keywords TEXT NOT NULL, folders TEXT NOT NULL,
            archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN(0,1)), created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
            UNIQUE(root_id,name_key), UNIQUE(root_id,folder_key)
          ) STRICT;
          CREATE INDEX projects_root ON projects(root_id);
          PRAGMA user_version=1; COMMIT;`);
      }else if(version!==1)throw new Error("Unsupported project database schema");
    }catch(error){this.db.close();throw error;}
  }
  private row(value:unknown):ProjectRecord {
    const r=value as Row;
    const d=validateDraft({name:r.name,rootId:r.root_id,folderName:r.folder_name,description:r.description,
      aliases:JSON.parse(r.aliases),keywords:JSON.parse(r.keywords),folders:JSON.parse(r.folders)});
    return {...d,id:r.id,archived:r.archived===1,createdAt:r.created_at,updatedAt:r.updated_at,revision:r.revision};
  }
  private lookup(id:string):ProjectRecord {
    if(typeof id!=="string"||id.length!==36)throw new Error("Invalid project ID");
    const row=this.db.prepare("SELECT * FROM projects WHERE id=?").get(id);
    if(!row)throw new Error("Unknown project");
    return this.row(row);
  }
  private requireRoot(id:string):void {
    if(!this.roots().some(r=>r.id===id&&r.role==="workspace"&&r.available))throw new Error("Choose an available workspace");
  }
  private requireRevision(project:ProjectRecord,revision:unknown):void {
    if(!Number.isSafeInteger(revision)||revision!==project.revision)throw new Error("Project changed; refresh before saving");
  }
  list():ProjectView[]{
    const roots=new Map(this.roots().filter(r=>r.role==="workspace").map(r=>[r.id,r]));
    return this.db.prepare("SELECT * FROM projects ORDER BY archived ASC,updated_at DESC,id ASC").all().map(raw=>{
      const p=this.row(raw),root=roots.get(p.rootId);
      return {...p,workspacePath:root?.path??null,workspaceAvailable:root?.available??false};
    });
  }
  private checkConflict(d:ProjectDraft,id?:string):void {
    const names=new Set([d.name,...d.aliases].map(identity));
    for(const p of this.list()){
      if(p.id===id||p.rootId!==d.rootId)continue;
      if(identity(p.folderName)===identity(d.folderName)||[p.name,...p.aliases].some(n=>names.has(identity(n))))throw new Error("Project name, alias or folder conflicts in this workspace");
    }
  }
  create(input:unknown):ProjectRecord {
    const d=validateDraft(input);this.requireRoot(d.rootId);
    if(Number(this.db.prepare("SELECT count(*) AS n FROM projects").get()?.n)>=MAX_PROJECTS)throw new Error("Project capacity reached");
    this.checkConflict(d);
    const id=randomUUID(),now=new Date().toISOString();
    this.db.prepare("INSERT INTO projects(id,root_id,name,name_key,folder_name,folder_key,description,aliases,keywords,folders,created_at,updated_at,revision) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)")
      .run(id,d.rootId,d.name,identity(d.name),d.folderName,identity(d.folderName),d.description,JSON.stringify(d.aliases),JSON.stringify(d.keywords),JSON.stringify(d.folders),now,now);
    return this.lookup(id);
  }
  update(id:string,revision:unknown,input:unknown):ProjectRecord {
    const old=this.lookup(id);this.requireRevision(old,revision);
    if(old.archived)throw new Error("Restore archived project before editing");
    const d=validateDraft(input);this.requireRoot(d.rootId);
    // Rebinding an unavailable or revoked workspace is explicit through the edit form.
    this.checkConflict(d,id);
    this.db.prepare("UPDATE projects SET root_id=?,name=?,name_key=?,folder_name=?,folder_key=?,description=?,aliases=?,keywords=?,folders=?,updated_at=?,revision=revision+1 WHERE id=?")
      .run(d.rootId,d.name,identity(d.name),d.folderName,identity(d.folderName),d.description,JSON.stringify(d.aliases),JSON.stringify(d.keywords),JSON.stringify(d.folders),new Date().toISOString(),id);
    return this.lookup(id);
  }
  setArchived(id:string,revision:unknown,archived:unknown):ProjectRecord {
    if(typeof archived!=="boolean")throw new Error("Invalid archive state");
    const old=this.lookup(id);this.requireRevision(old,revision);
    if(!archived)this.requireRoot(old.rootId);
    this.db.prepare("UPDATE projects SET archived=?,updated_at=?,revision=revision+1 WHERE id=?").run(archived?1:0,new Date().toISOString(),id);
    return this.lookup(id);
  }
  close():void {this.db.close();}
}
