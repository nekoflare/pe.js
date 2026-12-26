// The exception directory (.pdata): where functions are, and how to unwind
// them. x86 has none; elsewhere it has every function that isn't a leaf.
import { Directory, Machine } from "./constants.js";
import { PEError, hex } from "./data.js";
import type { Image } from "./image.js";

export interface RuntimeFunction {
  /** RVAs: the function's first byte, and the first that's not its own. */
  begin: number;
  end: number;
  /**
   * How to unwind it: the RVA of that, or, on ARM, if its lower two bits
   * aren't 0, all of it.
   */
  unwind: number;
}

/** .NET's compiled code for others than Windows has their number in the machine's: macOS, FreeBSD, Linux, NetBSD, SunOS. */
const SYSTEMS = [0, 0x4644, 0xadc4, 0x7b79, 0x1993, 0x1992];

export function readExceptions(image: Image): RuntimeFunction[] {
  const directory = image.directory(Directory.Exception);
  if (!directory) return [];
  const { machine } = image.headers.file;
  const is = (...those: Machine[]): boolean =>
    SYSTEMS.some((system) => those.includes(machine ^ system));
  const d = image.data(directory.rva, directory.size);
  const entries = <T>(size: number, entry: (at: number) => T): T[] =>
    Array.from({ length: Math.floor(d.length / size) }, (_, n) =>
      entry(size * n),
    );
  if (is(Machine.Amd64))
    return entries(12, (at) => ({
      begin: d.u32(at),
      end: d.u32(at + 4),
      unwind: d.u32(at + 8),
    }));
  const thumb = is(Machine.ArmNT);
  if (!thumb && !is(Machine.Arm64))
    throw new PEError(
      `exceptions of the machine ${Machine[machine] ?? hex(machine)} aren't supported`,
    );
  return entries(8, (at) => {
    // (The lowest bit says that it's Thumb code.)
    const begin = thumb ? d.u32(at) & ~1 : d.u32(at);
    const unwind = d.u32(at + 4);
    const instructions =
      unwind & 3
        ? (unwind >>> 2) & 0x7ff
        : image.data(unwind, 4).u32(0) & 0x3ffff;
    return { begin, end: begin + instructions * (thumb ? 2 : 4), unwind };
  });
}
