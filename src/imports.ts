// What a file needs of others: the import directory, which the loader sees to
// before anything runs, and the delayed one, which the program sees to itself.
import { Directory } from "./constants.js";
import { PEError } from "./data.js";
import type { Image } from "./image.js";

interface Imported {
  /** RVA of where the function's address belongs: 4 bytes, or 8 in PE32+. */
  slot: number;
}
export interface ImportedByName extends Imported {
  name: string;
  /** Where it may be in the other's table of names. */
  hint: number;
  ordinal: undefined;
}
export interface ImportedByOrdinal extends Imported {
  name: undefined;
  hint: undefined;
  ordinal: number;
}
export type ImportedFunction = ImportedByName | ImportedByOrdinal;

export interface ImportedModule {
  /** The DLL's name as it's written there: "KERNEL32.dll". */
  name: string;
  functions: ImportedFunction[];
}

/**
 * Reads tables of what's imported. Each function takes a word of the file, so
 * there can't be more of them than that, however often a table's pointed to.
 */
function tables(image: Image) {
  const { wide, word } = image;
  let left = image.file.length / word;
  const ordinal = wide ? 1n << 63n : 1n << 31n;
  /** `names` is where the table is, `slots` where the addresses go. */
  return (names: number, slots: number, base = 0): ImportedFunction[] => {
    const functions: ImportedFunction[] = [];
    for (let n = 0; ; n++) {
      const entry = image.data(names + n * word, word).word(0, wide);
      if (entry === 0n) return functions;
      if (--left < 0) throw new PEError("more imports than there's room for");
      const slot = slots + n * word;
      if (entry & ordinal) {
        functions.push({
          name: undefined,
          hint: undefined,
          ordinal: Number(entry & 0xffffn),
          slot,
        });
        continue;
      }
      const at = Number(entry & 0x7fffffffn) - base;
      functions.push({
        name: image.string(at + 2),
        hint: image.data(at, 2).u16(0),
        ordinal: undefined,
        slot,
      });
    }
  };
}

export function readImports(image: Image): ImportedModule[] {
  const directory = image.directory(Directory.Import);
  if (!directory) return [];
  const read = tables(image);
  const modules: ImportedModule[] = [];
  // (Its end is an entry of zeros: the directory's size is often wrong.)
  for (let at = directory.rva; ; at += 20) {
    const d = image.data(at, 20);
    const names = d.u32(0);
    const name = d.u32(12);
    const slots = d.u32(16);
    if (name === 0 || slots === 0) return modules;
    modules.push({
      name: image.string(name),
      // (Some linkers have the names only where the addresses go.)
      functions: read(names || slots, slots),
    });
  }
}

export function readDelayImports(image: Image): ImportedModule[] {
  const directory = image.directory(Directory.DelayImport);
  if (!directory) return [];
  const read = tables(image);
  const modules: ImportedModule[] = [];
  for (let at = directory.rva; ; at += 32) {
    const d = image.data(at, 32);
    if (d.u32(4) === 0) return modules;
    // (Visual C++ 6 had addresses there, not RVAs, and in the table, too.)
    const old = (d.u32(0) & 1) === 0;
    const base = old ? Number(image.headers.optional.imageBase) : 0;
    modules.push({
      name: image.string(d.u32(4) - base),
      functions: read(d.u32(16) - base, d.u32(12) - base, base),
    });
  }
}
