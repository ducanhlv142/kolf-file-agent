import { useState } from "react";
import type { ReviewPreview, ReviewAction, IntakeJob, ProjectView } from "../../shared/contracts";

const policyLabels:Record<string,string>={"auto-candidate":"ỨNG VIÊN TỰ ĐỘNG HÓA","review-required":"CẦN DUYỆT",hold:"TẠM GIỮ",blocked:"BỊ CHẶN"};
const policyReasons:Record<string,string>={
  "invalid-plan-mode":"Chế độ kế hoạch không hợp lệ","unsafe-destination":"Đích không an toàn hoặc bị chiếm",
  "stale-source-or-classification":"Nguồn hoặc phân loại đã thay đổi","stale-or-unavailable-project":"Dự án hoặc quyền Workspace không hợp lệ",
  "invalid-plan-path":"Đường dẫn kế hoạch không hợp lệ","invalid-policy-input":"Thông số chính sách không hợp lệ",
  "unreadable-source":"Không đọc được nội dung nguồn","no-verified-evidence":"Không có trích dẫn xác minh được",
  "unknown-category":"Loại tài liệu chưa rõ","below-review-threshold":"Điểm phân loại hoặc dự án dưới 75",
  "manual-project-selection":"Chọn dự án thủ công","below-auto-threshold":"Điểm tổng hợp chưa đạt 95",
  "ambiguous-project":"Chưa xác định duy nhất một dự án","project-evidence-missing":"Thiếu trích dẫn xác minh dự án",
  "independent-project-match-insufficient":"Đối chiếu độc lập tên tệp và nội dung chưa đủ mạnh hoặc có dự án cạnh tranh",
  "source-or-plan-warnings":"Nguồn hoặc kế hoạch có cảnh báo","duplicate-source":"Phát hiện bản trùng trong Inbox được cấp quyền",
  "new-folder-required":"Cần thêm thư mục hoặc nằm ngoài mẫu","sensitive-or-unlisted-category":"Loại tài liệu cần duyệt thủ công",
  "high-confidence-corroborated":"Đạt ngưỡng thử nghiệm và có đối chiếu độc lập",
  "automation-locked-until-recovery-and-calibration":"Tự động hóa vẫn khóa đến khi có phục hồi và hiệu chuẩn"
};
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
  const [plan,setPlan]=useState<ReviewPreview|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [folder,setFolder]=useState("");
  const [remember,setRemember]=useState(false);
  const [notice,setNotice]=useState("");
  const selectedProject=projects?.find(p=>p.id===selected);
  async function load(){
    setBusy(true);setError("");setPlan(null);setFolder("");setRemember(false);setNotice("");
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
      const result=await window.kolf.previewFolderPlan(job.id,selected,folder||undefined);
      if(result.classificationAt!==job.classification?.classifiedAt)throw new Error("Kết quả phân loại đã thay đổi. Hãy tải lại.");
      setPlan(result);
    }catch(e){setError(e instanceof Error?e.message:"Không lập được kế hoạch.");}
    finally{setBusy(false);}
  }
  async function decide(action:ReviewAction){
    if(!plan||!window.kolf)return;
    setBusy(true);setError("");setNotice("");
    try{
      const record=await window.kolf.submitReview({planId:plan.id,action,remember:action==="approve"&&remember});
      setNotice(record.action==="approve"?"Đã lưu phê duyệt kế hoạch; chưa thực thi file.":"Đã lưu từ chối kế hoạch.");
    }catch(e){setError(e instanceof Error?e.message:"Không lưu được quyết định.");}
    finally{setBusy(false);setPlan(null);setRemember(false);}
  }
  return <div className="classification-project">
    <strong>M11 · Kế hoạch thư mục (dry-run)</strong>
    <p>Chỉ kiểm tra và đề xuất đường dẫn. Không tạo, chuyển, đổi tên hoặc ghi đè tệp.</p>
    <div className="controls"><button className="secondary" disabled={busy} onClick={()=>void load()}>{projects===null?"Chọn dự án":"Tải lại danh sách dự án"}</button></div>
    {projects!==null&&<div className="classification-toolbar">
      <label>Dự án đích<select disabled={busy} value={selected} onChange={e=>{setSelected(e.target.value);setFolder("");setPlan(null);setRemember(false);setNotice("");setError("");}}>
        <option value="">-- Chọn dự án --</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
      {selectedProject&&<label>Thư mục đích<select disabled={busy} value={folder} onChange={e=>{setFolder(e.target.value);setPlan(null);setRemember(false);}}>
        <option value="">Theo đề xuất M11</option>{selectedProject.folders.map(f=><option key={f} value={f}>{f}</option>)}
      </select></label>}
      <button className="primary" disabled={busy||!selected} onClick={()=>void preview()}>{busy?"Đang kiểm tra…":"Xem kế hoạch"}</button>
    </div>}
    {projects?.length===0&&<p>Chưa có dự án khả dụng. Đăng ký dự án trong mục Dự án trước.</p>}
    {error&&<p role="alert" className="runtime-error">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {plan&&<div className="classification-card">
      <strong>{policyLabels[plan.policy.disposition]??"BỊ CHẶN"} · DRY-RUN</strong>
      <div className="classification-project">
        <strong>M12 · Policy {plan.policy.policyVersion}</strong>
        <p>Điểm tài liệu: {plan.policy.documentConfidence}/100 · Dự án: {plan.policy.projectConfidence??"Chưa có"}/100 · Tổng hợp: {plan.policy.effectiveConfidence}/100</p>
        <p>Đối chiếu độc lập: {plan.policy.independentScore}/100 · Dự án cạnh tranh: {plan.policy.competingScore}/100 · Bản trùng đã biết: {plan.policy.duplicateCount}</p>
        {plan.policy.reasons.map(reason=><p key={reason}>{policyReasons[reason]??reason}</p>)}
        <small>Điểm chưa hiệu chuẩn. Mọi thao tác thực thi đều bị khóa; đây không phải phê duyệt hoặc xác nhận an toàn cuối cùng.</small>
      </div>
      <p className="root-path">Đích tương đối trong Workspace: <code>{plan.relativeDestination}</code></p>
      <p>{plan.folderReason==="template"?"Theo mẫu dự án":"Đề xuất thư mục theo loại tài liệu"} · revision {plan.projectRevision}</p>
      {plan.folders.map(f=><p key={f.relativePath} className="root-path">{f.state==="exists"?"Có sẵn":f.state==="would-create"?"Dự kiến tạo":"Bị chặn"}: {f.relativePath}</p>)}
      {plan.warnings.map(w=><p key={w} className="classification-warning">{warningLabels[w]??w}</p>)}
      {plan.hints.length>0&&<div className="classification-project"><strong>Gợi ý từ phản hồi đã lưu</strong>{plan.hints.map(h=><p key={h.folder}><button className="secondary" disabled={busy} onClick={()=>{setFolder(h.folder);setPlan(null);setRemember(false);}}>{h.folder} · {h.count} tài liệu</button></p>)}<small>Chọn gợi ý rồi lập lại kế hoạch; không tự áp dụng.</small></div>}
      <div className="classification-project"><strong>M15 · Quyết định người dùng</strong>
        {plan.policy.approvalRequired&&selectedProject?.folders.includes(plan.relativeDestination.split("/").slice(1,-1).join("/"))&&<label className="background-control"><input type="checkbox" checked={remember} disabled={busy} onChange={e=>setRemember(e.target.checked)}/> Ghi nhớ thư mục cho tài liệu cùng loại, cùng dự án và Inbox</label>}
        <div className="controls"><button className="primary" disabled={busy||!plan.policy.approvalRequired} onClick={()=>void decide("approve")}>Duyệt kế hoạch (không thực thi)</button><button className="secondary" disabled={busy} onClick={()=>void decide("reject")}>Từ chối</button></div>
      </div>
      <small>Bản xem trước tại {new Date(plan.createdAt).toLocaleString("vi-VN")}. Trạng thái có thể thay đổi; không phải quyền thực thi.</small>
    </div>}
  </div>;
}
