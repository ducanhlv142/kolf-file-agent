import { describe,expect,it } from "vitest";
import { parseDocument,MAX_TEXT } from "./parse";

const W="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const S="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const P="http://schemas.openxmlformats.org/presentationml/2006/main";
const A="http://schemas.openxmlformats.org/drawingml/2006/main";
const R="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>';
function crc(bytes:Buffer):number{
  let c=0xffffffff;
  for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}
  return (c^0xffffffff)>>>0;
}
// Tiny deterministic stored ZIP fixture; not an application ZIP writer.
function zip(parts:Record<string,string>):Buffer{
  const local:Buffer[]=[],central:Buffer[]=[];let offset=0;
  for(const [path,value] of Object.entries({"[Content_Types].xml":CT,...parts})){
    const name=Buffer.from(path),data=Buffer.from(value),checksum=crc(data);
    const l=Buffer.alloc(30);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt32LE(checksum,14);l.writeUInt32LE(data.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(name.length,26);
    const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt32LE(checksum,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(offset,42);
    local.push(l,name,data);central.push(c,name);offset+=l.length+name.length+data.length;
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(central.length/2,8);end.writeUInt16LE(central.length/2,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,directory,end]);
}
function pdf():Buffer{
  const content="BT /F1 12 Tf 50 700 Td (KOLF PDF fixture) Tj ET";
  const objects=[
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length "+Buffer.byteLength(content)+" >>\nstream\n"+content+"\nendstream"
  ];
  let result="%PDF-1.4\n";const offsets:number[]=[];
  objects.forEach((object,i)=>{offsets.push(Buffer.byteLength(result));result+=(i+1)+" 0 obj\n"+object+"\nendobj\n";});
  const xref=Buffer.byteLength(result);result+="xref\n0 6\n0000000000 65535 f \n";
  for(const offset of offsets)result+=String(offset).padStart(10,"0")+" 00000 n \n";
  result+="trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
  return Buffer.from(result);
}
describe("M05 local document adapters",()=>{
  it("reads UTF-8 text and Markdown headings",async()=>{
    expect((await parseDocument("a.txt",Buffer.from("Tiếng Việt"))).text).toBe("Tiếng Việt");
    expect((await parseDocument("a.md",Buffer.from("# Hồ sơ\n## Kỹ thuật"))).headings).toEqual(["Hồ sơ","Kỹ thuật"]);
  });
  it("reads UTF-16 BOM text",async()=>{
    expect((await parseDocument("a.txt",Buffer.concat([Buffer.from([255,254]),Buffer.from("KOLF","utf16le")]))).text).toBe("KOLF");
  });
  it("bounds text and marks truncation",async()=>{
    const result=await parseDocument("a.txt",Buffer.from("x".repeat(MAX_TEXT+1)));
    expect(result.text).toHaveLength(MAX_TEXT);expect(result.state).toBe("partial");
  });
  it("parses quoted CSV and embedded commas",async()=>{
    const result=await parseDocument("a.csv",Buffer.from('name,detail\r\n"foo,bar","a""b"\r\n'));
    expect(result.text).toContain('foo,bar\ta"b');
  });
  it("rejects malformed CSV and binary text",async()=>{
    expect((await parseDocument("a.csv",Buffer.from('"unfinished'))).state).toBe("error");
    expect((await parseDocument("a.txt",Buffer.from([0,255]))).state).toBe("error");
  });
  it("extracts DOCX heading and table text",async()=>{
    const bytes=zip({"word/document.xml":'<w:document xmlns:w="'+W+'"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Project Alpha</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Model A</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>'});
    const result=await parseDocument("a.docx",bytes);
    expect(result.headings).toEqual(["Project Alpha"]);expect(result.text).toContain("Model A");
  });
  it("resolves XLSX shared strings and sheet names",async()=>{
    const bytes=zip({"xl/workbook.xml":'<workbook xmlns="'+S+'" xmlns:r="'+R+'"><sheets><sheet name="Equipment" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels":'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/sharedStrings.xml":'<sst xmlns="'+S+'"><si><t>Sensor</t></si></sst>',
      "xl/worksheets/sheet1.xml":'<worksheet xmlns="'+S+'"><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1"><v>42</v></c></row></sheetData></worksheet>'});
    const result=await parseDocument("a.xlsx",bytes);expect(result.units[0]?.label).toBe("Equipment");expect(result.text).toContain("A1=Sensor");expect(result.text).toContain("B1=42");
  });
  it("extracts PPTX slide text",async()=>{
    const bytes=zip({"ppt/presentation.xml":'<p:presentation xmlns:p="'+P+'" xmlns:r="'+R+'"><p:sldIdLst><p:sldId r:id="rId2"/></p:sldIdLst></p:presentation>',
      "ppt/_rels/presentation.xml.rels":'<Relationships><Relationship Id="rId2" Target="slides/slide2.xml"/></Relationships>',
      "ppt/slides/slide2.xml":'<p:sld xmlns:p="'+P+'" xmlns:a="'+A+'"><a:p><a:r><a:t>Project meeting</a:t></a:r></a:p></p:sld>'});
    const result=await parseDocument("a.pptx",bytes);expect(result.text).toContain("Project meeting");expect(result.units[0]?.kind).toBe("slide");
  });
  it("extracts PDF page text",async()=>{
    const result=await parseDocument("a.pdf",pdf());expect(result.text).toContain("KOLF PDF fixture");expect(result.units[0]?.kind).toBe("page");
  },30000);
  it("rejects XML DTD and invalid ZIP/PDF",async()=>{
    const result=await parseDocument("a.docx",zip({"word/document.xml":'<!DOCTYPE doc [<!ENTITY x "unsafe">]><doc>&x;</doc>'}));
    expect(result.state).toBe("error");
    expect((await parseDocument("a.docx",Buffer.from("not zip"))).state).toBe("error");
    expect((await parseDocument("a.pdf",Buffer.from("not pdf"))).state).toBe("error");
  });
  it("reports unsupported formats, OCR and OLE",async()=>{
    expect((await parseDocument("a.png",Buffer.alloc(0))).warnings).toContain("ocr-not-installed");
    expect((await parseDocument("a.dwg",Buffer.alloc(0))).state).toBe("unsupported");
    expect((await parseDocument("a.docx",Buffer.from("d0cf11e0a1b11ae1","hex"))).warnings).toContain("ole-or-encrypted-office");
  });
});
