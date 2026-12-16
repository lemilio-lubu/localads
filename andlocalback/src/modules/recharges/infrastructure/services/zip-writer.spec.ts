import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { StoredZipWriter } from "./zip-writer";

function readZip(zip: Uint8Array) {
  const buffer = Buffer.from(zip);
  const end = buffer.length - 22;
  expect(buffer.readUInt32LE(end)).toBe(0x06054b50);
  const count = buffer.readUInt16LE(end + 10);
  let cursor = buffer.readUInt32LE(end + 16);
  const files: { name: string; content: Buffer; crc: number; utf8: boolean; date: number; time: number }[] = [];
  for (let index = 0; index < count; index++) {
    expect(buffer.readUInt32LE(cursor)).toBe(0x02014b50);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const offset = buffer.readUInt32LE(cursor + 42);
    const size = buffer.readUInt32LE(offset + 22);
    const localName = buffer.readUInt16LE(offset + 26);
    files.push({
      name: buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8"),
      content: buffer.subarray(offset + 30 + localName, offset + 30 + localName + size),
      crc: buffer.readUInt32LE(offset + 14),
      utf8: (buffer.readUInt16LE(offset + 6) & 0x0800) !== 0,
      date: buffer.readUInt16LE(offset + 12),
      time: buffer.readUInt16LE(offset + 10),
    });
    cursor += 46 + nameLength;
  }
  return files;
}

describe("StoredZipWriter", () => {
  const writer = new StoredZipWriter();
  const at = new Date("2026-12-14T03:04:06.000Z");

  it("con un archivo devuelve los mismos bytes, su CRC y la fecha de Ecuador", () => {
    const content = new Uint8Array([37, 80, 68, 70, 0, 255]);
    const [file] = readZip(writer.write([{ name: "factura-001-001-000000431.pdf", content }], at));
    expect(file).toMatchObject({ name: "factura-001-001-000000431.pdf", crc: crc32(content), utf8: true });
    expect([...file!.content]).toEqual([...content]);
    expect(file!.date).toBe(((2026 - 1980) << 9) | (12 << 5) | 13);
    expect(file!.time).toBe((22 << 11) | (4 << 5) | 3);
  });

  it("con varios archivos y nombres con tildes los guarda en orden", () => {
    const entries = [
      { name: "factura-1.pdf", content: new TextEncoder().encode("uno") },
      { name: "resumen-pago-Cumbayá.pdf", content: new TextEncoder().encode("dos, más largo") },
      { name: "vacío.pdf", content: new Uint8Array() },
    ];
    const files = readZip(writer.write(entries, at));
    expect(files.map((file) => file.name)).toEqual(entries.map((entry) => entry.name));
    files.forEach((file, index) => {
      expect(file.content.toString()).toBe(Buffer.from(entries[index]!.content).toString());
      expect(file.crc).toBe(crc32(entries[index]!.content));
    });
  });

  it("lo abre una herramienta de zip estándar", () => {
    const folder = mkdtempSync(join(tmpdir(), "zip-writer-"));
    const path = join(folder, "pago.zip");
    writeFileSync(path, writer.write([{ name: "factura-ñ.pdf", content: new TextEncoder().encode("hola") }, { name: "b.pdf", content: new Uint8Array([1, 2, 3]) }], at));
    let listing: string;
    try {
      listing = execFileSync("unzip", ["-t", path], { encoding: "utf8" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    expect(listing).toContain("No errors detected");
    expect(readFileSync(path).length).toBeGreaterThan(0);
  });
});
