import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readFileSync, statSync, type BigIntStats } from "node:fs";

const maxEntries = 32;
// A change within the filesystem's timestamp granularity keeps the same ctime.
const settledAfterMs = 2_000;
const digests = new Map<string, { identity: string; digest: string }>();

const identityOf = (stat: BigIntStats) =>
  [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");

/**
 * SHA-256 of a launch artifact. The Node executable alone is over 100 MB, and
 * hashing it on every start blocks the event loop of every other run. Content
 * cannot change without a new inode or ctime, so an unchanged file is hashed once.
 */
export function artifactDigest(path: string): string {
  const cached = digests.get(path);
  if (cached && cached.identity === identityOf(statSync(path, { bigint: true }))) return cached.digest;
  const file = openSync(path, "r");
  try {
    const before = fstatSync(file, { bigint: true });
    const digest = `sha256:${createHash("sha256").update(readFileSync(file)).digest("hex")}`;
    const identity = identityOf(before);
    digests.delete(path);
    if (
      identity === identityOf(fstatSync(file, { bigint: true })) &&
      Date.now() - Number(before.ctimeMs) > settledAfterMs
    ) {
      if (digests.size >= maxEntries) digests.delete(digests.keys().next().value!);
      digests.set(path, { identity, digest });
    }
    return digest;
  } finally {
    closeSync(file);
  }
}
