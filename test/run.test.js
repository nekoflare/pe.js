// A DLL that's loaded by this library, on a CPU that's x86-64.js: its
// functions have to do what they did in C.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Exit, PAGE, createX86 } from "x86-64.js";
import { readPE } from "../dist/index.js";
import { fixture } from "./fixtures.js";

const BASE = 0x400000;
const HOST = 0x700000;
const STACK = 0x800000;

// What the DLL imports, in machine code.
const code = {
  host_add: [0x8d, 0x04, 0x11, 0xc3], // lea eax, [rcx + rdx]; ret
  7: [0x6b, 0xc1, 0x07, 0xc3], // imul eax, ecx, 7; ret
  late_double: [0x8d, 0x04, 0x09, 0xc3], // lea eax, [rcx + rcx]; ret
};
const RETURN = HOST + 0x800; // syscall

function load(name) {
  const pe = readPE(fixture(name));
  const image = pe.map(BASE);
  const view = new DataView(image.buffer);
  const host = new Uint8Array(PAGE);
  host.set([0x0f, 0x05], RETURN - HOST);
  let at = 0;
  for (const { functions } of [...pe.imports, ...pe.delayImports])
    for (const { name, ordinal, slot } of functions) {
      host.set(code[name ?? ordinal], at);
      view.setBigUint64(slot, BigInt(HOST + at), true);
      at += 16;
    }

  // The image, the host's page and one for the stack, in a row.
  const memory = new Uint8Array(image.length + 2 * PAGE);
  memory.set(image);
  memory.set(host, image.length);
  const cpu = createX86({
    memory: memory.buffer,
    translate(page, access) {
      const address = page * PAGE;
      if (address === HOST) return image.length;
      if (address === STACK) return image.length + PAGE;
      const s = pe.sectionAt(address - BASE);
      const may =
        s && (s.readable && 1) | (s.writable && 2) | (s.executable && 4);
      return may & access ? address - BASE : -1;
    },
  });
  const stack = new DataView(memory.buffer, image.length + PAGE);
  const call = (rva, ...args) => {
    const top = PAGE - 0x108;
    stack.setBigUint64(top, BigInt(RETURN), true);
    cpu.registers.set([args[0] ?? 0, 0, args[1] ?? 0, 0], 2); // rcx, rdx
    cpu.registers.set([STACK + top, 0], 8); // rsp
    cpu.pc = BASE + rva;
    assert.equal(
      cpu.run(() => false),
      Exit.Call,
    );
    assert.equal(cpu.pc, RETURN);
    return cpu.registers[0];
  };
  return { pe, memory, call };
}

test("a DLL's functions, called", () => {
  const { pe, memory, call } = load("x64.dll");
  const dll = (which, ...args) => call(pe.exports.find(which).rva, ...args);
  assert.equal(call(pe.entryPoint, BASE, 1), 1); // DllMain
  assert.equal(dll("add", 40, 2), 42);
  assert.equal(dll(20), 42);
  // By a pointer that was relocated, to what's 5 at first.
  assert.equal(dll("next"), 6);
  assert.equal(dll("next"), 7);
  // By what was imported: by name and by ordinal, and the delayed one.
  assert.equal(dll("call_host", 3, 4), 3 + 4 + 3 * 7);
  assert.equal(dll("call_late", 21), 43);
  // From memory: where the DLL has its zeros.
  const { rva } = pe.sections.find((s) => s.name === ".data");
  new DataView(memory.buffer).setInt32(rva + PAGE, 30, true);
  new DataView(memory.buffer).setInt32(rva + PAGE + 4, 12, true);
  assert.equal(dll("sum", BASE + rva + PAGE, 2), 42);
});
