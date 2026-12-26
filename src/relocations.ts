// Base relocations: which places have addresses in them, that are to be
// changed if the image isn't where it was made for.
import { Directory, RelocationType } from "./constants.js";
import { PEError, hex } from "./data.js";
import type { Image } from "./image.js";

export interface Relocation {
  rva: number;
  type: RelocationType;
  /** The address's lower half: only `HighAdj` has it. */
  low: number | undefined;
}

export function readRelocations(image: Image): Relocation[] {
  const directory = image.directory(Directory.BaseRelocation);
  if (!directory) return [];
  const d = image.data(directory.rva, directory.size);
  const relocations: Relocation[] = [];
  // Blocks, one for each page that has some.
  for (let at = 0; at + 8 <= d.length;) {
    const page = d.u32(at);
    const size = d.u32(at + 4);
    if (size === 0) break;
    if (size < 8)
      throw new PEError(`a block of relocations of ${size} bytes, at ${at}`);
    const end = at + size;
    for (let n = at + 8; n + 2 <= end; n += 2) {
      const entry = d.u16(n);
      const type = entry >>> 12;
      // (Those only fill blocks up.)
      if (type === RelocationType.Absolute) continue;
      let low: number | undefined;
      if (type === RelocationType.HighAdj) low = d.u16((n += 2));
      relocations.push({ rva: page + (entry & 0xfff), type, low });
    }
    at = end;
  }
  return relocations;
}

/** Changes the image for a base that's so much further up. */
export function relocate(
  bytes: Uint8Array,
  relocations: readonly Relocation[],
  delta: bigint,
): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const delta32 = Number(BigInt.asUintN(32, delta));
  for (const { rva, type } of relocations) {
    const size =
      type === RelocationType.Dir64
        ? 8
        : type === RelocationType.HighLow
          ? 4
          : 2;
    if (rva + size > bytes.length)
      throw new PEError(
        `a relocation at RVA ${hex(rva)}, past the image's end`,
      );
    switch (type) {
      case RelocationType.Dir64:
        view.setBigUint64(rva, view.getBigUint64(rva, true) + delta, true);
        break;
      case RelocationType.HighLow:
        view.setUint32(rva, view.getUint32(rva, true) + delta32, true);
        break;
      case RelocationType.High:
        view.setUint16(rva, view.getUint16(rva, true) + (delta32 >>> 16), true);
        break;
      case RelocationType.Low:
        view.setUint16(rva, view.getUint16(rva, true) + delta32, true);
        break;
      default:
        throw new PEError(
          `relocations of type ${RelocationType[type] ?? type} aren't supported`,
        );
    }
  }
}
