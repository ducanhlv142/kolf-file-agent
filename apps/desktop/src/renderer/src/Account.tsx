import { useEffect,useState } from "react";
import type { AccountSnapshot,KolfBridge } from "../../shared/contracts";
const labels:Record<AccountSnapshot["licenseStatus"],string>={"issuer-unconfigured":"Chưa cấu hình nhà phát hành",none:"Chưa có license",valid:"Chữ ký và thời hạn hợp lệ",expired:"Hết hạn",invalid:"Không hợp lệ"};
export default function Account(){
  const [account,setAccount]=useState<AccountSnapshot|null>(null),[name,setName]=useState(""),[token,setToken]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  useEffect(()=>{let active=true;void window.kolf?.getAccount().then(a=>{if(active){setAccount(a);setName(a.displayName);}}).catch(()=>{if(active)setError("Không đọc được hồ sơ local.");});return()=>{active=false;};},[]);
  async function run(action:(bridge:KolfBridge)=>Promise<AccountSnapshot>,message:string){
    setBusy(true);setError("");setNotice("");
    try{if(!window.kolf)throw new Error("Desktop bridge unavailable");const next=await action(window.kolf);setAccount(next);setName(next.displayName);setToken("");setNotice(message);}
    catch(e){setError(e instanceof Error?e.message:"Không thực hiện được thao tác.");}
    finally{setBusy(false);}
  }
  return <section className="panel"><h2>Tài khoản & License · M16</h2>
    <p>Chế độ local, không cần đăng nhập. Hồ sơ này không phải tài khoản xác thực trên máy chủ.</p>
    {error&&<p role="alert" className="runtime-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {account&&<>
      <label className="background-control">Tên hiển thị <input value={name} maxLength={80} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
      <div className="controls"><button className="primary" disabled={busy||!name.trim()} onClick={()=>void run(b=>b.updateLocalProfile(name),"Đã lưu hồ sơ local.")}>Lưu hồ sơ</button>
        <button className="secondary" disabled={busy} onClick={()=>void run(b=>b.getAccount(),"Đã kiểm tra trạng thái.")}>Làm mới</button></div>
      <p className="root-path"><small>Installation ID: {account.installationId}</small></p>
      <div className="classification-card"><strong>License: {labels[account.licenseStatus]}</strong>
      <p>Cloud account và thanh toán chưa được triển khai. M17 có nền tảng đồng bộ thử nghiệm, chưa kết nối máy chủ. Không có quyền cloud nào được kích hoạt bởi hồ sơ local.</p>
      {account.license&&<p>Hết hạn: {new Date(account.license.expiresAt).toLocaleString("vi-VN")} · Quyền theo license: {account.license.features.join(", ")||"Không có"}</p>}
      {account.issuerConfigured?<><label>License token <input type="password" value={token} maxLength={8192} onChange={e=>setToken(e.target.value)} disabled={busy}/></label>
      <div className="controls"><button className="primary" disabled={busy||!token} onClick={()=>void run(b=>b.importLicense(token),"Đã xác minh license.")}>Xác minh</button><button className="secondary" disabled={busy} onClick={()=>void run(b=>b.clearLicense(),"Đã bỏ license local.")}>Bỏ license</button></div></>:<p>Chưa có khóa công khai của nhà phát hành tin cậy; nhập license bị vô hiệu hóa.</p>}
      </div>
    </>}
    <div className="classification-card"><strong>Team & Sync · M17</strong><p>Chưa kết nối máy chủ. Đồng bộ metadata, quản lý thành viên và xử lý xung đột hiện chỉ được kiểm thử với dữ liệu giả lập. Không có dữ liệu dự án hay tài liệu nào được tự động gửi bởi M17.</p></div>
    {!account&&<button className="secondary" disabled={busy} onClick={()=>void run(b=>b.getAccount(),"Đã tải hồ sơ.")}>Tải lại</button>}
  </section>;
}
