import { useEffect, useState } from "react";
import type { ParsedDocument, SearchResponse } from "../../shared/contracts";
export default function Search(){
  const [query,setQuery]=useState("");const [response,setResponse]=useState<SearchResponse|null>(null);
  const [busy,setBusy]=useState(false);const [error,setError]=useState("");
  const [preview,setPreview]=useState<{id:string;document:ParsedDocument}|null>(null);const [previewError,setPreviewError]=useState("");
  useEffect(()=>{let active=true;void window.kolf?.searchDocuments("",20).then(r=>{if(active)setResponse(r);}).catch(()=>{if(active)setError("Không đọc được chỉ mục tìm kiếm.");});return ()=>{active=false;};},[]);
  async function runSearch(value=query){setBusy(true);setError("");setPreview(null);setPreviewError("");try{if(!window.kolf)throw new Error("Desktop bridge unavailable");setResponse(await window.kolf.searchDocuments(value,20));}catch(e){setError(e instanceof Error?e.message:"Không tìm kiếm được.");}finally{setBusy(false);}}
  async function openDocument(jobId:string){setPreview(null);setPreviewError("");try{if(!window.kolf)throw new Error("Desktop bridge unavailable");setPreview({id:jobId,document:await window.kolf.getDocument(jobId)});}catch{setPreviewError("Tài liệu không còn khả dụng trong Inbox hoặc đã bị thu hồi quyền.");}}
  return <>
    <section className="panel">
      <h1>Tìm kiếm nội dung</h1>
      <p>Tìm toàn văn trong các tài liệu đã được đọc và lập chỉ mục trên máy. Không gửi nội dung lên mạng. Agent phải chạy để lập chỉ mục tài liệu mới; dữ liệu đã lập chỉ mục vẫn có thể tìm khi Agent dừng.</p>
      <form className="search-form" onSubmit={e=>{e.preventDefault();void runSearch();}}>
        <input type="search" maxLength={200} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Ví dụ: AWOS hồ sơ kỹ thuật cảm biến" aria-label="Từ khóa tìm kiếm"/>
        <button className="primary" disabled={busy||!query.trim()} type="submit">{busy?"Đang tìm…":"Tìm kiếm"}</button>
      </form>
      {error&&<p role="alert" className="runtime-error">{error}</p>}
      <div className="search-meta" style={{marginTop:14}}><span>{response?.indexedDocuments??0} tài liệu đã lập chỉ mục</span><span>{response?.indexedChunks??0} đoạn nội dung</span><span>{response?.indexing?"Đang lập chỉ mục":"Bộ lập chỉ mục đang dừng"}</span></div>
      {response?.lastIndexedAt&&<small>Cập nhật gần nhất: {new Date(response.lastIndexedAt).toLocaleString("vi-VN")}</small>}
      {response?.error&&<p role="status">{response.error}</p>}
    </section>
    {previewError&&<section className="panel"><p role="alert">{previewError}</p></section>}
    {preview&&<section className="panel"><h2>Nội dung tài liệu</h2><p>{preview.document.format.toUpperCase()} · {preview.document.state} · {preview.document.warnings.join(" · ")}</p><button className="secondary" onClick={()=>setPreview(null)}>Đóng</button>{preview.document.headings.length>0&&<p>Tiêu đề: {preview.document.headings.join(" · ")}</p>}<pre className="search-excerpt" style={{maxHeight:500,overflow:"auto"}}>{preview.document.text||"Không có văn bản trích xuất."}</pre></section>}
    <section className="panel">
      <h2>Kết quả {response?.query ? "cho “"+response.query+"”" : ""}</h2>
      {!response?.query&&<p>Nhập từ khóa để tìm trong nội dung đã lập chỉ mục.</p>}
      {response?.query&&!response.results.length&&<p>Không tìm thấy tài liệu phù hợp. Thử rút gọn từ khóa hoặc kiểm tra Agent đã lập chỉ mục tài liệu chưa.</p>}
      <div className="search-results">{response?.results.map(hit=><article className="search-result" key={hit.jobId}>
        <h3>{hit.fileName}</h3><div className="search-meta"><span>{hit.format.toUpperCase()}</span><span>{hit.state==="partial"?"Trích xuất một phần":"Đã trích xuất"}</span><span>{hit.section}</span></div>
        <p className="search-excerpt">{hit.excerpt||"Từ khóa khớp trong tên tệp hoặc tiêu đề."}</p>
        {hit.projectCandidates.length>0&&<><small>Ứng viên dự án — chỉ gợi ý, chưa tự gán:</small><div className="match-list">{hit.projectCandidates.map(candidate=><div className="match-chip" key={candidate.projectId}><strong>{candidate.name}</strong> · {candidate.score}/100<div>{candidate.reasons.join(" · ")}</div></div>)}</div></>}
        <button className="secondary" style={{marginTop:12}} onClick={()=>void openDocument(hit.jobId)}>Mở nội dung đầy đủ</button>
      </article>)}</div>
    </section>
  </>;
}
