import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

const REPOSITORY = "ait-app/ait";
const CACHE = path.resolve(import.meta.dirname, "../.cache");

type Release = { tag_name: string; assets: { name: string; browser_download_url: string }[] };

function curl(url: string, args: string[] = []): Buffer {
  const auth = process.env.GITHUB_TOKEN ? ["-H", `Authorization: Bearer ${process.env.GITHUB_TOKEN}`] : [];
  return execFileSync("curl", ["-fsSL", "--retry", "3", ...auth, ...args, url], {
    maxBuffer: 64 * 1024 * 1024,
  });
}

/**
 * Finds the app the journeys drive, the way a user gets it: the Linux desktop tarball of a
 * published release (AIT_RELEASE, a tag or "latest"), checked against the release's SHA256SUMS.
 * AIT_APP points at an already-installed `Ait.bin` instead.
 */
export default async function resolveRelease() {
  if (process.env.AIT_APP) {
    if (!existsSync(process.env.AIT_APP)) throw new Error(`AIT_APP does not exist: ${process.env.AIT_APP}`);
    process.env.AIT_RELEASE_VERSION ??= "local";
    return;
  }
  const requested = process.env.AIT_RELEASE || "latest";
  const endpoint = requested === "latest" ? "latest" : `tags/${requested}`;
  const release = JSON.parse(
    curl(`https://api.github.com/repos/${REPOSITORY}/releases/${endpoint}`).toString(),
  ) as Release;
  const tarball = release.assets.find((asset) => /^Ait-[0-9][^-]*-linux-x64\.tar\.gz$/.test(asset.name));
  const sums = release.assets.find((asset) => asset.name === "SHA256SUMS");
  if (!tarball || !sums) throw new Error(`${release.tag_name} has no Linux desktop tarball or SHA256SUMS`);

  const directory = path.join(CACHE, release.tag_name);
  const app = path.join(directory, tarball.name.replace(/\.tar\.gz$/, ""), "Ait.bin");
  if (!existsSync(app)) {
    rmSync(directory, { recursive: true, force: true });
    mkdirSync(directory, { recursive: true });
    const archive = path.join(directory, tarball.name);
    console.log(`[release] downloading ${tarball.name}`);
    curl(tarball.browser_download_url, ["-o", archive]);
    const expected = curl(sums.browser_download_url)
      .toString()
      .split("\n")
      .map((line) => line.trim().split(/\s+/))
      .find(([, name]) => name?.replace(/^\*/, "") === tarball.name)?.[0];
    const actual = createHash("sha256").update(readFileSync(archive)).digest("hex");
    if (expected !== actual) throw new Error(`${tarball.name} checksum ${actual} does not match ${expected}`);
    execFileSync("tar", ["-xzf", archive, "-C", directory]);
    rmSync(archive);
    if (!existsSync(app)) throw new Error(`${tarball.name} has no Ait.bin: ${readdirSync(directory).join(", ")}`);
  }
  process.env.AIT_APP = app;
  process.env.AIT_RELEASE_VERSION = release.tag_name;
  console.log(`[release] testing ${release.tag_name}: ${app}`);
}
