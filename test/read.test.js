// What fixtures/library.c, .def and .rc say has to be what's read.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DebugType,
  Directory,
  Machine,
  PEError,
  RelocationType,
  ResourceType,
  Subsystem,
  readPE,
} from "../dist/index.js";
import { ALL, READERS, fixture } from "./fixtures.js";

const utf8 = (bytes) => new TextDecoder().decode(bytes);
const u32 = (bytes) =>
  new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);

for (const [name, machine, is64, base] of [
  ["x64.dll", Machine.Amd64, true, 0x180000000n],
  ["x86.dll", Machine.I386, false, 0x10000000n],
  ["arm64.dll", Machine.Arm64, true, 0x180000000n],
]) {
  const pe = readPE(fixture(name));

  test(`${name}: what it is`, () => {
    assert.equal(pe.machine, machine);
    assert.equal(pe.is64, is64);
    assert.equal(pe.isDll, true);
    assert.equal(pe.imageBase, base);
    assert.ok(pe.sectionAt(pe.entryPoint).executable);
    assert.equal(pe.headers.optional.dataDirectories.length, 16);
    assert.equal(pe.clr, undefined);
    assert.equal(pe.rich, undefined);
    assert.equal(pe.loadConfig, undefined);
    assert.deepEqual(pe.certificates, []);
  });

  test(`${name}: sections`, () => {
    const names = pe.sections.map((s) => s.name);
    const pdata = is64 ? [".pdata"] : [];
    assert.deepEqual(names, [
      ...[".text", ".rdata", ".data"],
      ...pdata,
      ...[".rsrc", ".reloc"],
    ]);
    const [text, , data] = pe.sections;
    assert.deepEqual(
      [text.readable, text.writable, text.executable],
      [true, false, true],
    );
    assert.deepEqual(
      [data.readable, data.writable, data.executable],
      [true, true, false],
    );
    assert.equal(data.data.length, data.fileSize);
    assert.ok(data.virtualSize > data.fileSize);
  });

  test(`${name}: exports`, () => {
    assert.equal(pe.exports.name, "library.dll");
    const names = pe.exports.functions.map((f) => f.name);
    assert.deepEqual(names, [
      undefined,
      ...["add", "allocate", "call_host", "call_late", "counter"],
      ...["next", "plus", "seventh", "sum"],
    ]);
    const add = pe.exports.find("add");
    assert.equal(pe.exports.find("plus").rva, add.rva);
    assert.equal(pe.exports.find(add.ordinal), add);
    assert.equal(pe.exports.find(20).name, undefined);
    assert.equal(pe.exports.find("hidden"), undefined);
    assert.equal(pe.exports.find(19), undefined);
    assert.equal(pe.sectionAt(add.rva).name, ".text");
    // int counter = 5
    assert.equal(u32(pe.read(pe.exports.find("counter").rva, 4)), 5);
  });

  test(`${name}: forwarders`, () => {
    const { rva, forwarder } = pe.exports.find("allocate");
    assert.equal(rva, undefined);
    assert.deepEqual(forwarder, {
      module: "NTDLL",
      name: "RtlAllocateHeap",
      ordinal: undefined,
    });
    assert.deepEqual(pe.exports.find("seventh").forwarder, {
      module: "api-ms-host-l1-1-0",
      name: undefined,
      ordinal: 7,
    });
  });

  test(`${name}: imports`, () => {
    const of = (modules) =>
      modules.map((m) => [m.name, m.functions.map((f) => f.name ?? f.ordinal)]);
    assert.deepEqual(of(pe.imports), [["HOST.dll", ["host_add", 7]]]);
    assert.deepEqual(of(pe.delayImports), [["LATE.dll", ["late_double"]]]);
    const [first, second] = pe.imports[0].functions;
    assert.equal(second.slot - first.slot, is64 ? 8 : 4);
    assert.equal(first.slot, pe.directory(Directory.ImportAddressTable).rva);
    assert.ok(pe.sectionAt(pe.delayImports[0].functions[0].slot).writable);
  });

  test(`${name}: relocations, and the image elsewhere`, () => {
    const type = is64 ? RelocationType.Dir64 : RelocationType.HighLow;
    assert.ok(pe.relocations.length > 0);
    assert.ok(pe.relocations.every((r) => r.type === type));
    const here = pe.map();
    const by = 0x12340000n;
    const there = pe.map(pe.imageBase + by);
    assert.equal(here.length, pe.headers.optional.sizeOfImage);
    // They differ where there are relocations, by so much, and in the headers' base.
    const word = (bytes, at) => {
      const view = new DataView(bytes.buffer);
      return is64
        ? view.getBigUint64(at, true)
        : BigInt(view.getUint32(at, true));
    };
    const places = pe.relocations.map((r) => r.rva);
    for (const at of [...places, pe.headers.offset + (is64 ? 48 : 52)]) {
      assert.equal(word(there, at) - word(here, at), by);
      there.set(here.subarray(at, at + (is64 ? 8 : 4)), at);
    }
    assert.deepEqual(there, here);
    // int *pointer = &counter
    const counter = pe.imageBase + BigInt(pe.exports.find("counter").rva);
    assert.ok(places.some((at) => word(here, at) === counter));
  });

  test(`${name}: resources`, () => {
    const greetings = pe.resources.filter((r) => r.name === "GREETING");
    assert.deepEqual(
      greetings.map((r) => [r.type, r.language, utf8(r.data)]),
      [
        [ResourceType.RawData, 0x407, "hallo"],
        [ResourceType.RawData, 0x409, "hello"],
      ],
    );
    assert.equal(
      pe.manifest,
      utf8(fixture("library.manifest")).replace(/\r/g, ""),
    );
  });

  test(`${name}: its version`, () => {
    const { version } = pe;
    assert.equal(version.fileVersion, "1.2.3.4");
    assert.equal(version.productVersion, "5.6.7.8");
    assert.deepEqual(
      [version.flags, version.os, version.type, version.subtype],
      [2, 0x40004, 2, 0],
    );
    assert.deepEqual(version.strings, {
      CompanyName: "Catflare",
      FileDescription: "A library to be read",
      ProductName: "Kätzchen",
      Comments: "",
    });
    assert.deepEqual(
      version.tables.map((t) => [t.language, t.codePage]),
      [
        [0x409, 1200],
        [0x407, 1200],
      ],
    );
    assert.equal(version.tables[1].strings.FileDescription, "Eine Bibliothek");
  });

  test(`${name}: thread-local storage`, () => {
    const { tls } = pe;
    const template = pe.read(tls.start, tls.end - tls.start);
    assert.equal(utf8(template), "each thread's\0");
    assert.equal(tls.sizeOfZeroFill, 16);
    assert.equal(tls.alignment, 8);
    assert.equal(tls.callbacks.length, 1);
    assert.ok(pe.sectionAt(tls.callbacks[0]).executable);
    assert.ok(pe.sectionAt(tls.index).writable);
  });

  test(`${name}: debug`, () => {
    const entry = pe.debug.find((d) => d.type === DebugType.CodeView);
    assert.equal(entry.pdb.path, "library.pdb");
    assert.equal(entry.pdb.age, 1);
    assert.match(
      entry.pdb.signature,
      /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/,
    );
    assert.equal(entry.fileOffset, pe.offsetOf(entry.rva));
  });

  test(`${name}: functions that can be unwound`, () => {
    const { rva } = pe.exports.find("call_host");
    const found = pe.exceptions.find((f) => f.begin === rva);
    if (!is64) return assert.deepEqual(pe.exceptions, []);
    // (It's followed by `call_late`, but for what's between them to align it.)
    const next = pe.exports.find("call_late").rva;
    assert.ok(found.end > rva && found.end <= next && next - found.end < 16);
  });

  test(`${name}: by RVAs`, () => {
    const data = pe.sections[2];
    // What the file has is a view of it; what it hasn't is zeros.
    const start = pe.read(data.rva, 16);
    assert.equal(start.buffer, pe.bytes.buffer);
    assert.equal(pe.offsetOf(data.rva), data.fileOffset);
    const across = pe.read(data.rva + data.fileSize - 8, 16);
    assert.equal(across.length, 16);
    assert.deepEqual(across.subarray(8), new Uint8Array(8));
    assert.equal(pe.offsetOf(data.rva + data.fileSize), undefined);
    assert.equal(pe.readString(data.rva + data.fileSize), "");
    // The headers are there, too, in no section.
    assert.equal(utf8(pe.read(0, 2)), "MZ");
    assert.equal(pe.sectionAt(0), undefined);
    assert.throws(() => pe.read(0x7fffffff, 1), PEError);
    assert.throws(() => pe.read(data.rva, 0x100000), PEError);
  });
}

