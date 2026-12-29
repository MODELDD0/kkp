import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const SUBPATH = "/gitadora-chart-viewer";

const FORBIDDEN_EXTENSIONS = new Set([
  ".wav", ".mp3", ".ogg", ".flac", ".m4a", ".va3", ".ifs", ".xa",
  ".mp4", ".wmv", ".avi", ".mkv", ".webm",
  ".exe", ".dll", ".so", ".apk", ".aab",
  ".mdb", ".xml", ".env", ".pem", ".key",
]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  // Match GitHub Pages behavior: .gz is served as raw application/gzip without Content-Encoding.
  ".gz": "application/gzip",
};

async function walkFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(full)));
    } else {
      files.push(full);
    }
  }
  return files;
}

async function gunzipJson(arrayBuffer) {
  const stream = new Blob([arrayBuffer]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}

async function main() {
  const allFiles = await walkFiles(DIST);
  let totalBytes = 0;
  let maxFileBytes = 0;
  let maxFilePath = "";
  const forbiddenFound = [];

  for (const file of allFiles) {
    const info = await stat(file);
    totalBytes += info.size;
    if (info.size > maxFileBytes) {
      maxFileBytes = info.size;
      maxFilePath = path.relative(DIST, file);
    }
    const ext = path.extname(file).toLowerCase();
    if (FORBIDDEN_EXTENSIONS.has(ext) || path.basename(file).startsWith(".env")) {
      forbiddenFound.push(path.relative(DIST, file));
    }
  }

  assert.equal(forbiddenFound.length, 0, `Forbidden files found in dist: ${forbiddenFound.join(", ")}`);
  assert.ok(totalBytes < 100 * 1024 * 1024, `Site size unexpectedly large: ${totalBytes} bytes`);
  assert.ok(maxFileBytes < 10 * 1024 * 1024, `Single file unexpectedly large: ${maxFilePath} (${maxFileBytes} bytes)`);

  // Check .nojekyll and relative paths in index.html
  await stat(path.join(DIST, ".nojekyll"));
  const indexHtml = await readFile(path.join(DIST, "index.html"), "utf8");
  assert.ok(!indexHtml.includes('src="/assets/'), "index.html must not contain root-absolute /assets/ paths");
  assert.ok(!indexHtml.includes('href="/assets/'), "index.html must not contain root-absolute /assets/ paths");
  assert.ok(indexHtml.includes("./assets/"), "index.html should reference relative ./assets/ bundles");

  // Serve dist/ under a simulated GitHub Pages subdirectory (/gitadora-chart-viewer/)
  const server = createServer(async (req, res) => {
    try {
      const urlPath = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (!urlPath.startsWith(SUBPATH)) {
        res.writeHead(404);
        res.end("Outside subpath");
        return;
      }
      let rel = urlPath.slice(SUBPATH.length);
      if (!rel || rel === "/") rel = "/index.html";
      const target = path.resolve(DIST, `.${rel}`);
      if (!target.startsWith(DIST)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      const data = await readFile(target);
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}${SUBPATH}/`;

  try {
    // 1. Fetch homepage under subpath
    const pageRes = await fetch(baseUrl);
    assert.equal(pageRes.status, 200);
    const html = await pageRes.text();
    assert.ok(html.includes("<title>GITADORA Chart Library</title>"));

    // Extract built JS & CSS asset URLs and verify they load under the subpath
    const assetRefs = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(assetRefs.length >= 2, `Expected built assets in index.html, found: ${assetRefs.join(", ")}`);
    for (const ref of assetRefs) {
      const assetRes = await fetch(new URL(ref, baseUrl));
      assert.equal(assetRes.status, 200, `Failed to load asset ${ref} under subpath`);
    }

    // 2. Fetch library index & delta-ac IDs under subpath (on-demand homepage payload)
    const idxRes = await fetch(new URL("data/library-index.json.gz", baseUrl));
    assert.equal(idxRes.status, 200);
    assert.equal(idxRes.headers.get("content-encoding"), null);
    const idxBuf = await idxRes.arrayBuffer();
    const indexData = await gunzipJson(idxBuf);
    assert.ok(Array.isArray(indexData) && indexData.length >= 2000);

    const deltaRes = await fetch(new URL("data/delta-ac-music-ids.json", baseUrl));
    assert.equal(deltaRes.status, 200);
    const deltaIds = await deltaRes.json();
    assert.ok(Array.isArray(deltaIds) && deltaIds.length >= 1500);

    // 3. Fetch individual song packages on demand under subpath
    for (const relPkg of ["data/songs/2341/sq3.json.gz", "data/songs/0000/sq2.json.gz"]) {
      const pkgRes = await fetch(new URL(relPkg, baseUrl));
      assert.equal(pkgRes.status, 200, `Failed to load ${relPkg}`);
      const pkg = await gunzipJson(await pkgRes.arrayBuffer());
      assert.equal(pkg.v, 2);
      assert.ok(pkg.c.length > 0);
    }

    console.log(JSON.stringify({
      status: "ok",
      distFiles: allFiles.length,
      distTotalBytes: totalBytes,
      distTotalMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
      maxSingleFile: maxFilePath,
      maxSingleFileKB: Number((maxFileBytes / 1024).toFixed(2)),
      homepageIndexKB: Number((idxBuf.byteLength / 1024).toFixed(2)),
      songsIndexed: indexData.length,
      deltaAcSongs: deltaIds.length,
      subpathTested: SUBPATH,
      verifiedAssets: assetRefs,
    }, null, 2));
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
