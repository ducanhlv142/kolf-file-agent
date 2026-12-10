import { useEffect, useState } from "react";
import FolderPlanPreview from "./FolderPlanPreview";
import ReviewHistory from "./ReviewHistory";
import Projects from "./Projects";
import Search from "./Search";
import Providers from "./Providers";
import Router from "./Router";
import Account from "./Account";
import type { AppHealth, KolfBridge, RuntimeSnapshot, IntakeSnapshot, ParsedDocument, TaskProfile } from "../../shared/contracts";

const pages = [
  { id: "overview", label: "Tổng quan", icon: "◫", description: "Trạng thái ứng dụng" },
  { id: "inbox", label: "Hộp thư tệp", icon: "▤", description: "M03 — theo dõi tệp và hàng đợi" },
  { id: "search", label: "Tìm kiếm", icon: "⌕", description: "M07 — tìm toàn văn local và ngữ cảnh dự án" },
  { id: "projects", label: "Dự án", icon: "▣", description: "M06 — bộ nhớ dự án và cấu trúc thư mục" },
  { id: "activity", label: "Hoạt động", icon: "↗", description: "M15 — lịch sử duyệt kế hoạch" },
  { id: "settings", label: "Cài đặt", icon: "⚙", description: "M02 — quyền thư mục; M08 — AI providers" }
] as const;
type Page = typeof pages[number]["id"];

