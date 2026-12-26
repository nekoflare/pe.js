# pe.js

Reads PE files from a buffer, in TypeScript: Windows' EXEs, DLLs and drivers,
UEFI's applications, .NET's assemblies. It depends on nothing: no packages, no
Node.js, no DOM.

It's for looking into files, and for loading them: `map` gives back a DLL as it
would be in memory, wherever you'd like it, ready for a CPU such as
[x86-64.js](https://github.com/nekoflare/x86-64.js).

```sh
npm install portable-executable.js
```

(npm has a `pejs` already, so it's by its long name there.)

## Use

```ts
import { readFileSync } from "node:fs";
import { Machine, readPE } from "portable-executable.js";

const pe = readPE(readFileSync("library.dll")); // or any other buffer

pe.isDll; // true
pe.is64; // true: PE32+
Machine[pe.machine]; // "Amd64"

for (const { name, functions } of pe.imports)
  console.log(
    name, // "KERNEL32.dll"
    functions.map((f) => f.name ?? `#${f.ordinal}`),
  );

for (const f of pe.exports?.functions ?? [])
  console.log(f.ordinal, f.name, f.rva ?? f.forwarder);

pe.version?.strings.ProductName;
pe.debug.find((d) => d.pdb)?.pdb?.path;
```

`readPE` throws a `PEError` if it isn't given a PE file. It only reads the
headers and the sections' table; everything else is read when it's asked for,
once, and throws a `PEError` if it's broken. What's fine in the same file can
still be read.

### What's in a file

|                           |                                                                                |
| ------------------------- | ------------------------------------------------------------------------------ |
| `headers`                 | the file header and the optional header, field by field                        |
| `sections`                | names, places, rights, and `data`                                              |
| `imports`, `delayImports` | DLLs, and what of them: a `name` and a `hint`, or an `ordinal`; and its `slot` |
| `exports`                 | `functions`, and `find` by name or by ordinal; undefined if there are none     |
| `relocations`             | which addresses are in the image, and of what kind                             |
| `resources`               | all of them in a row: `type`, `name`, `language`, `data`                       |
| `version`, `manifest`     | the two resources nearly everybody wants                                       |
| `tls`                     | thread-local storage: the template, the callbacks                              |
| `loadConfig`              | the stack's cookie, Control Flow Guard's functions, SafeSEH's handlers         |
| `exceptions`              | where functions begin and end (x86-64, ARM64, ARM), and how they're unwound    |
| `debug`                   | the debug directory, with a `pdb`'s path, GUID and age                         |
| `certificates`            | signatures, as they are: PKCS #7                                               |
| `clr`                     | .NET's header                                                                  |
| `rich`                    | which of Microsoft's tools made it                                             |

Lists are empty if a file has none of something; what's not a list is
undefined.

Where something is, is an RVA: a number, relative to where the image is loaded.
That goes for what the file has as addresses, too (`tls`, `loadConfig`). Only
`imageBase`, and sizes that have 64 bits, are a `bigint`.

- `read(rva, size)` and `readString(rva)` get what's at an RVA,
- `sectionAt(rva)` says which section that's in, `offsetOf(rva)` where in the
  file.

`data` and what `read` gives back are views of your buffer, not copies, unless
there are zeros in it that the file doesn't have.

### Loading a DLL

```ts
const base = 0x400000;
const image = pe.map(base); // a Uint8Array, `sizeOfImage` long
const view = new DataView(image.buffer);

for (const { name: dll, functions } of pe.imports)
  for (const { name, ordinal, slot } of functions)
    view.setBigUint64(slot, addressOf(dll, name ?? ordinal), true); // PE32: setUint32

const entry = base + (pe.entryPoint ?? 0); // DllMain, if it has one
const add = base + (pe.exports?.find("add")?.rva ?? 0);
```

`map` puts headers and sections where they belong, and changes the addresses in
them for that base. Which pages may be written or run, `sections` say. What it
imports is yours to find: `addressOf` isn't part of this. `test/run.test.js` does
all of it, and calls the functions on x86-64.js.

An export may be a `forwarder` to another DLL's instead of having an `rva`;
`find` doesn't follow it.

## Files that lie

Whatever a file says is checked before it's believed, so a broken one gets you
a `PEError`: not garbage, nor a loop without an end. But `map` makes an image as
large as the headers say, up to 4 GiB: look at `headers.optional.sizeOfImage`
first if you don't know where a file is from.

## What there isn't

- Writing PE files, or changing them.
- Whether a signature or the checksum is right.
- How functions are unwound, but for where that's written; .NET's metadata.
- What's in icons, dialogs, string tables and the other resources.
- COFF's symbols, and the bound import directory.
- Relocations of 16-bit pieces and of instructions, but for `High` and `Low`:
  `relocations` has them, `map` throws. 32-bit ARM's DLLs have some.

## Tests

`npm test` reads three DLLs (x86-64, x86, ARM64) and an EXE made of
`test/fixtures`, breaks them in some thousand ways, and runs one.

## License

MIT
