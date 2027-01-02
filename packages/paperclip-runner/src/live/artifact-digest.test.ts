import { createHash } from "node:crypto";
import fs from "node:fs";
import { mkdtemp, rename, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => ({ count: 0 }));
vi.mock("node:fs", async (load) => {
  const actual = await load<typeof import("node:fs")>();
  return { ...actual, readFileSync: (...args: Parameters<typeof actual.readFileSync>) => {
    reads.count += 1;
    return actual.readFileSync(...args);
  } };
});
const { artifactDigest } = await import("./artifact-digest.js");

const sha = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`;
let root: string, path: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "paperclip-artifact-digest-"));
  path = join(root, "artifact");
  await writeFile(path, "first");
  reads.count = 0;
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(root, { recursive: true, force: true });
});
const settle = () => vi.useFakeTimers({ now: Date.now() + 10_000, toFake: ["Date"] });

it("hashes an unchanged artifact once", () => {
  settle();
  expect(artifactDigest(path)).toBe(sha("first"));
  expect(artifactDigest(path)).toBe(sha("first"));
  expect(reads.count).toBe(1);
});

it("rehashes an artifact edited in place with the same size and mtime", async () => {
  settle();
  const { atime, mtime } = fs.statSync(path);
  expect(artifactDigest(path)).toBe(sha("first"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  await writeFile(path, "other");
  await utimes(path, atime, mtime);
  expect(artifactDigest(path)).toBe(sha("other"));
});

it("rehashes a replaced artifact", async () => {
  settle();
  expect(artifactDigest(path)).toBe(sha("first"));
  await writeFile(`${path}.next`, "other");
  await rename(`${path}.next`, path);
  expect(artifactDigest(path)).toBe(sha("other"));
});

it("does not remember an artifact that has only just been written", () => {
  artifactDigest(path);
  artifactDigest(path);
  expect(reads.count).toBe(2);
});

it("reports a missing artifact even after it was hashed", async () => {
  settle();
  artifactDigest(path);
  await rm(path);
  expect(() => artifactDigest(path)).toThrow(/ENOENT/);
});
