import { useEffect, useRef, useState } from "react";
import type { ProjectDraft, ProjectTemplate, ProjectView, RootView } from "../../shared/contracts";

type Form = {name:string;rootId:string;folderName:string;description:string;aliases:string;keywords:string;folders:string};
const empty=(rootId=""):Form=>({name:"",rootId,folderName:"",description:"",aliases:"",keywords:"",folders:""});
const lines=(s:string)=>s.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
function fromProject(p:ProjectView):Form {
  return {name:p.name,rootId:p.rootId,folderName:p.folderName,description:p.description,aliases:p.aliases.join("\n"),keywords:p.keywords.join("\n"),folders:p.folders.join("\n")};
}
function bridge(){if(!window.kolf)throw new Error("Desktop bridge unavailable");return window.kolf;}
export default function Projects({roots,onSettings}:{roots:RootView[];onSettings:()=>void}){
  const [projects,setProjects]=useState<ProjectView[]>([]);
  const [form,setForm]=useState<Form>(empty());
  const [editing,setEditing]=useState<ProjectView|null>(null);
  const [show,setShow]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [archived,setArchived]=useState(false);
  const mounted=useRef(false);
  const workspaces=roots.filter(r=>r.role==="workspace"&&r.available);
  useEffect(()=>{
    mounted.current=true;let current=true;
    void Promise.resolve().then(()=>bridge().listProjects()).then(items=>{if(current)setProjects(items);}).catch(()=>{if(current)setError("Không mở được Project Registry.");});
    return ()=>{current=false;mounted.current=false;};
  },[]);
  async function action(fn:()=>Promise<void>){
    setBusy(true);setError("");
    try{await fn();}catch(e){if(mounted.current)setError(e instanceof Error?e.message:"Thao tác thất bại.");}
    finally{if(mounted.current)setBusy(false);}
  }
  const refresh=async()=>{const items=await bridge().listProjects();if(mounted.current)setProjects(items);};
  function change(key:keyof Form,value:string){setForm(previous=>({...previous,[key]:value}));}
  function start(p?:ProjectView){setEditing(p??null);setForm(p?fromProject(p):empty(workspaces[0]?.id));setShow(true);setError("");}
  function save(){
    const draft:ProjectDraft={name:form.name,rootId:form.rootId,folderName:form.folderName,description:form.description,aliases:lines(form.aliases),keywords:lines(form.keywords),folders:lines(form.folders)};
    void action(async()=>{
      if(editing)await bridge().updateProject(editing.id,editing.revision,draft);
      else await bridge().createProject(draft);
      await refresh();if(mounted.current){setShow(false);setEditing(null);}
    });
  }
  const visible=projects.filter(p=>p.archived===archived&&[p.name,p.description,...p.aliases,...p.keywords].join(" ").toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  return <>
    <section className="panel">
      <h1>Dự án</h1><p>Bộ nhớ dự án local: tên, bí danh, từ khóa, thư mục đích và mẫu cấu trúc. Chưa tạo thư mục vật lý hoặc tự phân loại.</p>
      <div className="controls">
        <button className="primary" disabled={busy||!workspaces.length} onClick={()=>start()}>+ Dự án mới</button>
        <button className="secondary" disabled={busy} onClick={()=>void action(refresh)}>Làm mới</button>
        <button className="secondary" onClick={onSettings}>Quản lý Workspace</button>
      </div>
      {!workspaces.length&&<p>Hãy cấp quyền ít nhất một thư mục dự án trong Cài đặt.</p>}
      {error&&<p role="alert" className="runtime-error">{error}</p>}
    </section>
    {show&&<section className="panel">
      <h2>{editing?"Sửa dự án":"Tạo dự án"}</h2>
      <form className="project-form" onSubmit={event=>{event.preventDefault();save();}}>
        <fieldset disabled={busy} style={{border:0,padding:0,margin:0,display:"grid",gap:12}}>
        <label>Tên dự án<input required maxLength={120} value={form.name} onChange={e=>change("name",e.target.value)}/></label>
        <label>Workspace<select required value={form.rootId} onChange={e=>change("rootId",e.target.value)}>
          {!workspaces.some(r=>r.id===form.rootId)&&<option value={form.rootId} disabled>Chọn Workspace khả dụng</option>}
          {workspaces.map(r=><option value={r.id} key={r.id}>{r.path}</option>)}
        </select></label>
        <label>Tên thư mục dự kiến<input required maxLength={100} placeholder="Project-Alpha" value={form.folderName} onChange={e=>change("folderName",e.target.value)}/></label>
        <label>Mô tả<textarea rows={3} maxLength={2000} value={form.description} onChange={e=>change("description",e.target.value)}/></label>
        <label>Bí danh (mỗi dòng một mục)<textarea rows={3} value={form.aliases} onChange={e=>change("aliases",e.target.value)}/></label>
        <label>Từ khóa (mỗi dòng một mục)<textarea rows={3} value={form.keywords} onChange={e=>change("keywords",e.target.value)}/></label>
        <div className="controls">{(["general","engineering","software"] as ProjectTemplate[]).map(t=><button type="button" className="secondary" key={t} onClick={()=>void action(async()=>{const folders=await bridge().projectTemplate(t);if(mounted.current)change("folders",folders.join("\n"));})}>{t==="general"?"Mẫu tổng quát":t==="engineering"?"Mẫu kỹ thuật":"Mẫu phần mềm"}</button>)}</div>
        <label>Cây thư mục logic (mỗi dòng một đường dẫn tương đối, dùng /)<textarea rows={7} value={form.folders} onChange={e=>change("folders",e.target.value)}/></label>
        </fieldset>
        <div className="controls"><button className="primary" disabled={busy||!workspaces.some(r=>r.id===form.rootId)} type="submit">Lưu dự án</button><button type="button" className="secondary" disabled={busy} onClick={()=>setShow(false)}>Hủy</button></div>
      </form>
    </section>}
    <section className="panel">
      <div className="project-form"><label>Tìm dự án<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Tên, bí danh, từ khóa"/></label><label style={{display:"flex",alignItems:"center"}}><input style={{width:"auto"}} type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/> Xem dự án lưu trữ</label></div>
      <p>{visible.length} dự án</p>
      <div className="project-grid">{visible.map(p=><article className="project-card" key={p.id}>
        <h3>{p.name}</h3><small>ID: {p.id} · Rev {p.revision}</small>
        <p>{p.description||"Chưa có mô tả"}</p>
        <p>{p.workspaceAvailable?p.workspacePath:"Workspace không khả dụng"} / {p.folderName}</p>
        <div className="project-labels">{p.aliases.map(a=><span className="tag" key={a}>{a}</span>)}</div>
        <p>Từ khóa: {p.keywords.join(" · ")||"—"}</p>
        <pre className="project-folders">{p.folders.join("\n")||"Chưa có cấu trúc"}</pre>
        <div className="controls">
          {!p.archived&&<button className="secondary" disabled={busy||!workspaces.length} onClick={()=>start(p)}>Sửa</button>}
          <button className="secondary" disabled={busy||(p.archived&&!p.workspaceAvailable)} onClick={()=>void action(async()=>{await bridge().archiveProject(p.id,p.revision,!p.archived);await refresh();})}>{p.archived?"Khôi phục":"Lưu trữ"}</button>
        </div>
      </article>)}</div>
    </section>
  </>;
}
