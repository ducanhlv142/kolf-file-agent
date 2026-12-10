import { useState } from "react";
import type { AppHealth } from "../../shared/contracts";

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
  const selected = pages.find(item => item.id === page)!;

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
      <div className="sidebar-foot"><span className="dot"/> Local-first<br/><small>v0.1.0-alpha · M01</small></div>
    </aside>
    <main>
      <header><span>Workspace / {selected.label}</span><span className="tag">LOCAL · ALPHA</span></header>
      {page === "overview" ? <>
        <section className="hero">
          <small>YOUR FILES, IN ORDER</small>
          <h1>Mọi thứ vào đúng <em>vị trí.</em></h1>
          <p>Trợ lý quản lý tệp hiểu nội dung và ghi nhớ dự án. Phiên bản hiện tại mới là nền tảng desktop.</p>
        </section>
        <h2>Trạng thái hệ thống</h2>
        <section className="cards">
          {[
            ["Desktop", health ? "Kết nối OK" : "Chưa kiểm tra"],
            ["Quyền thư mục", "Chưa cấp quyền"],
            ["AI Provider", "Chưa cấu hình"],
            ["File watcher", "Chưa triển khai"]
          ].map(([label, value]) => <article key={label}><small>{label}</small><strong>{value}</strong></article>)}
        </section>
        <section className="panel">
          <h2>Kiểm tra runtime</h2>
          <p role="status">{message}</p>
          {health && <p>Version {health.version} · {health.platform}</p>}
          <button className="primary" disabled={busy} onClick={() => void checkHealth()}>{busy ? "Đang kiểm tra…" : "Kiểm tra ứng dụng"}</button>
        </section>
        <section className="panel"><h2>An toàn mặc định</h2><p>Chưa đọc, di chuyển, đổi tên hoặc tải tệp lên cloud. Các chức năng này sẽ được mở sau khi triển khai quyền và kiểm thử.</p></section>
      </> : <section className="panel"><small>PLANNED MODULE</small><h1>{selected.label}</h1><p>{selected.description}</p><p>Chưa triển khai chức năng này.</p><button className="primary" onClick={() => setPage("overview")}>Về tổng quan</button></section>}
      <footer>KOLF FILE AGENT · LOCAL-FIRST · DEVELOPMENT BUILD</footer>
    </main>
  </div>;
}