test("an EXE that needs the DLL", () => {
  const exe = readPE(fixture("program.exe"));
  const dll = readPE(fixture("x64.dll"));
  assert.equal(exe.isDll, false);
  assert.equal(exe.subsystem, Subsystem.WindowsConsole);
  assert.equal(exe.exports, undefined);
  assert.equal(exe.version, undefined);
  assert.equal(exe.manifest, undefined);
  assert.equal(exe.tls, undefined);
  const [needed] = exe.imports;
  assert.equal(needed.name, dll.exports.name);
  for (const { name } of needed.functions) assert.ok(dll.exports.find(name));
  // It's /fixed: it can be where it's to be, and nowhere else.
  assert.equal(exe.map().length, exe.headers.optional.sizeOfImage);
  assert.throws(() => exe.map(0x10000), /no relocations/);
});

test("any kind of buffer", () => {
  const bytes = fixture("x64.dll");
  const shared = new Uint8Array(new SharedArrayBuffer(bytes.length));
  shared.set(bytes);
  const amid = new Uint8Array(bytes.length + 7);
  amid.set(bytes, 5);
  const everything = (buffer) => {
    const pe = readPE(buffer);
    return READERS.map((what) => pe[what]);
  };
  const expected = everything(bytes);
  for (const buffer of [
    bytes.buffer,
    shared,
    shared.buffer,
    amid.subarray(5, 5 + bytes.length),
    new DataView(amid.buffer, 5, bytes.length),
    Buffer.from(bytes),
  ])
    assert.deepEqual(everything(buffer), expected);
});

test("what was read is read once", () => {
  for (const name of ALL) {
    const pe = readPE(fixture(name));
    for (const what of READERS) assert.equal(pe[what], pe[what]);
  }
});
