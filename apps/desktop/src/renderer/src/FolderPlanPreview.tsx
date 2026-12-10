import { useState } from "react";
import type { FolderPlan, IntakeJob, ProjectView } from "../../shared/contracts";

const warningLabels:Record<string,string>={
  "low-classification-confidence":"Độ tin cậy phân loại thấp",
  "no-classification-evidence":"Không có bằng chứng phân loại xác minh được",
  "classification-has-warnings":"Kết quả phân loại có cảnh báo",
  "manual-project-selection":"Dự án được chọn thủ công",
  "multiple-project-candidates":"Có nhiều dự án khả dĩ",
  "new-folder-proposal":"Đề xuất thêm thư mục ngoài mẫu",
  "unknown-document-category":"Chưa xác định rõ loại tài liệu",
  "unsafe-or-occupied-folder":"Thư mục bị chiếm hoặc có liên kết không an toàn",
  "destination-already-exists":"Tên tệp đích đã tồn tại — không ghi đè",
  "windows-path-too-long":"Đường dẫn Windows quá dài"
};
export default function FolderPlanPreview({job}:{job:IntakeJob}){
  const [projects,setProjects]=useState<ProjectView[]|null>(null);
  const [selected,setSelected]=useState("");
  const [plan,setPlan]=useState<FolderPlan|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  async function load(){
    setBusy(true);setError("");setPlan(null);
    try{
      if(!window.kolf)throw new Error("Desktop bridge unavailable");
      const rows=(await window.kolf.listProjects()).filter(p=>!p.archived&&p.workspaceAvailable);
      setProjects(rows);
      const candidates=job.classification?.projectCandidates.filter(p=>rows.some(r=>r.id===p.projectId))??[];
      setSelected(candidates.length===1?candidates[0]!.projectId:"");
    }catch(e){setError(e instanceof Error?e.message:"Không đọc được dự án.");}
    finally{setBusy(false);}
  }
  async function preview(){
    setBusy(true);setError("");setPlan(null);
    try{
      if(!window.kolf)throw new Error("Desktop bridge unavailable");
      const result=await window.kolf.previewFolderPlan(job.id,selected);
      if(result.classificationAt!==job.classification?.classifiedAt)throw new Error("Kết quả phân loại đã thay đổi. Hãy tải lại.");
      setPlan(result);
    }catch(e){setError(e instanceof Error?e.message:"Không lập được kế hoạch.");}
    finally{setBusy(false);}
  }
  return <div className="classification-project">
    <strong>M11 · Kế hoạch thư mục (dry-run)</strong>
    <p>Chỉ kiểm tra và đề xuất đường dẫn. Không tạo, chuyển, đổi tên hoặc ghi đè tệp.</p>
    <div className="controls"><button className="secondary" disabled={busy} onClick={()=>void load()}>{projects===null?"Chọn dự án":"Tải lại danh sách dự án"}</button></div>
    {projects!==null&&<div className="classification-toolbar">
      <label>Dự án đích<select disabled={busy} value={selected} onChange={e=>{setSelected(e.target.value);setPlan(null);setError("");}}>
        <option value="">-- Chọn dự án --</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
      <button className="primary" disabled={busy||!selected} onClick={()=>void preview()}>{busy?"Đang kiểm tra…":"Xem kế hoạch"}</button>
    </div>}
    {projects?.length===0&&<p>Chưa có dự án khả dụng. Đăng ký dự án trong mục Dự án trước.</p>}
    {error&&<p role="alert" className="runtime-error">{error}</p>}
    {plan&&<div className="classification-card">
      <strong>{plan.status==="blocked"?"BỊ CHẶN":"CẦN DUYỆT"} · DRY-RUN</strong>
      <p className="root-path">Đích tương đối trong Workspace: <code>{plan.relativeDestination}</code></p>
      <p>{plan.folderReason==="template"?"Theo mẫu dự án":"Đề xuất thư mục theo loại tài liệu"} · revision {plan.projectRevision}</p>
      {plan.folders.map(f=><p key={f.relativePath} className="root-path">{f.state==="exists"?"Có sẵn":f.state==="would-create"?"Dự kiến tạo":"Bị chặn"}: {f.relativePath}</p>)}
      {plan.warnings.map(w=><p key={w} className="classification-warning">{warningLabels[w]??w}</p>)}
      <small>Bản xem trước tại {new Date(plan.createdAt).toLocaleString("vi-VN")}. Trạng thái có thể thay đổi; không phải quyền thực thi.</small>
    </div>}
  </div>;
}
