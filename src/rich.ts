// The "Rich" header: which of Microsoft's tools made a file. It's between the
// DOS program and the headers, and nobody has ever documented it.
import type { Image } from "./image.js";

export interface RichHeader {
  /** What the rest is XORed with: a checksum of it, and of the DOS program. */
  key: number;
  tools: {
    /** What it is: a compiler, the linker, an import library... */
    product: number;
    build: number;
    /** How many of the files that were linked are its. */
    count: number;
  }[];
}

const RICH = 0x68636952;
const DANS = 0x536e6144;

export function readRich({ file, headers }: Image): RichHeader | undefined {
  let end = headers.offset - 8;
  end -= end % 4;
  while (end >= 64 && file.u32(end) !== RICH) end -= 4;
  if (end < 64) return undefined;
  const key = file.u32(end + 4);
  const word = (at: number): number => (file.u32(at) ^ key) >>> 0;
  let start = end - 4;
  while (start >= 64 && word(start) !== DANS) start -= 4;
  if (start < 64) return undefined;
  const tools: RichHeader["tools"] = [];
  // (Three words of nothing come first.)
  for (let at = start + 16; at + 8 <= end; at += 8) {
    const id = word(at);
    tools.push({ product: id >>> 16, build: id & 0xffff, count: word(at + 4) });
  }
  return { key, tools };
}
