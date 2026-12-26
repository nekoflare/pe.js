// The files the tests read (see fixtures/build.sh).
import { readFileSync } from "node:fs";

/** A copy of one, to be broken as one likes. */
export const fixture = (name) =>
  new Uint8Array(readFileSync(new URL(`fixtures/${name}`, import.meta.url)));

export const ALL = ["x64.dll", "x86.dll", "arm64.dll", "program.exe"];

/** Everything there is to ask a file for. */
export const READERS = [
  ...["imports", "delayImports", "exports", "relocations", "resources"],
  ...["version", "manifest", "tls", "loadConfig", "exceptions", "debug"],
  ...["certificates", "clr", "rich"],
];
