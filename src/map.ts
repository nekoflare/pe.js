// The image as the loader would have it in memory.
import { FileFlags } from "./constants.js";
import { PEError, hex } from "./data.js";
import type { Image } from "./image.js";
import { relocate } from "./relocations.js";
import type { Relocation } from "./relocations.js";

export function mapImage(
  image: Image,
  relocations: () => readonly Relocation[],
  base: bigint,
): Uint8Array {
  const { file, optional, offset } = image.headers;
  const { imageBase, sizeOfImage, sizeOfHeaders } = optional;
  if (base < 0n || base + BigInt(sizeOfImage) > 1n << (image.wide ? 64n : 32n))
    throw new PEError(`the image can't be at ${hex(base)}: it wouldn't fit`);
  const bytes = new Uint8Array(sizeOfImage);
  bytes.set(image.file.slice(0, Math.min(sizeOfHeaders, sizeOfImage)));
  for (const { name, rva, data } of image.sections) {
    if (rva + data.length > sizeOfImage)
      throw new PEError(`the section ${name} is past the image's end`);
    bytes.set(data, rva);
  }
  if (base === imageBase) return bytes;
  if (file.characteristics & FileFlags.RelocationsStripped)
    throw new PEError(
      `the image can only be at ${hex(imageBase)}: it has no relocations`,
    );
  relocate(bytes, relocations(), base - imageBase);
  // (Its headers say where it is, as they do in Windows.)
  const view = new DataView(bytes.buffer);
  if (image.wide) view.setBigUint64(offset + 24 + 24, base, true);
  else view.setUint32(offset + 24 + 28, Number(base), true);
  return bytes;
}
