import { useEffect,useState } from "react";
import type { ModelPricingInput,ProviderId,ProviderStatus,RoutePreview,RoutePreviewInput,RouterConfigInput,RouterSnapshot,TaskProfile,RoutedGenerateResult } from "../../shared/contracts";
const money=(value:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:6}).format(value);
const names:Record<ProviderId,string>={ollama:"Ollama · local",openai:"GPT · OpenAI",anthropic:"Claude · Anthropic"};
const profiles:{id:TaskProfile;label:string;description:string}[]=[
  {id:"local",label:"Local-only",description:"Luôn dùng Ollama. Không gửi cloud."},
  {id:"standard",label:"Standard",description:"Tác vụ thông thường; provider do mày chọn."},
  {id:"complex",label:"Complex",description:"Tác vụ phức tạp; provider do mày chọn."}
];
const defaults:RouterConfigInput={dailyBudgetUsd:0,monthlyBudgetUsd:0,routes:{local:"ollama",standard:"ollama",complex:"ollama"},pricing:[]};
export default function Router(){
  const [snapshot,setSnapshot]=useState<RouterSnapshot|null>(null),[providers,setProviders]=useState<ProviderStatus[]>([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [profile,setProfile]=useState<TaskProfile>("standard"),[prompt,setPrompt]=useState("Tóm tắt mục tiêu của KOLF File Agent trong 3 gạch đầu dòng.");
  const [maxTokens,setMaxTokens]=useState("512"),[preview,setPreview]=useState<RoutePreview|null>(null),[result,setResult]=useState<RoutedGenerateResult|null>(null);
  const [priceProvider,setPriceProvider]=useState<"openai"|"anthropic">("openai"),[priceModel,setPriceModel]=useState(""),[inputRate,setInputRate]=useState(""),[outputRate,setOutputRate]=useState("");
  async function refresh(){
    if(!window.kolf)throw new Error("Desktop bridge unavailable");
    const [next,rows]=await Promise.all([window.kolf.getRouterSnapshot(),window.kolf.listProviderConfigs()]);
    setSnapshot(next);setProviders(rows);
  }
  useEffect(()=>{let active=true;void Promise.all([window.kolf?.getRouterSnapshot(),window.kolf?.listProviderConfigs()]).then(([next,rows])=>{if(!active||!next||!rows)return;setSnapshot(next);setProviders(rows);}).catch(()=>{if(active)setError("Không đọc được cấu hình Router.");});return()=>{active=false;};},[]);
  function config():RouterConfigInput{return snapshot?.config??defaults;}
  function update(patch:Partial<RouterConfigInput>){if(!snapshot)return;setSnapshot(current=>current?{...current,config:{...current.config,...patch}}:current);setPreview(null);setResult(null);}
  function updateRoute(id:TaskProfile,providerId:ProviderId){const routes={...config().routes,[id]:providerId};update({routes});}
  async function save(next=config()){
    setBusy(true);setError("");setNotice("");
    try{if(!window.kolf)throw new Error("Desktop bridge unavailable");const saved=await window.kolf.saveRouterConfig(next);setSnapshot(saved);setPreview(null);setResult(null);setNotice("Đã lưu chính sách Router và ngân sách.");}
    catch(e){setError(e instanceof Error?e.message:"Không lưu được Router config.");}
    finally{setBusy(false);}
  }
  async function addPrice(){
    const model=priceModel.trim(),input=Number(inputRate),output=Number(outputRate);
    if(!snapshot){setError("Router chưa tải xong.");return;}
    if(!model||!Number.isFinite(input)||!Number.isFinite(output)||input<=0||output<=0){setError("Nhập model và đơn giá input/output lớn hơn 0 USD / 1 triệu token.");return;}
    const pricing=[...config().pricing.filter(p=>!(p.providerId===priceProvider&&p.model===model)),{providerId:priceProvider,model,inputUsdPerMillion:input,outputUsdPerMillion:output} as ModelPricingInput];
    await save({...config(),pricing});setPriceModel("");setInputRate("");setOutputRate("");
  }
  async function removePrice(item:ModelPricingInput){await save({...config(),pricing:config().pricing.filter(p=>!(p.providerId===item.providerId&&p.model===item.model))});}
  function request():RoutePreviewInput{return {profile,userPrompt:prompt,maxOutputTokens:Number(maxTokens)};}
  async function inspectRoute(){
    setBusy(true);setError("");setNotice("");setResult(null);
    try{if(!window.kolf)throw new Error("Desktop bridge unavailable");setPreview(await window.kolf.previewRoutedRequest(request()));}
    catch(e){setError(e instanceof Error?e.message:"Không lập được route preview.");setPreview(null);}
    finally{setBusy(false);}
  }
  async function run(){
    setBusy(true);setError("");setNotice("");setResult(null);
    try{if(!window.kolf)throw new Error("Desktop bridge unavailable");const generated=await window.kolf.generateRoutedRequest(request());setResult(generated);setPreview(generated.preview);await refresh();}
    catch(e){setError(e instanceof Error?e.message:"Yêu cầu AI thất bại.");try{await refresh();}catch{/* keep the original error */}}
    finally{setBusy(false);}
  }
  const cfg=config(),usage=snapshot?.usage;
  const providerStatus=(id:ProviderId)=>providers.find(p=>p.providerId===id);
  return <section className="panel">
    <div className="controls" style={{justifyContent:"space-between",alignItems:"center"}}><h1>AI Router & Budget · M09</h1><button className="secondary" disabled={busy} onClick={()=>void refresh().catch(e=>setError(e instanceof Error?e.message:"Không tải lại được cấu hình."))}>Làm mới trạng thái</button></div>
    <p>Điều phối theo profile đã chọn. M09 chưa tự phân loại tài liệu — phần đó thuộc M10. Mỗi request chỉ đi tới đúng một provider; lỗi là dừng, không tự fallback.</p>
    {error&&<p role="alert" className="runtime-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <section className="router-card">
      <h2>1. Task routing policy</h2>
      <p><small>Local-only bị khóa ở Ollama. Standard và Complex có thể chọn provider đã cấu hình; chọn GPT/Claude là chủ động cho phép route tương ứng dùng cloud.</small></p>
      <div className="router-grid">
        {profiles.map(item=><article className="router-card" key={item.id}>
          <strong>{item.label}</strong><p><small>{item.description}</small></p>
          <label>{item.id==="local"?"Provider cố định":"Provider được chọn"}
            <select value={cfg.routes[item.id]} disabled={item.id==="local"} onChange={e=>updateRoute(item.id,e.target.value as ProviderId)}>
              <option value="ollama">Ollama · local</option><option value="openai">GPT · OpenAI</option><option value="anthropic">Claude · Anthropic</option>
            </select>
          </label>
          <small>{providerStatus(cfg.routes[item.id])?.enabled?"Provider đang bật":"Provider chưa bật hoặc chưa cấu hình"}</small>
        </article>)}
      </div>
    </section>
    <section className="router-card">
      <h2>2. Spending limits</h2>
      <p><small>Đơn vị USD. Đặt cả hai giới hạn lớn hơn 0 để cho phép cloud. Daily không được lớn hơn Monthly. Ollama local không tiêu thụ ngân sách API.</small></p>
      <div className="router-grid">
        <label>Ngân sách ngày (USD)<input type="number" min="0" max="1000000" step="0.01" value={cfg.dailyBudgetUsd} onChange={e=>update({dailyBudgetUsd:Number(e.target.value)})}/></label>
        <label>Ngân sách tháng (USD)<input type="number" min="0" max="1000000" step="0.01" value={cfg.monthlyBudgetUsd} onChange={e=>update({monthlyBudgetUsd:Number(e.target.value)})}/></label>
      </div>
      <div className="router-actions"><button className="primary" disabled={busy||!snapshot} onClick={()=>void save()}>Lưu Router & ngân sách</button></div>
    </section>
    <section className="router-card">
      <h2>3. Model pricing</h2>
      <p><small>Nhập giá theo bảng giá chính thức hiện hành của từng model, tính trên 1 triệu token. KOLF không tự đoán giá vì giá thay đổi theo model, vùng và loại token.</small></p>
      <div className="router-form">
        <label>Provider<select value={priceProvider} onChange={e=>setPriceProvider(e.target.value as "openai"|"anthropic")}><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option></select></label>
        <label>Exact model ID<input value={priceModel} onChange={e=>setPriceModel(e.target.value)} placeholder="Model ID lấy từ AI Providers"/></label>
        <div className="router-grid">
          <label>Input USD / 1M tokens<input type="number" min="0" step="0.0001" value={inputRate} onChange={e=>setInputRate(e.target.value)}/></label>
          <label>Output USD / 1M tokens<input type="number" min="0" step="0.0001" value={outputRate} onChange={e=>setOutputRate(e.target.value)}/></label>
        </div>
        <div className="router-actions"><button className="secondary" disabled={busy||!snapshot} onClick={()=>void addPrice()}>Thêm / cập nhật giá</button></div>
      </div>
      {cfg.pricing.length>0?<div className="router-table-wrap"><table className="router-table"><thead><tr><th>Provider / model</th><th>Input / 1M</th><th>Output / 1M</th><th></th></tr></thead><tbody>{cfg.pricing.map(item=><tr key={item.providerId+":"+item.model}><td>{item.providerId}<br/><small>{item.model}</small></td><td>{money(item.inputUsdPerMillion)}</td><td>{money(item.outputUsdPerMillion)}</td><td><button className="secondary" disabled={busy} onClick={()=>void removePrice(item)}>Xóa</button></td></tr>)}</tbody></table></div>:<p><small>Chưa có bảng giá cloud. Cloud routing hiện sẽ bị chặn.</small></p>}
    </section>
    <section className="router-card">
      <h2>4. Route preview & manual test</h2>
      <p><small>Đây là thao tác gửi prompt do người dùng chủ động nhập. Không tự động đính kèm tài liệu, file hoặc lịch sử chat.</small></p>
      <div className="router-form">
        <label>Task profile<select value={profile} onChange={e=>{setProfile(e.target.value as TaskProfile);setPreview(null);setResult(null);}}>{profiles.map(p=><option value={p.id} key={p.id}>{p.label}</option>)}</select></label>
        <label>Prompt<textarea value={prompt} onChange={e=>{setPrompt(e.target.value);setPreview(null);setResult(null);}} maxLength={200000}/></label>
        <label>Maximum output tokens<input type="number" min="1" max="8192" step="1" value={maxTokens} onChange={e=>{setMaxTokens(e.target.value);setPreview(null);}}/></label>
        <div className="router-actions"><button className="secondary" disabled={busy||!prompt.trim()} onClick={()=>void inspectRoute()}>1. Preview route & cost</button><button className="primary" disabled={busy||!preview?.allowed||!prompt.trim()} onClick={()=>void run()}>2. Send to selected AI</button></div>
      </div>
      {preview&&<div className="router-result" role="status">
        <strong>{preview.allowed?"Route allowed":"Route blocked"} · {names[preview.providerId]}</strong>
        <p>Model: {preview.model||"Chưa cấu hình"} · Input ước tính: {preview.estimatedInputTokens.toLocaleString("vi-VN")} tokens · Output tối đa: {preview.maxOutputTokens.toLocaleString("vi-VN")} tokens</p>
        <p>Chi phí ước tính: {money(preview.estimatedCostUsd)} · Preflight (thêm 25%): {money(preview.preflightCostUsd)}</p>
        <p>Đã dùng hôm nay: {money(preview.dailySpentUsd)} / {money(preview.dailyBudgetUsd)} · Tháng: {money(preview.monthlySpentUsd)} / {money(preview.monthlyBudgetUsd)}</p>
        {preview.blockReason&&<p role="alert">{preview.blockReason}</p>}
      </div>}
      {result&&<div className="router-result"><strong>Response · {result.response.providerId} / {result.response.model}</strong><p>{result.usage.inputTokens} input tokens · {result.usage.outputTokens} output tokens · {money(result.usage.costUsd)} · {result.response.latencyMs} ms</p><pre>{result.response.text}</pre></div>}
    </section>
    <section className="router-card">
      <h2>5. Usage ledger</h2>
      <div className="router-stats">
        <div className="router-stat"><small>Chi phí hôm nay</small><strong>{money(usage?.dailySpentUsd??0)}</strong><small>Giới hạn {money(cfg.dailyBudgetUsd)}</small></div>
        <div className="router-stat"><small>Chi phí tháng này</small><strong>{money(usage?.monthlySpentUsd??0)}</strong><small>Giới hạn {money(cfg.monthlyBudgetUsd)}</small></div>
        <div className="router-stat"><small>Còn lại hôm nay</small><strong>{money(usage?.dailyRemainingUsd??0)}</strong></div>
        <div className="router-stat"><small>Còn lại tháng này</small><strong>{money(usage?.monthlyRemainingUsd??0)}</strong></div>
      </div>
      <p><small>Ledger chỉ lưu metadata, model, token và chi phí; không lưu prompt, nội dung tài liệu, file path hoặc API key. Request lỗi sau khi gửi được ghi nhận chi phí ước tính bảo thủ vì provider có thể đã xử lý một phần.</small></p>
      {usage?.entries.length?usage.entries.map(entry=><div className="router-entry" key={entry.id}><span><strong>{entry.profile.toUpperCase()} · {names[entry.providerId]}</strong><br/>{entry.model}<br/><small>{new Date(entry.createdAt).toLocaleString("vi-VN")} · {entry.inputTokens} in / {entry.outputTokens} out · {entry.costSource} · {entry.status}</small></span><strong>{money(entry.costUsd)}</strong></div>):<p><small>Chưa có lượt sử dụng nào.</small></p>}
    </section>
    <p><small>Token estimate dùng heuristic số ký tự / 3 và có margin preflight 25%; đây không phải báo giá chính xác. Actual usage có thể vượt estimate và vượt cap ở request hiện tại; các request tiếp theo sẽ bị chặn nếu vượt ngân sách. Daily/monthly reset theo lịch máy tính local.</small></p>
  </section>;
}