export default function App() {
  const [page, setPage] = useState<Page>("overview");
  const [health, setHealth] = useState<AppHealth | null>(null);
  const [message, setMessage] = useState("Chưa kiểm tra kết nối nội bộ.");
  const [busy, setBusy] = useState(false);
  const [runtime, setRuntime] = useState<RuntimeSnapshot | null>(null);
  const [intake, setIntake] = useState<IntakeSnapshot | null>(null);
  const [preview, setPreview] = useState<{id:string; result:ParsedDocument} | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [intakeError, setIntakeError] = useState("");
  const [runtimeError, setRuntimeError] = useState("");
  const [runtimeBusy, setRuntimeBusy] = useState(false);
  const [classificationProfile,setClassificationProfile] = useState<TaskProfile>("local");
  const [classifyingId,setClassifyingId] = useState<string|null>(null);
  const [classificationError,setClassificationError] = useState("");
  const [classificationNotice,setClassificationNotice] = useState("");
  const selected = pages.find(item => item.id === page)!;

  useEffect(() => {
    let active = true;
    const refresh = () => { void window.kolf?.getRuntime().then(value => { if (active) setRuntime(value); }).catch(() => { if (active) setRuntimeError("Không đọc được cấu hình agent."); }); };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, [page]);

  useEffect(() => {
    if (page !== "inbox") return;
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        if (!window.kolf) throw new Error("Desktop bridge unavailable");
        const result = await window.kolf.getIntake();
        if (active) { setIntake(result); setIntakeError(""); setPreview(previous => previous && result.jobs.some(j=>j.id===previous.id && j.state==="queued") ? previous : null); }
      } catch {
        if (active) setIntakeError("Không đọc được hàng đợi.");
      } finally { pending = false; }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => { active = false; clearInterval(timer); };
  }, [page]);

  async function openPreview(id: string) {
    setPreview(null); setPreviewError("");
    try {
      if (!window.kolf) throw new Error("Desktop bridge unavailable");
      setPreview({id,result:await window.kolf.getDocument(id)});
    } catch {setPreviewError("Không mở được bản trích xuất.");}
  }

  async function classifyJob(id:string) {
    setClassifyingId(id);setClassificationError("");setClassificationNotice("");
    try {
      if(!window.kolf)throw new Error("Desktop bridge unavailable");
      const result=await window.kolf.classifyDocument(id,classificationProfile);
      const next=await window.kolf.getIntake();setIntake(next);
      setClassificationNotice("Đã phân loại bằng "+result.usage.providerId+" / "+result.usage.model+". Chi phí ghi nhận: $"+result.usage.costUsd.toFixed(6)+".");
    } catch(error) {
      setClassificationError(error instanceof Error?error.message:"Không thể phân loại tài liệu.");
    } finally {setClassifyingId(null);}
  }

  async function changeRuntime(action: (bridge: KolfBridge) => Promise<RuntimeSnapshot>) {
    setRuntimeBusy(true); setRuntimeError("");
    try {
      if (!window.kolf) throw new Error("Desktop bridge unavailable");
      setRuntime(await action(window.kolf));
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : "Không thực hiện được thao tác.");
    } finally { setRuntimeBusy(false); }
  }

  async function checkHealth() {
    setBusy(true);
    setHealth(null);
    try {
      if (!window.kolf) throw new Error("Desktop bridge unavailable");
      const result = await window.kolf.getHealth();
      setHealth(result);
      setMessage("Main ↔ Preload ↔ Renderer: kết nối thành công.");
    } catch {
      setMessage("Kiểm tra thất bại. Hãy mở ứng dụng Electron và xem log.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="layout">
    <aside>
      <div className="brand"><span className="mark">K</span><div><strong>KOLF</strong><small>FILE AGENT</small></div></div>
      <p className="nav-title">WORKSPACE</p>
      <nav aria-label="Điều hướng">
        {pages.map(item => <button key={item.id} aria-current={page === item.id ? "page" : undefined}
          className={page === item.id ? "active" : ""} onClick={() => setPage(item.id)}>
          <span aria-hidden="true">{item.icon}</span>{item.label}
        </button>)}
      </nav>
      <div className="sidebar-foot"><span className="dot"/> Local-first<br/><small>v0.1.0-alpha · M17</small></div>
    </aside>
    <main>
      <header><span>Workspace / {selected.label}</span><span className="tag">LOCAL · ALPHA</span></header>
      {page === "overview" ? <>
        <section className="hero">
          <small>YOUR FILES, IN ORDER</small>
          <h1>Mọi thứ vào đúng <em>vị trí.</em></h1>
          <p>Trợ lý quản lý tệp hiểu nội dung và ghi nhớ dự án. Phiên bản hiện tại đọc tài liệu và lưu cấu trúc dự án local.</p>
        </section>
        <h2>Trạng thái hệ thống</h2>
        <section className="cards">
          {[
            ["Desktop", health ? "Kết nối OK" : "Chưa kiểm tra"],
            ["Quyền thư mục", runtime ? runtime.roots.length + " thư mục" : "Chưa kiểm tra"],
            ["AI Provider", "Chưa cấu hình"],
            ["Agent runtime", runtime?.state === "running" ? "Sẵn sàng" : "Đã dừng"]
          ].map(([label, value]) => <article key={label}><small>{label}</small><strong>{value}</strong></article>)}
        </section>
        <section className="panel">
          <h2>Kiểm tra runtime</h2>
          <p role="status">{message}</p>
          {health && <p>Version {health.version} · {health.platform}</p>}
          <button className="primary" disabled={busy} onClick={() => void checkHealth()}>{busy ? "Đang kiểm tra…" : "Kiểm tra ứng dụng"}</button>
        </section>
        <section className="panel"><h2>An toàn mặc định</h2><p>Đọc và trích xuất nội dung tài liệu trong Inbox, lưu local. Chưa di chuyển hoặc đổi tên tệp. Phân loại cloud chỉ khi chủ động chọn profile và có quyền đồng ý; kế hoạch thư mục chỉ là bản xem trước.</p></section>
      </> : page === "inbox" ? <>
        <section className="panel">
          <h1>Hộp thư tệp</h1>
          <p>Quét thư mục tiếp nhận mỗi 3 giây, nhận tệp sau ít nhất 3 lần quan sát ổn định trong 6 giây. Tính SHA-256 và trích xuất văn bản local; chưa di chuyển tệp.</p>
          <p role="status">{intake?.running ? "Đang theo dõi" : "Agent đã dừng"} · {intake?.inboxCount ?? 0} Inbox</p>
          <p>Lần quét cuối: {intake?.lastScanAt ? new Date(intake.lastScanAt).toLocaleString("vi-VN") : "Chưa quét"}</p>
          {(intakeError || intake?.error) && <p role="alert" className="runtime-error">{intakeError || intake?.error}</p>}
          <div className="classification-toolbar">
            <label>AI profile
              <select value={classificationProfile} onChange={e=>setClassificationProfile(e.target.value as TaskProfile)}>
                <option value="local">Local-only · Ollama</option>
                <option value="standard">Standard · theo Router M09</option>
                <option value="complex">Complex · theo Router M09</option>
              </select>
            </label>
            <button className="secondary" onClick={() => setPage("settings")}>Quản lý Inbox và Agent</button>
          </div>
          <p className="classification-privacy">Local-only là mặc định. Standard/Complex có thể gửi nội dung trích xuất tới GPT/Claude nếu Router M09 được cấu hình như vậy, có cloud consent và đủ ngân sách. Không có phân loại AI chạy ngầm.</p>
          {classificationError&&<p role="alert" className="runtime-error">{classificationError}</p>}
          {classificationNotice&&<p role="status">{classificationNotice}</p>}
        </section>
        <section className="cards">
          {[["Đã vào hàng đợi", intake?.queued], ["Không còn ở Inbox", intake?.missing], ["Phiên bản đã thay đổi", intake?.superseded], ["Đã tính SHA-256", intake?.hashed], ["Nhóm trùng nội dung", intake?.duplicateGroups], ["Tệp trong nhóm trùng", intake?.duplicateFiles], ["Hash lỗi", intake?.hashFailed], ["Đọc thành công", intake?.parsed], ["Đọc một phần", intake?.parsePartial], ["Không hỗ trợ", intake?.parseUnsupported], ["Đọc lỗi / khóa", intake?.parseFailed]].map(([label, count]) =>
            <article key={label}><small>{label}</small><strong>{count ?? "—"}</strong></article>)}
        </section>
        <section className="panel">
          <h2>200 công việc gần nhất</h2>
          {previewError && <p role="alert">{previewError}</p>}
          {preview && intake?.jobs.some(j=>j.id===preview.id && j.state==="queued") && <section className="panel">
            <h2>Bản trích xuất đã lưu</h2>
            <p>{preview.result.format.toUpperCase()} · {preview.result.state} · {preview.result.warnings.join(" · ")}</p>
            <button className="secondary" onClick={()=>setPreview(null)}>Đóng bản xem trước</button>
            {preview.result.headings.length>0 && <p>Tiêu đề: {preview.result.headings.join(" · ")}</p>}
            <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:420,overflow:"auto",userSelect:"text"}}>{preview.result.text || "Không có văn bản trích xuất."}</pre>
          </section>}
          <p>Hash và nhóm trùng phản ánh lần quan sát đã ghi nhận, không xác nhận trạng thái hiện tại khi agent dừng.</p>
          {!intake?.jobs.length && <p>Chưa có tệp đủ điều kiện tiếp nhận.</p>}
          <div className="root-list">
            {intake?.jobs.map(job => <article className="root-item" key={job.id}>
              <div><strong className="root-path">{job.name}</strong><p>{job.size.toLocaleString("vi-VN")} byte · {new Date(job.detectedAt).toLocaleString("vi-VN")}</p><small>Inbox: {runtime?.roots.find(root => root.id === job.rootId)?.path ?? "Đã cấp quyền"}</small>
              {job.fingerprint?.state === "hashed" && <p className="root-path"><small>SHA-256: {job.fingerprint.sha256}</small></p>}
              {job.state === "queued" && (job.duplicateCount ?? 0) > 0 && <p>Trùng hash đã ghi nhận với {job.duplicateCount} tệp trong Inbox.</p>}
              {job.state === "queued" && job.fingerprint?.state === "retry" && <p>Chờ thử lại ({job.fingerprint.attempts}/3).</p>}
              {job.state === "queued" && job.fingerprint?.state === "failed" && <p role="status">Không tính được hash: {job.fingerprint.reason}.</p>}
              {job.state === "queued" && !job.fingerprint && <p>Chờ tính SHA-256.</p>}
              {job.state === "queued" && job.fingerprint?.state === "hashed" && !job.document && <p>Chờ đọc tài liệu.</p>}
              {job.state === "queued" && job.document && <div>
                <p>Document Reader: {job.document.format.toUpperCase()} · {job.document.state} · {job.document.chars.toLocaleString("vi-VN")} ký tự · {job.document.unitCount} phần</p>
                {job.document.warnings.length>0 && <small>{job.document.warnings.join(" · ")}</small>}
                <div className="controls">
                  <button className="secondary" onClick={()=>void openPreview(job.id)}>Xem bản trích xuất</button>
                  {(job.document.state==="ok"||job.document.state==="partial")&&<button className="primary" disabled={classifyingId!==null} onClick={()=>void classifyJob(job.id)}>{classifyingId===job.id?"Đang phân loại…":job.classification?"Phân loại lại":"AI phân loại"}</button>}
                </div>
                {job.classification&&<section className="classification-card">
                  <div className="classification-heading"><strong>{job.classification.title}</strong><span className="tag">{job.classification.confidence}% confidence</span></div>
                  <p><strong>{job.classification.documentType.replaceAll("_"," ")}</strong> · {job.classification.documentDate??"Chưa xác định ngày"} · {job.classification.versionLabel??"Chưa rõ phiên bản"}</p>
                  <p>{job.classification.summary}</p>
                  {job.classification.topics.length>0&&<p>Chủ đề: {job.classification.topics.join(" · ")}</p>}
                  {job.classification.projectCandidates.length>0?<div><strong>Dự án đề xuất</strong>{job.classification.projectCandidates.map(candidate=><div className="classification-project" key={candidate.projectId}><strong>{candidate.name} · {candidate.confidence}%</strong><p>{candidate.reason}</p></div>)}</div>:<p>{job.classification.suggestedNewProject?"Gợi ý dự án mới: "+job.classification.suggestedNewProject:"Chưa đủ căn cứ chọn dự án hiện có."}</p>}
                  {job.classification.evidence.length>0&&<details><summary>Bằng chứng trích xuất ({job.classification.evidence.length})</summary>{job.classification.evidence.map((item,index)=><blockquote key={index}><small>{item.field}</small><p>“{item.quote}”</p></blockquote>)}</details>}
                  {job.classification.warnings.length>0&&<p className="classification-warning">Lưu ý: {job.classification.warnings.join(" · ")}</p>}
                  <FolderPlanPreview key={job.id+job.classification.classifiedAt} job={job} />
                  <small>{job.classification.profile.toUpperCase()} · {job.classification.providerId} / {job.classification.model} · {new Date(job.classification.classifiedAt).toLocaleString("vi-VN")}</small>
                </section>}
              </div>}
              </div>
              <span className="tag">{job.state === "queued" ? "QUEUED" : job.state === "missing" ? "MISSING" : "SUPERSEDED"}</span>
            </article>)}
          </div>
        </section>
      </> : page === "search" ? <Search /> : page === "projects" ? <Projects roots={runtime?.roots ?? []} onSettings={()=>setPage("settings")} /> : page === "activity" ? <ReviewHistory /> : page === "settings" ? <>
        <section className="panel">
          <h1>Phạm vi quản lý</h1>
          <p>Chọn thư mục tiếp nhận và thư mục dự án. Agent chỉ được cấp quyền trong các vùng này. Quét metadata, tính SHA-256 và đọc nội dung tài liệu trong Inbox khi agent chạy.</p>
          <p role="status">{runtime?.configError ? "Cấu hình lỗi — agent bị khóa để bảo vệ dữ liệu." : runtime?.state === "running" ? "Agent đang theo dõi thư mục tiếp nhận." : "Agent đã dừng."}</p>
          {runtimeError && <p role="alert" className="runtime-error">{runtimeError}</p>}
          <div className="controls">
            <button className="primary" disabled={runtimeBusy || !runtime || runtime.configError} onClick={() => void changeRuntime(b => b.chooseRoot("inbox"))}>+ Thư mục tiếp nhận</button>
            <button className="primary" disabled={runtimeBusy || !runtime || runtime.configError} onClick={() => void changeRuntime(b => b.chooseRoot("workspace"))}>+ Thư mục dự án</button>
            <button className="secondary" disabled={runtimeBusy} onClick={() => void changeRuntime(b => b.getRuntime())}>Làm mới</button>
          </div>
          <div className="root-list">
            {runtime?.roots.length === 0 && <p>Chưa có thư mục được cấp quyền.</p>}
            {runtime?.roots.map(root => <article key={root.id} className="root-item">
              <div><strong>{root.role === "inbox" ? "Tiếp nhận" : "Dự án"}</strong><p className="root-path">{root.path}</p><small>{root.available ? "Khả dụng" : "Không khả dụng — cấp lại quyền nếu cần"}</small></div>
              <button className="secondary" disabled={runtimeBusy} onClick={() => void changeRuntime(b => b.revokeRoot(root.id))}>Thu hồi</button>
            </article>)}
          </div>
        </section>
        <section className="panel">
          <h2>Agent runtime</h2>
          <p>Thay đổi quyền thư mục sẽ dừng agent. Sau khi mở lại ứng dụng, agent luôn ở trạng thái dừng.</p>
          <div className="controls">
            <button className="primary" disabled={runtimeBusy || !runtime || runtime.configError || (runtime.state === "stopped" && (!runtime.roots.some(root => root.role === "inbox") || runtime.roots.some(root => !root.available)))} onClick={() => void changeRuntime(b => b.setRunning(runtime?.state !== "running"))}>{runtime?.state === "running" ? "Dừng agent" : "Khởi động agent"}</button>
          </div>
          <label className="background-control"><input type="checkbox" checked={runtime?.keepRunningOnClose ?? false} disabled={runtimeBusy || !runtime?.backgroundSupported || runtime.configError} onChange={event => void changeRuntime(b => b.setKeepRunning(event.target.checked))}/> Giữ agent đang chạy khi đóng cửa sổ (khay hệ thống Windows)</label>
          <p>Chưa bật tự khởi động cùng Windows. Thoát hẳn ứng dụng bằng menu khay hệ thống.</p>
        </section>
        <Account />
        <Providers />
        <Router />
      </> : <section className="panel"><small>PLANNED MODULE</small><h1>{selected.label}</h1><p>{selected.description}</p><p>Chưa triển khai chức năng này.</p><button className="primary" onClick={() => setPage("overview")}>Về tổng quan</button></section>}
      <footer>KOLF FILE AGENT · LOCAL-FIRST · DEVELOPMENT BUILD</footer>
    </main>
  </div>;
}
