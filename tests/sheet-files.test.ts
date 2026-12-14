import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { columnName, crc32, guardFormula, sheetNames, toCsv, toXlsx, zip } from "../src/lib/sheet-files";

/** Reads a zip back through its central directory, checking each file's CRC and sizes. */
function unzip(buf: Buffer): Map<string, string> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, "end of central directory");
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const packedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = method === 8 ? inflateRawSync(buf.subarray(start, start + packedSize)) : buf.subarray(start, start + packedSize);
    assert.equal(data.length, size, `${name}: size`);
    assert.equal(crc32(data), crc, `${name}: crc`);
    out.set(name, data.toString("utf8"));
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

test("crc32 and zip: the known check value, files read back whole", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  const files = unzip(zip([{ name: "a.txt", data: Buffer.from("مرحبا ".repeat(50)) }, { name: "b/c.xml", data: Buffer.from("<x/>") }]));
  assert.deepEqual([...files.keys()], ["a.txt", "b/c.xml"]);
  assert.equal(files.get("a.txt"), "مرحبا ".repeat(50));
  assert.equal(files.get("b/c.xml"), "<x/>");
});

test("csv: a byte order mark, quoting, dates as days, numbers as numbers, formulas written as text", () => {
  const csv = toCsv(["الاسم", "العدد", "التاريخ"], [
    ["سلمى، وليد", 3, new Date(Date.UTC(2026, 11, 14))],
    ['قال "نعم"', -2, null],
    ["=HYPERLINK(\"x\")", 0, undefined],
    ["+961 3 555 111", 1, ""],
    ["@SUM(A1)", Number.NaN, "-1"],
  ]);
  assert.deepEqual([...csv.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const lines = csv.subarray(3).toString("utf8").split("\r\n");
  assert.equal(lines[0], "الاسم,العدد,التاريخ");
  assert.equal(lines[1], "سلمى، وليد,3,2026-12-14", "the Arabic comma is not the separator");
  assert.equal(lines[2], '"قال ""نعم""",-2,');
  assert.equal(lines[3], `"'=HYPERLINK(""x"")",0,`);
  assert.equal(lines[4], "'+961 3 555 111,1,");
  assert.equal(lines[5], "'@SUM(A1),,'-1");
  assert.equal(lines[6], "");
  assert.equal(guardFormula("عادي"), "عادي");
  assert.equal(guardFormula("\tx"), "'\tx");
});

test("xlsx: the parts, right to left, header bold and frozen, text escaped, dates as Excel days", () => {
  const book = toXlsx([
    { name: "الفوج اليوم", rtl: true, header: ["الوحدة", "العدد", "منذ"], rows: [["قطيع <الكوالا> & co", 12, new Date(Date.UTC(2026, 8, 1))], [null, 0, null]] },
    { name: "معلومات", header: ["", ""], rows: [["التقرير", "=1+1"]] },
  ]);
  const files = unzip(book);
  for (const part of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) {
    assert.ok(files.has(part), part);
  }
  const s1 = files.get("xl/worksheets/sheet1.xml")!;
  assert.match(s1, /<sheetView workbookViewId="0" rightToLeft="1">/);
  assert.match(s1, /state="frozen"/);
  assert.match(s1, /<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">الوحدة<\/t>/);
  assert.match(s1, /قطيع &lt;الكوالا&gt; &amp; co/);
  assert.match(s1, /<c r="B2"><v>12<\/v><\/c>/);
  // 2026-09-01 is Excel day 46266.
  assert.match(s1, /<c r="C2" s="2"><v>46266<\/v><\/c>/);
  assert.match(s1, /<c r="B3"><v>0<\/v><\/c>/);
  assert.doesNotMatch(s1, /<f>/);
  const s2 = files.get("xl/worksheets/sheet2.xml")!;
  assert.doesNotMatch(s2, /rightToLeft/);
  assert.match(s2, /<t xml:space="preserve">=1\+1<\/t>/, "a text starting with = stays text");
  assert.match(files.get("xl/workbook.xml")!, /<sheet name="الفوج اليوم" sheetId="1" r:id="rId1"\/><sheet name="معلومات" sheetId="2" r:id="rId2"\/>/);
  assert.match(files.get("xl/styles.xml")!, /formatCode="yyyy-mm-dd"/);
  assert.deepEqual(toXlsx([{ name: "x", header: ["a"], rows: [] }]), toXlsx([{ name: "x", header: ["a"], rows: [] }]), "same input, same bytes");
});

test("xlsx: column letters and sheet names Excel accepts", () => {
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(columnName), ["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  assert.deepEqual(sheetNames(["أ/ب:ج", "", "طويل ".repeat(10), "طويل ".repeat(10), "معلومات", "معلومات"]), [
    "أ ب ج",
    "ورقة 2",
    "طويل ".repeat(10).trim().slice(0, 31),
    `${"طويل ".repeat(10).trim().slice(0, 29)} 2`,
    "معلومات",
    "معلومات 2",
  ]);
  for (const n of sheetNames(["x".repeat(40), "x".repeat(40), "x".repeat(40)])) assert.ok(n.length <= 31);
  assert.throws(() => toXlsx([]));
});
