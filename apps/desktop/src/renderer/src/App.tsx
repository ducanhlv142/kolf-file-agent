import { useEffect, useState } from "react";
import type { AppHealth, KolfBridge, RuntimeSnapshot } from "../../shared/contracts";

const pages = [
  { id: "overview", label: "Tổng quan", icon: "◫", description: "Trạng thái ứng dụng" },
  { id: "inbox", label: "Hộp thư tệp", icon: "▤", description: "M03 — theo dõi tệp và hàng đợi" },
  { id: "projects", label: "Dự án", icon: "▣", description: "M06 — bộ nhớ dự án và cấu trúc thư mục" },
  { id: "activity", label: "Hoạt động", icon: "↗", description: "M14 — lịch sử thao tác và hoàn tác" },
  { id: "settings", label: "Cài đặt", icon: "⚙", description: "M02 — quyền thư mục; M08 — AI providers" }
] as const;
type Page = typeof pages[number]["id"];

export default function App() {
  const [page, setPage] = useState<Page>("overview");
  const [health, setHealth] = useState<AppHealth | null>(null);
  const [message, setMessage] = useState("Chưa kiểm tra kết nối nội bộ.");
  const [busy, setBusy] = useState(false);
  const [runtime, setRuntime] = useState<RuntimeSnapshot | null>(null);
  const [runtimeError, setRuntimeError] = useState("");
  const [runtimeBusy, setRuntimeBusy] = useState(false);
  const selected = pages.find(item => item.id === page)!;

  useEffect(() => {
    let active = true;
    const refresh = () => { void window.kolf?.getRuntime().then(value => { if (active) setRuntime(value); }).catch(() => { if (active) setRuntimeError("Không đọc được cấu hình agent."); }); };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, [page]);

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
      <div className="sidebar-foot"><span className="dot"/> Local-first<br/><small>v0.1.0-alpha · M02</small></div>
    </aside>
    <main>
      <header><span>Workspace / {selected.label}</span><span className="tag">LOCAL · ALPHA</span></header>
      {page === "overview" ? <>
        <section className="hero">
          <small>YOUR FILES, IN ORDER</small>
          <h1>Mọi thứ vào đúng <em>vị trí.</em></h1>
          <p>Trợ lý quản lý tệp hiểu nội dung và ghi nhớ dự án. Phiên bản hiện tại hỗ trợ thiết lập phạm vi quản lý.</p>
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
        <section className="panel"><h2>An toàn mặc định</h2><p>Chưa đọc, di chuyển, đổi tên hoặc tải tệp lên cloud. Các chức năng này sẽ được mở sau khi triển khai quyền và kiểm thử.</p></section>
      </> : page === "settings" ? <>
        <section className="panel">
          <h1>Phạm vi quản lý</h1>
          <p>Chọn thư mục tiếp nhận và thư mục dự án. Agent chỉ được cấp quyền trong các vùng này. Chưa quét hoặc đọc file.</p>
          <p role="status">{runtime?.configError ? "Cấu hình lỗi — agent bị khóa để bảo vệ dữ liệu." : runtime?.state === "running" ? "Agent sẵn sàng (chưa có file watcher)." : "Agent đã dừng."}</p>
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
            <button className="primary" disabled={runtimeBusy || !runtime || runtime.configError || (runtime.state === "stopped" && (runtime.roots.length === 0 || runtime.roots.some(root => !root.available)))} onClick={() => void changeRuntime(b => b.setRunning(runtime?.state !== "running"))}>{runtime?.state === "running" ? "Dừng agent" : "Khởi động agent"}</button>
          </div>
          <label className="background-control"><input type="checkbox" checked={runtime?.keepRunningOnClose ?? false} disabled={runtimeBusy || !runtime?.backgroundSupported || runtime.configError} onChange={event => void changeRuntime(b => b.setKeepRunning(event.target.checked))}/> Giữ agent đang chạy khi đóng cửa sổ (khay hệ thống Windows)</label>
          <p>Chưa bật tự khởi động cùng Windows. Thoát hẳn ứng dụng bằng menu khay hệ thống.</p>
        </section>
      </> : <section className="panel"><small>PLANNED MODULE</small><h1>{selected.label}</h1><p>{selected.description}</p><p>Chưa triển khai chức năng này.</p><button className="primary" onClick={() => setPage("overview")}>Về tổng quan</button></section>}
      <footer>KOLF FILE AGENT · LOCAL-FIRST · DEVELOPMENT BUILD</footer>
    </main>
  </div>;
}
