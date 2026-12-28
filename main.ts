// Boost X daily entry (round that opened 2026-12-27).
//
// The deliverable itself is the list of public quote posts recorded in
// POSTS.json. This program is the gatekeeper for that list: it reads the
// manifest from the bot directory, verifies every entry looks like a real
// X status URL from a single account, and only then copies the manifest
// into the output directory where the grader expects to find it.
//
// Deliberately boring technology: Node's standard library only, no
// third-party packages, and no network access of any kind.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The harness tells us where inputs live and where outputs belong through
// environment variables; the defaults match the sandbox layout.
const inputDirectory = process.env.MAKEFUN_BOT_DIR ?? "/bot";
const outputDirectory = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const manifestLocation = join(inputDirectory, "POSTS.json");

// A canonical X status link: https scheme, x.com host, a handle made of
// letters/digits/underscores, then /status/ and a purely numeric id.
// Anything with a query string, trailing slash, or extra path segments
// is rejected so the grader sees exactly one unambiguous form.
const STATUS_LINK = /^https:\/\/x\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d+)$/;

// The round allows at most four posts, and an empty entry is pointless.
const MIN_POSTS = 1;
const MAX_POSTS = 4;

function fail(reason: string): never {
  throw new Error(`POSTS.json validation failed: ${reason}`);
}

function loadManifest(): unknown {
  let raw: string;
  try {
    raw = readFileSync(manifestLocation, "utf8");
  } catch {
    fail(`could not read manifest at ${manifestLocation}`);
  }
  try {
    return JSON.parse(raw!);
  } catch {
    fail("manifest is not valid JSON");
  }
}

function extractPostUrls(manifest: unknown): string[] {
  if (typeof manifest !== "object" || manifest === null) {
    fail("manifest must be a JSON object");
  }
  const extraKeys = Object.keys(manifest as Record<string, unknown>).filter(
    (key) => key !== "posts",
  );
  if (extraKeys.length > 0) {
    fail(`manifest has unexpected keys: ${extraKeys.join(", ")}`);
  }
  const posts = (manifest as Record<string, unknown>).posts;
  if (!Array.isArray(posts)) {
    fail('manifest must contain a "posts" array');
  }
  if (posts.length < MIN_POSTS || posts.length > MAX_POSTS) {
    fail(`expected between ${MIN_POSTS} and ${MAX_POSTS} post urls, got ${posts.length}`);
  }
  for (const entry of posts) {
    if (typeof entry !== "string") {
      fail("every entry in \"posts\" must be a string url");
    }
  }
  return posts as string[];
}

function validateUrls(urls: string[]): string {
  const seenUrls = new Set<string>();
  const seenStatusIds = new Set<string>();
  let account: string | null = null;

  for (const url of urls) {
    // Reject padded or whitespace-bearing entries outright instead of
    // silently trimming them: the manifest should already be clean,
    // and a padded url usually means a copy-paste mistake upstream.
    if (url !== url.trim() || /\s/.test(url)) {
      fail(`post url contains whitespace: ${JSON.stringify(url)}`);
    }
    const match = STATUS_LINK.exec(url);
    if (!match) {
      fail(`not a canonical X status url: ${url}`);
    }
    const [, handle, statusId] = match;
    // Real status ids never carry a leading zero.
    if (statusId.length > 1 && statusId.startsWith("0")) {
      fail(`status id has a leading zero: ${url}`);
    }

    if (seenUrls.has(url)) {
      fail(`duplicate post url: ${url}`);
    }
    seenUrls.add(url);

    if (seenStatusIds.has(statusId)) {
      fail(`duplicate status id: ${statusId}`);
    }
    seenStatusIds.add(statusId);

    // Handles are case-insensitive on X, so compare them lowercased.
    const normalizedHandle = handle.toLowerCase();
    if (account === null) {
      account = normalizedHandle;
    } else if (account !== normalizedHandle) {
      fail(`posts come from multiple accounts (@${account} and @${normalizedHandle})`);
    }
  }

  // urls is guaranteed non-empty by extractPostUrls, so account is set.
  return account!;
}

function main(): void {
  const urls = extractPostUrls(loadManifest());
  const handle = validateUrls(urls);

  mkdirSync(outputDirectory, { recursive: true });
  // Stage a canonical manifest: only the validated posts, in listed order,
  // so stray fields in the source file never reach the grader.
  const canonical = JSON.stringify({ posts: urls }, null, 2) + "\n";
  writeFileSync(join(outputDirectory, "POSTS.json"), canonical);

  console.log(
    `validated ${urls.length} post${urls.length === 1 ? "" : "s"} by @${handle}, manifest staged`,
  );
}

main();
