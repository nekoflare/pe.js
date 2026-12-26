// What a DLL has for others: functions, or data, by name and by ordinal.
import { Directory } from "./constants.js";
import { PEError } from "./data.js";
import type { Image } from "./image.js";

/** Ordinals have 16 bits. */
const MOST = 0x10000;

/** Where a function really is, if it's in another DLL. */
export interface Forwarder {
  /** That DLL's name, without its ".dll". */
  module: string;
  /** One of these two is there. */
  name: string | undefined;
  ordinal: number | undefined;
}

interface Exported {
  /** Undefined if it only has an ordinal. */
  name: string | undefined;
  ordinal: number;
}
export interface ExportedHere extends Exported {
  rva: number;
  forwarder: undefined;
}
export interface ExportedElsewhere extends Exported {
  rva: undefined;
  forwarder: Forwarder;
}
export type ExportedFunction = ExportedHere | ExportedElsewhere;

export class Exports {
  readonly #names = new Map<string, ExportedFunction>();
  readonly #ordinals = new Map<number, ExportedFunction>();

  /** @internal */
  constructor(
    /** What the DLL was called when it was made. */
    readonly name: string,
    /** By ordinal; what has several names is there once for each. */
    readonly functions: readonly ExportedFunction[],
  ) {
    for (const f of functions) {
      if (f.name !== undefined && !this.#names.has(f.name))
        this.#names.set(f.name, f);
      if (!this.#ordinals.has(f.ordinal)) this.#ordinals.set(f.ordinal, f);
    }
  }

  /** What has that name, or that ordinal: `GetProcAddress`, but for forwarders, which aren't followed. */
  find(which: string | number): ExportedFunction | undefined {
    return typeof which === "string"
      ? this.#names.get(which)
      : this.#ordinals.get(which);
  }
}

/** "NTDLL.RtlAllocateHeap", or "MFC42.#1234". */
function forwarder(to: string): Forwarder {
  const dot = to.lastIndexOf(".");
  if (dot < 0) throw new PEError(`a forwarder to nowhere: "${to}"`);
  const module = to.slice(0, dot);
  const name = to.slice(dot + 1);
  return /^#\d+$/.test(name)
    ? { module, name: undefined, ordinal: Number(name.slice(1)) }
    : { module, name, ordinal: undefined };
}

export function readExports(image: Image): Exports | undefined {
  const directory = image.directory(Directory.Export);
  if (!directory) return undefined;
  const d = image.data(directory.rva, 40);
  const base = d.u32(16);
  const count = d.u32(20);
  const named = d.u32(24);
  if (count > MOST || named > MOST)
    throw new PEError("more exports than there are ordinals");
  const addresses = image.data(d.u32(28), 4 * count);
  const names = image.data(d.u32(32), 4 * named);
  const indices = image.data(d.u32(36), 2 * named);

  const namesOf = new Map<number, string[]>();
  for (let n = 0; n < named; n++) {
    const index = indices.u16(2 * n);
    const name = image.string(names.u32(4 * n));
    const others = namesOf.get(index);
    if (others) others.push(name);
    else namesOf.set(index, [name]);
  }
  const functions: ExportedFunction[] = [];
  for (let n = 0; n < count; n++) {
    const rva = addresses.u32(4 * n);
    if (rva === 0) continue; // An ordinal nobody has.
    // An address in the directory itself is that of a forwarder's text.
    const inside = rva - directory.rva;
    const where =
      inside >= 0 && inside < directory.size
        ? { rva: undefined, forwarder: forwarder(image.string(rva)) }
        : { rva, forwarder: undefined };
    for (const name of namesOf.get(n) ?? [undefined])
      functions.push({ name, ordinal: base + n, ...where });
  }
  return new Exports(image.string(d.u32(12)), functions);
}
