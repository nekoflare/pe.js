// Resources: icons, dialogs, versions and whatever else a file carries along.
import { Directory } from "./constants.js";
import type { ResourceType } from "./constants.js";
import { Data, PEError, text } from "./data.js";
import type { Image } from "./image.js";

export interface Resource {
  readonly type: ResourceType | string;
  readonly name: number | string;
  /** A LANGID: 0x409 is US English, 0 any language. */
  readonly language: number;
  readonly codePage: number;
  readonly rva: number;
  readonly size: number;
  /** What's in it. In packed files that may be zeros, until they've unpacked themselves. */
  readonly data: Uint8Array;
}

/** Set where an offset is that of a table (or a name), not of data (or a number). */
const TABLE = 0x80000000;

export function readResources(image: Image): Resource[] {
  const directory = image.directory(Directory.Resource);
  if (!directory) return [];
  const { rva } = directory;
  /** Each entry takes 8 bytes: there can't be more, however often one's pointed to. */
  let left = image.file.length / 8;

  /** What's in a table: numbers or names, and where what they stand for is. */
  function table(at: number): { id: number | string; to: number }[] {
    const head = image.data(rva + at, 16);
    const count = head.u16(12) + head.u16(14);
    left -= count;
    if (left < 0) throw new PEError("more resources than there's room for");
    const d = image.data(rva + at + 16, 8 * count);
    return Array.from({ length: count }, (_, n) => {
      const id = d.u32(8 * n);
      return { id: id & TABLE ? name(id & ~TABLE) : id, to: d.u32(8 * n + 4) };
    });
  }
  function name(at: number): string {
    const length = image.data(rva + at, 2).u16(0);
    return image.data(rva + at + 2, 2 * length).utf16(0, length);
  }
  /** Tables of tables; what isn't as deep as it should be nobody would find. */
  const tables = (at: number) =>
    table(at)
      .filter(({ to }) => to & TABLE)
      .map(({ id, to }) => ({ id, to: to & ~TABLE }));

  const resources: Resource[] = [];
  for (const type of tables(0))
    for (const { id, to } of tables(type.to))
      for (const language of table(to)) {
        if (language.to & TABLE || typeof language.id === "string") continue;
        const d = image.data(rva + language.to, 16);
        resources.push({
          type: type.id,
          name: id,
          language: language.id,
          codePage: d.u32(8),
          rva: d.u32(0),
          size: d.u32(4),
          get data() {
            return image.bytes(this.rva, this.size);
          },
        });
      }
  return resources;
}

/** A manifest is XML, in UTF-8 unless it begins as UTF-16 does. */
export function readManifest(bytes: Uint8Array): string {
  const d = new Data(bytes);
  return d.length >= 2 && d.u16(0) === 0xfeff
    ? d.utf16(2, (d.length - 2) >> 1)
    : text(bytes);
}
