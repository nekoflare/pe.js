// Thread-local storage: what each thread gets a copy of, and what's called
// when threads come and go (and, before the entry point, when all begins).
import { Directory } from "./constants.js";
import type { Image } from "./image.js";

/** All of these are RVAs, though the file has addresses. */
export interface Tls {
  /** From there to `end` is what a thread's copy begins as. */
  start: number;
  end: number;
  /** How many zeros come after that. */
  sizeOfZeroFill: number;
  /** Where the loader writes which index the module has got. */
  index: number;
  /** Functions, called as `DllMain` is. */
  callbacks: number[];
  /** Of a thread's copy, in bytes, if the file says so. */
  alignment: number | undefined;
}

export function readTls(image: Image): Tls | undefined {
  const directory = image.directory(Directory.Tls);
  if (!directory) return undefined;
  const { wide, word } = image;
  const d = image.data(directory.rva, 4 * word + 8);
  const rva = (n: number): number => image.rva(d.word(n * word, wide));
  const callbacks: number[] = [];
  const table = rva(3);
  if (table !== 0)
    for (let at = table; ; at += word) {
      const callback = image.data(at, word).word(0, wide);
      if (callback === 0n) break;
      callbacks.push(image.rva(callback));
    }
  const alignment = (d.u32(4 * word + 4) >>> 20) & 15;
  return {
    start: rva(0),
    end: rva(1),
    sizeOfZeroFill: d.u32(4 * word),
    index: rva(2),
    callbacks,
    alignment: alignment ? 1 << (alignment - 1) : undefined,
  };
}
