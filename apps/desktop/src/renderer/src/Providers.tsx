import { useEffect,useState } from "react";
import type { ProviderConfigInput,ProviderId,ProviderStatus,ProviderTestResult } from "../../shared/contracts";
type Draft={model:string;enabled:boolean;cloudConsent:boolean;apiKey:string;baseUrl:string};
const definitions:{id:ProviderId;name:string;description:string;cloud:boolean}[]=[
  {id:"openai",name:"GPT · OpenAI",description:"Responses API · model discovery and generation adapter.",cloud:true},
  {id:"anthropic",name:"Claude · Anthropic",description:"Messages API · model discovery and generation adapter.",cloud:true},
  {id:"ollama",name:"Ollama · Local",description:"Local chat API · model discovery and generation adapter.",cloud:false}
];
const initial:Record<ProviderId,Draft>={
  openai:{model:"",enabled:false,cloudConsent:false,apiKey:"",baseUrl:""},
  anthropic:{model:"",enabled:false,cloudConsent:false,apiKey:"",baseUrl:""},
  ollama:{model:"",enabled:false,cloudConsent:false,apiKey:"",baseUrl:"http://127.0.0.1:11434"}
};
export default function Providers(){
  const [drafts,setDrafts]=useState(initial),[saved,setSaved]=useState<ProviderStatus[]>([]);
  const [results,setResults]=useState<Partial<Record<ProviderId,ProviderTestResult>>>({});
  const [models,setModels]=useState<Partial<Record<ProviderId,string[]>>>({});
  const [busy,setBusy]=useState<ProviderId|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState("");
  useEffect(()=>{let active=true;void window.kolf?.listProviderConfigs().then(rows=>{if(!active)return;setSaved(rows);setDrafts(current=>({...current,...Object.fromEntries(rows.map(row=>[row.providerId,{...current[row.providerId],model:row.model,enabled:row.enabled,cloudConsent:row.cloudConsent,baseUrl:row.baseUrl??current[row.providerId].baseUrl}]))}));}).catch(()=>{if(active)setError("Không đọc được cấu hình AI providers.");});return()=>{active=false;};},[]);
  function update(id:ProviderId,patch:Partial<Draft>){setDrafts(current=>({...current,[id]:{...current[id],...patch}}));}
  async function save(id:ProviderId){
    setBusy(id);setError("");setNotice("");
    try{
      if(!window.kolf)throw new Error("Desktop bridge unavailable");
      const draft=drafts[id],input:ProviderConfigInput={providerId:id,model:draft.model,enabled:draft.enabled,cloudConsent:draft.cloudConsent,
        ...(draft.apiKey.trim()?{apiKey:draft.apiKey.trim()}:{}),...(id==="ollama"?{baseUrl:draft.baseUrl}:{})};
      const rows=await window.kolf.saveProviderConfig(input);setSaved(rows);update(id,{apiKey:""});setNotice("Đã lưu cấu hình "+definitions.find(x=>x.id===id)?.name+".");
    }catch(e){setError(e instanceof Error?e.message:"Không lưu được cấu hình.");}
    finally{setBusy(null);}
  }
  async function test(id:ProviderId){
    setBusy(id);setError("");setNotice("");setResults(current=>({...current,[id]:undefined}));
    try{if(!window.kolf)throw new Error("Desktop bridge unavailable");const result=await window.kolf.testProviderConnection(id);setResults(current=>({...current,[id]:result}));setModels(current=>({...current,[id]:result.models}));}
    catch(e){setError(e instanceof Error?e.message:"Không kết nối được provider.");}
    finally{setBusy(null);}
  }
  async function remove(id:ProviderId){
    setBusy(id);setError("");setNotice("");
    try{if(!window.kolf)throw new Error("Desktop bridge unavailable");setSaved(await window.kolf.removeProviderConfig(id));setDrafts(current=>({...current,[id]:initial[id]}));setResults(current=>({...current,[id]:undefined}));setModels(current=>({...current,[id]:undefined}));setNotice("Đã xóa cấu hình "+id+".");}
    catch(e){setError(e instanceof Error?e.message:"Không xóa được cấu hình.");}
    finally{setBusy(null);}
  }
  return <section className="panel">
    <h1>AI Providers · M08</h1>
    <p>KOLF kết nối qua API chính thức. API key chỉ được gửi từ tiến trình chính và lưu mã hóa bằng kho bảo mật của hệ điều hành. Không có nội dung tài liệu nào được gửi khi kiểm tra kết nối. Chính sách định tuyến và ngân sách nằm ở phần M09 bên dưới; tài liệu chưa tự động được gửi tới AI trong luồng xử lý file.</p>
    {error&&<p role="alert" className="runtime-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <div className="provider-grid">
      {definitions.map(def=>{
        const draft=drafts[def.id],status=saved.find(row=>row.providerId===def.id),result=results[def.id],available=models[def.id]??[];
        return <article className="provider-card" key={def.id}>
          <h3>{def.name}</h3><p>{def.description}</p>
          <div className="search-meta"><span>{status?.apiKeyConfigured?"API key đã lưu":def.cloud?"Chưa có API key":"Không cần API key"}</span><span>{status?.enabled?"Được bật":"Đang tắt"}</span></div>
          <div className="provider-form">
            {def.id==="ollama"&&<label>Ollama URL<input type="text" value={draft.baseUrl} onChange={e=>update(def.id,{baseUrl:e.target.value})} placeholder="http://127.0.0.1:11434"/></label>}
            {def.cloud&&<label>API key<input type="password" autoComplete="new-password" value={draft.apiKey} onChange={e=>update(def.id,{apiKey:e.target.value})} placeholder={status?.apiKeyConfigured?"Đã lưu — nhập mới nếu muốn thay":"Nhập API key"}/></label>}
            <label>Model<input type="text" list={"models-"+def.id} value={draft.model} onChange={e=>update(def.id,{model:e.target.value})} placeholder="Kiểm tra kết nối để tải danh sách model"/><datalist id={"models-"+def.id}>{available.map(model=><option value={model} key={model}/>)}</datalist></label>
            <label className="provider-toggle"><input type="checkbox" checked={draft.enabled} onChange={e=>update(def.id,{enabled:e.target.checked,cloudConsent:def.cloud?e.target.checked:false})}/>{def.cloud?"Cho phép kết nối cloud (đồng ý gửi yêu cầu tới nhà cung cấp khi được gọi)":"Cho phép sử dụng Ollama local"}</label>
            {def.cloud&&<small>Chỉ bật khi mày chủ động đồng ý. M08 hiện chỉ gọi API liệt kê model khi bấm kiểm tra.</small>}
            <div className="provider-actions">
              <button className="primary" disabled={busy!==null} onClick={()=>void save(def.id)}>{busy===def.id?"Đang xử lý…":"Lưu cấu hình"}</button>
              <button className="secondary" disabled={busy!==null||!draft.enabled} onClick={()=>void test(def.id)}>Kiểm tra kết nối</button>
              {status&&<button className="secondary" disabled={busy!==null} onClick={()=>void remove(def.id)}>Xóa</button>}
            </div>
          </div>
          {result&&<div className="provider-result" role="status"><strong>{result.message}</strong><p>{result.models.length} model khả dụng · {new Date(result.checkedAt).toLocaleString("vi-VN")}</p><div className="provider-models">{result.models.slice(0,80).map(model=><button key={model} onClick={()=>update(def.id,{model})}>{model}</button>)}</div></div>}
        </article>;
      })}
    </div>
    <p><small>Chi phí: GPT/Claude dùng API billing riêng, không bao gồm trong gói ChatGPT/Claude consumer. Ollama không dùng token cloud nhưng tiêu thụ RAM, CPU/GPU và điện năng. Chưa bật tự động fallback giữa các nhà cung cấp.</small></p>
  </section>;
}
