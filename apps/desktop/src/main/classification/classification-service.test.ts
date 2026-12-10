import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { mkdtempSync,rmSync,readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClassificationService } from "./classification-service";
import { ClassificationStore } from "./classification-store";
import type { IntakeJob, ParsedDocument, ProjectView, RoutedGenerateResult } from "../../shared/contracts";
import type { RouterService } from "../providers/router-service";
const sha="a".repeat(64),jobId="11111111-1111-4111-8111-111111111111";
const document:ParsedDocument={format:"docx",state:"ok",text:"Project AWOS-04 technical report. Sensor calibration results for runway equipment. Version 2.0.",headings:["AWOS-04 technical report"],units:[{label:"Document body",kind:"document",start:0,end:95}],warnings:[]};
const project:ProjectView={id:"22222222-2222-4222-8222-222222222222",rootId:"workspace-1",name:"AWOS-04",folderName:"AWOS-04",description:"Airport weather observing system",aliases:["AWOS04"],keywords:["sensor","runway"],folders:["Technical"],archived:false,createdAt:"2026-01-01",updatedAt:"2026-01-01",revision:1,workspacePath:"C:/Workspace",workspaceAvailable:true};
const job:IntakeJob={id:jobId,rootId:"inbox-1",name:"AWOS04_Report.docx",size:1024,signature:"sig-1",detectedAt:new Date().toISOString(),state:"queued",fingerprint:{state:"hashed",sha256:sha,attempts:1,hashedAt:new Date().toISOString()},document:{format:"docx",state:"ok",sha256:sha,parserVersion:1,chars:document.text.length,unitCount:1,warnings:[],extractedAt:new Date().toISOString()}};
const raw={documentType:"technical_specification",title:"AWOS-04 technical report",summary:"Sensor calibration results for airport runway equipment.",documentDate:null,versionLabel:"2.0",topics:["AWOS","sensor calibration"],projectCandidates:[{projectId:project.id,confidence:94,reason:"The project alias and technical subject match.",evidence:["Sensor calibration results"]}],suggestedNewProject:null,confidence:91,evidence:[{field:"title",quote:"Project AWOS-04 technical report"},{field:"version",quote:"Version 2.0"}]};
let dir:string,store:ClassificationStore,context:()=>Promise<{job:IntakeJob;document:ParsedDocument;projects:ProjectView[]}>,generate:ReturnType<typeof vi.fn>,service:ClassificationService,baseResult:RoutedGenerateResult;
beforeEach(()=>{
  dir=mkdtempSync(join(tmpdir(),"kolf-classification-service-"));store=new ClassificationStore(join(dir,"history.json"));
  context=async()=>({job,document,projects:[project]});
  baseResult={preview:{profile:"local",providerId:"ollama",model:"llama-test",allowed:true,blockReason:null,estimatedInputTokens:100,maxOutputTokens:1400,estimatedCostUsd:0,preflightCostUsd:0,dailySpentUsd:0,monthlySpentUsd:0,dailyBudgetUsd:0,monthlyBudgetUsd:0},
    response:{providerId:"ollama",model:"llama-test",text:JSON.stringify(raw),usage:{inputTokens:100,outputTokens:80},latencyMs:10},
    usage:{id:"usage-1",createdAt:new Date().toISOString(),profile:"local",providerId:"ollama",model:"llama-test",inputTokens:100,outputTokens:80,costUsd:0,costSource:"local",status:"succeeded",latencyMs:10}};
  generate=vi.fn(async()=>baseResult);
  service=new ClassificationService({generate} as unknown as RouterService,store,async id=>{if(id!==jobId)throw new Error("not found");return context();});
});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));
describe("ClassificationService",()=>{
  it("produces evidence-backed output and persists only classification metadata",async()=>{
    const result=await service.classify(jobId,"local");
    expect(result.classification).toMatchObject({documentType:"technical_specification",confidence:91,providerId:"ollama"});
    expect(result.classification.projectCandidates[0]).toMatchObject({projectId:project.id,name:"AWOS-04",confidence:94});
    expect(result.classification.evidence).toHaveLength(2);
    expect(store.get(jobId,"inbox-1",sha)?.title).toBe("AWOS-04 technical report");
    expect(readFileSync(join(dir,"history.json"),"utf8")).not.toContain(document.text);
    expect(generate).toHaveBeenCalledOnce();
  });
  it("passes a strict structured-output schema and user-selected profile to the router",async()=>{
    await service.classify(jobId,"local");
    const args=generate.mock.calls[0] as unknown[];
    expect(args[0]).toMatchObject({profile:"local",maxOutputTokens:1400});
    expect(args[1]).toMatchObject({type:"object",additionalProperties:false});
  });
  it("drops unknown project IDs and fabricated evidence quotes",async()=>{
    const altered={...raw,projectCandidates:[{...raw.projectCandidates[0],projectId:"33333333-3333-4333-8333-333333333333",evidence:["not in the document"]}],evidence:[{field:"project",quote:"fabricated statement"}]};
    generate.mockResolvedValueOnce({...baseResult,response:{...baseResult.response,text:JSON.stringify(altered)}});
    const result=await service.classify(jobId,"local");
    expect(result.classification.projectCandidates).toEqual([]);
    expect(result.classification.evidence).toEqual([]);
    expect(result.classification.confidence).toBeLessThanOrEqual(30);
    expect(result.classification.warnings).toContain("no-verifiable-evidence");
  });
  it("rejects malformed model output without persisting a result",async()=>{
    generate.mockResolvedValueOnce({...baseResult,response:{...baseResult.response,text:"not json"}});
    await expect(service.classify(jobId,"local")).rejects.toThrow(/invalid JSON/i);
    expect(store.get(jobId,"inbox-1",sha)).toBeUndefined();
  });
  it("discards a result if the source changes during inference",async()=>{
    let calls=0;
    context=async()=>({job:calls++===0?job:{...job,signature:"sig-2",fingerprint:{state:"hashed",sha256:"b".repeat(64),attempts:1,hashedAt:new Date().toISOString()}},document,projects:[project]});
    service=new ClassificationService({generate} as unknown as RouterService,store,async()=>context());
    await expect(service.classify(jobId,"local")).rejects.toThrow(/changed while classification/i);
    expect(store.get(jobId,"inbox-1",sha)).toBeUndefined();
  });
  it("rejects concurrent duplicate classifications for the same file",async()=>{
    let release!:()=>void;const wait=new Promise<void>(resolve=>{release=resolve;});
    const original=generate.getMockImplementation();
    generate.mockImplementationOnce(async()=>{await wait;if(!original)throw new Error("missing mock");return original();});
    const first=service.classify(jobId,"local");
    await expect(service.classify(jobId,"local")).rejects.toThrow(/already being classified/i);
    release();await first;
  });
});
