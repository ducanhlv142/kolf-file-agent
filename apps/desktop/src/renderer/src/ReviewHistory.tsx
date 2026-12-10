import { useEffect,useState } from "react";
import type { ReviewRecord } from "../../shared/contracts";
export default function ReviewHistory(){
  const [rows,setRows]=useState<ReviewRecord[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState("");
  async function refresh(){setBusy(true);setError("");try{if(!window.kolf)throw new Error("Desktop bridge unavailable");setRows(await window.kolf.listReviews());}catch(e){setRows([]);setError(e instanceof Error?e.message:"Không đọc được lịch sử.");}finally{setBusy(false);}}
  useEffect(()=>{let active=true;void window.kolf?.listReviews().then(r=>{if(active)setRows(r);}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Không đọc được lịch sử.");});return()=>{active=false;};},[]);
  async function forget(id:string){setBusy(true);setError("");try{if(!window.kolf)throw new Error("Desktop bridge unavailable");await window.kolf.forgetReview(id);setRows(await window.kolf.listReviews());}catch(e){setError(e instanceof Error?e.message:"Không xóa được phản hồi.");}finally{setBusy(false);}}
  return <section className="panel"><h1>Lịch sử duyệt · M15</h1><p>Chỉ lưu quyết định đối với kế hoạch. Không có thao tác tệp thật hoặc nhật ký Undo sản xuất.</p>
    <button className="secondary" disabled={busy} onClick={()=>void refresh()}>Làm mới</button>{error&&<p role="alert">{error}</p>}
    {!rows.length&&<p>Chưa có phản hồi trong các thư mục được cấp quyền.</p>}
    {rows.map(r=><article className="classification-card" key={r.id}><strong>{r.action==="approve"?"Đã duyệt":"Đã từ chối"} · {r.projectName}</strong>
      <p className="root-path">{r.relativeDestination}</p><p>{new Date(r.decidedAt).toLocaleString("vi-VN")} · {r.documentCategory} · {r.remember?"Đã ghi nhớ":"Không ghi nhớ"}</p>
      <button className="secondary" disabled={busy} onClick={()=>void forget(r.id)}>Xóa phản hồi khỏi lịch sử</button>
    </article>)}</section>;
}
