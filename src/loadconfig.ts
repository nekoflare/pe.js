// The load configuration: what the loader is to set up, or to look after,
// for a program's defence against being taken over.
import { Directory } from "./constants.js";
import type { Image } from "./image.js";

/** What the file has none of, or what it's too old to know of, is undefined. */
export interface LoadConfig {
  timeDateStamp: number;
  /** LOAD_LIBRARY_SEARCH_...: where DLLs may come from. */
  dependentLoadFlags: number | undefined;
  /** RVA of the stack's cookie, which the loader is to make a random one. */
  securityCookie: number | undefined;
  /** RVAs of all exception handlers there are: x86 only. */
  seHandlers: number[] | undefined;
  /** IMAGE_GUARD_... */
  guardFlags: number | undefined;
  /** RVAs of the pointers to what checks (or checks and makes) an indirect call. */
  guardCheck: number | undefined;
  guardDispatch: number | undefined;
  /** RVAs of all functions that may be called indirectly. */
  guardFunctions: number[] | undefined;
}

export function readLoadConfig(image: Image): LoadConfig | undefined {
  const directory = image.directory(Directory.LoadConfig);
  if (!directory) return undefined;
  const { wide, word } = image;
  // (How long it is it says itself: in the directory there may be anything.)
  const size = image.data(directory.rva, 4).u32(0) || directory.size;
  const d = image.data(directory.rva, size);
  /** What's there in PE32+ or in PE32, if it's that long. */
  const at = (offset64: number, offset32: number, size: number) => {
    const offset = wide ? offset64 : offset32;
    return offset + size <= d.length ? offset : undefined;
  };
  const pointer = (offset64: number, offset32: number): number | undefined => {
    const offset = at(offset64, offset32, word);
    if (offset === undefined) return undefined;
    return image.rva(d.word(offset, wide)) || undefined;
  };
  /** A table of RVAs, each with some bytes of something else after it. */
  const table = (offset64: number, offset32: number, more = 0) => {
    const rva = pointer(offset64, offset32);
    const offset = at(offset64 + 8, offset32 + 4, word);
    if (rva === undefined || offset === undefined) return undefined;
    const count = Number(d.word(offset, wide));
    const rvas = image.data(rva, count * (4 + more));
    return Array.from({ length: count }, (_, n) => rvas.u32(n * (4 + more)));
  };
  const flags = at(144, 88, 4);
  const guardFlags = flags === undefined ? undefined : d.u32(flags);
  const load = at(78, 54, 2);
  return {
    timeDateStamp: d.u32(4),
    dependentLoadFlags: load === undefined ? undefined : d.u16(load),
    securityCookie: pointer(88, 60),
    seHandlers: wide ? undefined : table(96, 64),
    guardFlags,
    guardCheck: pointer(112, 72),
    guardDispatch: pointer(120, 76),
    guardFunctions: table(128, 80, (guardFlags ?? 0) >>> 28),
  };
}
