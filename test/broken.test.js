// Files that are wrong, or odd: what's thrown is a PEError, soon, and only
// where something's broken.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Directory, PEError, RelocationType, readPE } from "../dist/index.js";
import { ALL, READERS, fixture } from "./fixtures.js";

/** A file to be changed: its bytes, and where things are in them. */
function change(name) {
  const bytes = fixture(name);
  const view = new DataView(bytes.buffer);
  const pe = readPE(bytes.slice());
  const directories = pe.headers.offset + 24 + (pe.is64 ? 112 : 96);
  return {
    bytes,
    pe,
    get: (at) => view.getUint32(at, true),
    set: (at, value) => view.setUint32(at, value, true),
    directory: (which) => directories + 8 * which,
    /** Where in the file a directory's data is. */
    data: (which) => pe.offsetOf(pe.directory(which).rva),
  };
}

/** Asks for everything: each may only throw a PEError. */
function everything(bytes) {
  const allowed = (f) => {
    try {
      return f();
    } catch (e) {
      if (!(e instanceof PEError)) throw e;
    }
  };
  const pe = allowed(() => readPE(bytes));
  if (!pe) return;
  for (const what of READERS) allowed(() => pe[what]);
  for (const r of allowed(() => pe.resources) ?? []) allowed(() => r.data);
  for (const d of allowed(() => pe.debug) ?? []) allowed(() => [d.data, d.pdb]);
  if (pe.headers.optional.sizeOfImage < 1 << 24) allowed(() => pe.map(0x10000));
}

test("what isn't a PE file", () => {
  const dos = new Uint8Array(64);
  dos.set([0x4d, 0x5a]);
  const elf = new Uint8Array(256);
  elf.set([0x7f, 0x45, 0x4c, 0x46]);
  for (const bytes of [new Uint8Array(0), dos.subarray(0, 2), dos, elf])
    assert.throws(() => readPE(bytes), {
      name: "PEError",
      message: /not a PE/,
    });
});

test("files cut off anywhere", () => {
  for (const name of ALL) {
    const bytes = fixture(name);
    for (let n = 0; n < bytes.length; n += n < 1024 ? 1 : 13)
      everything(bytes.slice(0, n));
  }
});

test("files with something wrong in them", () => {
  let seed = 1;
  const random = (below) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return Math.floor((seed / 2 ** 32) * below);
  };
  const VALUES = [0, 1, 0x7f, 0x80, 0xff];
  for (const name of ALL) {
    const original = fixture(name);
    for (let n = 0; n < 5000; n++) {
      const bytes = original.slice();
      // Half of them in the headers, where most depends on it.
      const end = n % 2 ? 1024 : bytes.length;
      for (let left = 1 + random(4); left > 0; left--) {
        const at = random(end);
        const value = VALUES[random(VALUES.length)];
        bytes.fill(value, at, at + (random(2) ? 1 : 4));
      }
      everything(bytes);
    }
  }
});

test("what's broken in one place is only broken there", () => {
  const { bytes, set, directory } = change("x64.dll");
  set(directory(Directory.Import), 0x7ffff000);
  const pe = readPE(bytes);
  assert.throws(() => pe.imports, PEError);
  assert.throws(() => pe.imports, PEError); // Still.
  assert.equal(pe.exports.name, "library.dll");
  assert.equal(pe.version.fileVersion, "1.2.3.4");
});

test("tables that would be larger than the file", () => {
  const exports = change("x64.dll");
  exports.set(exports.data(Directory.Export) + 20, 0xffffffff);
  assert.throws(() => readPE(exports.bytes).exports, PEError);

  // A resource directory whose tables are all itself.
  const loop = change("x64.dll");
  const at = loop.data(Directory.Resource);
  const count = 0x30;
  loop.set(at + 12, count << 16);
  for (let n = 0; n < count; n++) {
    loop.set(at + 16 + 8 * n, n);
    loop.set(at + 20 + 8 * n, 0x80000000);
  }
  assert.throws(() => readPE(loop.bytes).resources, /room for/);
});

test("imports without a table of names of their own", () => {
  const { bytes, set, data, pe } = change("x86.dll");
  set(data(Directory.Import), 0);
  assert.deepEqual(readPE(bytes).imports, pe.imports);
});

test("delayed imports as Visual C++ 6 had them, by addresses", () => {
  const { bytes, get, set, data, pe } = change("x86.dll");
  const base = Number(pe.imageBase);
  const at = data(Directory.DelayImport);
  const names = pe.offsetOf(get(at + 16));
  set(at, 0);
  for (const field of [4, 8, 12, 16]) set(at + field, get(at + field) + base);
  set(names, get(names) + base);
  assert.deepEqual(readPE(bytes).delayImports, pe.delayImports);
});

test("relocations of halves of addresses", () => {
  const { bytes, data, pe } = change("x86.dll");
  const view = new DataView(bytes.buffer);
  const at = data(Directory.BaseRelocation) + 8;
  const [{ rva }] = pe.relocations;
  const was = new DataView(pe.map().buffer).getUint32(rva, true);
  const by = 0x12345678;
  const now = (type) => {
    view.setUint16(at, (type << 12) | (rva & 0xfff), true);
    const image = readPE(bytes).map(pe.imageBase + BigInt(by));
    return new DataView(image.buffer).getUint32(rva, true);
  };
  const { HighLow, High, Low, ThumbMov32 } = RelocationType;
  assert.equal(now(HighLow), (was + by) >>> 0);
  const half = (n) => n & 0xffff;
  const upper = was & 0xffff0000;
  assert.equal(now(High), (upper | half(was + 0x1234)) >>> 0);
  assert.equal(now(Low), (upper | half(was + 0x5678)) >>> 0);
  assert.throws(() => now(ThumbMov32), /ThumbMov32 aren't supported/);
});

test("names that aren't UTF-8 stay apart", () => {
  const { bytes, pe } = change("x64.dll");
  const d = readPE(bytes);
  const table = pe.offsetOf(pe.directory(Directory.Export).rva) + 32;
  const view = new DataView(bytes.buffer);
  const names = pe.offsetOf(view.getUint32(table, true));
  // "add" becomes "\xe4dd", which is Latin-1's "ädd".
  bytes[pe.offsetOf(view.getUint32(names, true))] = 0xe4;
  assert.ok(d.exports.find("\xe4dd"));
});

test("a base the image doesn't fit at", () => {
  const dll = readPE(fixture("x86.dll"));
  assert.throws(() => dll.map(0xfffff000), /wouldn't fit/);
  assert.throws(() => dll.map(-1), /wouldn't fit/);
});
