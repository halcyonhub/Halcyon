#!/usr/bin/env node
// Deterministic single-command release tool for Halcyon.
//
// Usage:
//   node scripts/release.mjs <X.Y.Z> --summary "<short summary>" [options]
//
// Options:
//   --summary <text>     Short release summary for the commit message (required unless --no-push)
//   --notes-file <path>  Markdown highlights (required when changing the version)
//   --allow-stale-notes  Explicitly reuse the existing highlights on a version change
//   --dry-run            Preview all file updates and commands without touching disk or git
//   --skip-verify        Skip `npm run verify` and `cargo test`
//   --full-rust-tests    Run full `cargo test` suite (enabled by default unless --skip-verify)
//   --no-push            Update files, build site, and verify locally without committing or pushing
//   --no-site-sync       Skip syncing `docs/` to halcyonhub/halcyonhub.github.io
//   -h, --help           Show this help text

import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const GH_CREDENTIAL_ARGS = [
  "-c",
  "credential.helper=",
  "-c",
  "credential.helper=!gh auth git-credential",
];
const PAGES_REPO_URL = "https://github.com/halcyonhub/halcyonhub.github.io.git";
const SITE_INDEX = "docs/index.html";
const SITE_ASSETS = "docs/site-assets/";
const CARGO_LOCK = "src-tauri/Cargo.lock";

function printUsage() {
  console.log(`Usage:
  node scripts/release.mjs <X.Y.Z> --summary "<short summary>" [options]

Options:
  --summary <text>     Short release summary for commit message (required unless --no-push)
  --notes-file <path>  Markdown highlights (required when changing the version)
  --allow-stale-notes  Explicitly reuse the existing highlights on a version change
  --dry-run            Preview every update and command without modifying any files
  --skip-verify        Skip npm run verify and cargo test
  --full-rust-tests    Explicitly run full cargo test suite (default unless --skip-verify)
  --no-push            Apply updates & build locally without git commit/tag/push
  --no-site-sync       Skip syncing docs/ to halcyonhub/halcyonhub.github.io
  -h, --help           Show this help message`);
}

function fail(message) {
  throw new Error(message);
}

function parseArgs(argv) {
  const opts = {
    version: null,
    summary: "",
    notesFile: null,
    allowStaleNotes: false,
    dryRun: false,
    skipVerify: false,
    fullRustTests: true,
    noPush: false,
    noSiteSync: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
      continue;
    }
    if (arg === "--dry-run") {
      opts.dryRun = true;
      continue;
    }
    if (arg === "--allow-stale-notes") {
      opts.allowStaleNotes = true;
      continue;
    }
    if (arg === "--skip-verify") {
      opts.skipVerify = true;
      continue;
    }
    if (arg === "--full-rust-tests") {
      opts.fullRustTests = true;
      continue;
    }
    if (arg === "--no-push") {
      opts.noPush = true;
      continue;
    }
    if (arg === "--no-site-sync") {
      opts.noSiteSync = true;
      continue;
    }
    if (arg === "--summary") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        fail("Missing value for --summary");
      }
      opts.summary = value.trim();
      i += 1;
      continue;
    }
    if (arg.startsWith("--summary=")) {
      opts.summary = arg.slice("--summary=".length).trim();
      continue;
    }
    if (arg === "--notes-file") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        fail("Missing value for --notes-file");
      }
      opts.notesFile = resolve(value);
      i += 1;
      continue;
    }
    if (arg.startsWith("--notes-file=")) {
      opts.notesFile = resolve(arg.slice("--notes-file=".length));
      continue;
    }
    if (arg.startsWith("-")) {
      fail(`Unknown option: ${arg}`);
    }
    if (!opts.version) {
      opts.version = arg.trim();
    } else {
      fail(`Unexpected extra positional argument: ${arg}`);
    }
  }

  return opts;
}

function runCommand(cmd, args, options = {}) {
  const { cwd = ROOT, capture = false, allowFailure = false } = options;
  const useShell = process.platform === "win32" && cmd === "npm";
  const result = spawnSync(cmd, args, {
    cwd,
    shell: useShell,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });

  if (result.error) {
    fail(`Failed to run ${cmd}: ${result.error.message}`);
  }
  if (!allowFailure && result.status !== 0) {
    const stderr = capture && result.stderr ? `\n${result.stderr.trim()}` : "";
    fail(`Command failed (${result.status}): ${cmd} ${args.join(" ")}${stderr}`);
  }
  return result;
}

function detectEol(content) {
  return content.includes("\r\n") ? "\r\n" : "\n";
}

function formatRustRawString(text, eol) {
  const normalized = text.replace(/\r?\n/g, eol).trim();
  let hashes = "#";
  while (normalized.includes(`"${hashes}`)) {
    hashes += "#";
  }
  return `r${hashes}"${normalized}"${hashes}`;
}

function countChangedLines(before, after) {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  if (a.length === b.length) {
    let changed = 0;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) changed += 1;
    }
    return changed;
  }
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start += 1;
  }
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA -= 1;
    endB -= 1;
  }
  return Math.max(0, endA - start + 1, endB - start + 1);
}

// Replacement strings interpret dollar sequences in Markdown (e.g. "$&").
function replaceBetween(value) {
  return (_match, prefix, suffix) => `${prefix}${value}${suffix}`;
}

function replaceCargoPackageVersion(content, version) {
  const pkgMatch = content.match(/(\[package\][\s\S]*?)(?=\r?\n\[|$)/);
  if (!pkgMatch) {
    fail("Could not locate [package] section in src-tauri/Cargo.toml");
  }
  const section = pkgMatch[1];
  const updatedSection = section.replace(
    /^(version\s*=\s*")\d+\.\d+\.\d+(")/m,
    replaceBetween(version),
  );
  if (updatedSection === section && !section.includes(`version = "${version}"`)) {
    fail("Could not locate package version in src-tauri/Cargo.toml");
  }
  return content.replace(section, () => updatedSection);
}

function replaceCargoLockVersion(content, version) {
  const halcyon = /^(name = "halcyon"\r?\nversion = ")\d+\.\d+\.\d+(")/m;
  if (!halcyon.test(content)) {
    fail(`Could not locate Halcyon's version in ${CARGO_LOCK}`);
  }
  return content.replace(halcyon, replaceBetween(version));
}

function buildUpdateSpecs(newVersion, notesContent) {
  const [, major, minor] = newVersion.match(SEMVER_RE);
  const minorLine = `${major}.${minor}`;
  const version = replaceBetween(newVersion);
  const tag = replaceBetween(`v${newVersion}`);

  return [
    {
      path: "package.json",
      required: true,
      transform(content) {
        return content.replace(
          /^(\s*"version"\s*:\s*")\d+\.\d+\.\d+(")/m,
          version,
        );
      },
    },
    {
      path: "src-tauri/Cargo.toml",
      required: true,
      transform(content) {
        return replaceCargoPackageVersion(content, newVersion);
      },
    },
    {
      path: CARGO_LOCK,
      required: false,
      transform(content) {
        return replaceCargoLockVersion(content, newVersion);
      },
    },
    {
      path: "src-tauri/tauri.conf.json",
      required: true,
      transform(content) {
        return content.replace(
          /^(\s*"version"\s*:\s*")\d+\.\d+\.\d+(")/m,
          version,
        );
      },
    },
    {
      path: "src-tauri/src/runner.rs",
      required: true,
      transform(content) {
        let next = content.replace(
          /(pub const HALCYON_DISPLAY_VERSION\s*:\s*&str\s*=\s*")\d+\.\d+\.\d+(";)/,
          version,
        );
        if (notesContent !== null) {
          const eol = detectEol(next);
          const rawLiteral = formatRustRawString(notesContent, eol);
          const notesRe =
            /(const\s+HALCYON_BUNDLED_NOTES\s*:\s*&str\s*=\s*)r(#*)"[\s\S]*?"\2(\s*;)/;
          if (!notesRe.test(next)) {
            fail("Could not locate HALCYON_BUNDLED_NOTES in src-tauri/src/runner.rs");
          }
          next = next.replace(notesRe, (_match, prefix, _hashes, suffix) =>
            `${prefix}${rawLiteral}${suffix}`,
          );
        }
        return next;
      },
    },
    {
      path: "src-tauri/src/hoyo_profile.rs",
      required: true,
      transform(content) {
        return content.replace(/Halcyon\/\d+\.\d+\.\d+/g, () => `Halcyon/${newVersion}`);
      },
    },
    {
      path: "src-tauri/src/skport_nikke_profile.rs",
      required: true,
      transform(content) {
        return content.replace(/Halcyon\/\d+\.\d+\.\d+/g, () => `Halcyon/${newVersion}`);
      },
    },
    {
      path: "src/components/SettingsView.tsx",
      required: true,
      transform(content) {
        return content
          .replace(/about halcyon version v\d+\.\d+\.\d+/g, () => `about halcyon version v${newVersion}`)
          .replace(/Halcyon v\d+\.\d+\.\d+/g, () => `Halcyon v${newVersion}`);
      },
    },
    {
      path: "src/components/AboutHalcyonSection.tsx",
      required: true,
      transform(content) {
        return content.replace(
          /(const FALLBACK_APP_VERSION\s*=\s*")\d+\.\d+\.\d+(";)/,
          version,
        );
      },
    },
    {
      path: "src/components/SystemViews.tsx",
      required: false,
      transform(content) {
        let next = content.replace(
          /(\bhalcyonVersion\s*[:=]\s*["'])v?\d+\.\d+\.\d+(["'])/g,
          version,
        );
        if (notesContent !== null) {
          const escaped = JSON.stringify(notesContent.trim());
          next = next.replace(
            /(\bconst\s+(?:FALLBACK_HALCYON_NOTES|halcyonNotes)\s*=\s*)(?:`(?:\\[\s\S]|[^`\\])*`|"(?:\\.|[^"\\])*")(\s*;)/g,
            replaceBetween(escaped),
          );
        }
        return next;
      },
    },
    {
      path: "README.md",
      required: true,
      transform(content) {
        return content
          .replace(/(release-v)\d+\.\d+\.\d+(-)/g, version)
          .replace(/(alt="Release v)\d+\.\d+\.\d+(")/g, version)
          .replace(
            /Halcyon_\d+\.\d+\.\d+_x64-setup\.exe/g,
            () => `Halcyon_${newVersion}_x64-setup.exe`,
          )
          .replace(
            /Halcyon_\d+\.\d+\.\d+_x64_en-US\.msi/g,
            () => `Halcyon_${newVersion}_x64_en-US.msi`,
          )
          .replace(
            /(Download Setup \(\.exe\) )v\d+\.\d+\.\d+/g,
            (_match, prefix) => `${prefix}v${newVersion}`,
          )
          .replace(
            /(MSI Installer \(\.msi\) )v\d+\.\d+\.\d+/g,
            (_match, prefix) => `${prefix}v${newVersion}`,
          )
          .replace(
            /(Halcyon \(`v)\d+\.\d+\.\d+(`\))/g,
            version,
          );
      },
    },
    {
      path: ".github/assets/btn-download-exe.svg",
      required: true,
      transform(content) {
        return content.replace(/\bv\d+\.\d+\.\d+\b/g, () => `v${newVersion}`);
      },
    },
    {
      path: ".github/assets/btn-download-msi.svg",
      required: true,
      transform(content) {
        return content.replace(/\bv\d+\.\d+\.\d+\b/g, () => `v${newVersion}`);
      },
    },
    {
      path: ".github/ISSUE_TEMPLATE/bug_report.yml",
      required: true,
      transform(content) {
        return content.replace(
          /(placeholder:\s*")v\d+\.\d+\.\d+(")/,
          tag,
        );
      },
    },
    {
      path: "SECURITY.md",
      required: true,
      transform(content) {
        return content
          .replace(/(\|\s*`)\d+\.\d+\.x(`\s*\(latest\))/, replaceBetween(`${minorLine}.x`))
          .replace(/(\|\s*`<\s*)\d+\.\d+\.0(`)/, replaceBetween(`${minorLine}.0`));
      },
    },
    {
      path: "site/src/data/halcyonData.ts",
      required: true,
      transform(content) {
        return content
          .replace(
            /(export const FALLBACK_VERSION\s*=\s*")v\d+\.\d+\.\d+(";)/,
            tag,
          )
          .replace(
            /Halcyon_\d+\.\d+\.\d+_x64-setup\.exe/g,
            () => `Halcyon_${newVersion}_x64-setup.exe`,
          )
          .replace(
            /Halcyon_\d+\.\d+\.\d+_x64_en-US\.msi/g,
            () => `Halcyon_${newVersion}_x64_en-US.msi`,
          );
      },
    },
    {
      path: "site-v2/index.html",
      required: true,
      transform(content) {
        return content.replace(
          /(og-card\.png\?v=)\d+\.\d+\.\d+/g,
          (_match, prefix) => `${prefix}${newVersion}`,
        );
      },
    },
    {
      path: "site/index.html",
      required: false,
      transform(content) {
        return content.replace(
          /(og-card\.png\?v=)\d+\.\d+\.\d+/g,
          (_match, prefix) => `${prefix}${newVersion}`,
        );
      },
    },
  ];
}

function checkReleaseTree(managedFiles) {
  const branch = runCommand("git", ["branch", "--show-current"], { capture: true }).stdout.trim();
  if (branch !== "main") {
    fail(`Releases must run on main (currently ${branch || "detached HEAD"}).`);
  }

  // Treat a rename as a deletion and an addition so both paths must be allowed.
  const status = runCommand("git", [
    "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all",
  ], { capture: true });
  const changes = status.stdout.split("\0").filter(Boolean).map((entry) => ({
    code: entry.slice(0, 2),
    path: entry.slice(3),
  }));
  const unexpected = changes.filter(({ code, path }) =>
    code.includes("U") || code === "AA" || code === "DD" ||
    (!managedFiles.has(path) && !path.startsWith(SITE_ASSETS)),
  );
  if (unexpected.length) {
    const files = unexpected.map(({ code, path }) => `  ${code} ${path}`).join("\n");
    fail(`Resolve or set aside unrelated or conflicted files before releasing:\n${files}`);
  }

  // Cargo rewrites the root package version during verification. Never include
  // dependency updates with that automatic change, including on a retry.
  if (changes.some(({ path }) => path === CARGO_LOCK)) {
    const head = runCommand("git", ["show", `HEAD:${CARGO_LOCK}`], { capture: true }).stdout;
    const working = readFileSync(join(ROOT, CARGO_LOCK), "utf8");
    const normalize = (text) => replaceCargoLockVersion(text.replace(/\r\n/g, "\n"), "0.0.0");
    if (normalize(working) !== normalize(head)) {
      fail(`Unrelated changes in ${CARGO_LOCK}. Only Halcyon's version may change.`);
    }
  }
  return changes;
}

function syncWebsiteToPagesRepo(newVersion) {
  console.log(`\n==> Syncing docs/ to ${PAGES_REPO_URL}`);
  const tempDir = mkdtempSync(join(tmpdir(), "halcyon-pages-"));
  try {
    const syncDir = join(tempDir, "pages");
    const archive = join(tempDir, "docs.tar");
    // Preserve the committed bytes even on Windows with core.autocrlf enabled.
    runCommand("git", [
      "-c", "core.autocrlf=false", "archive", "--format=tar", "--output", archive, "HEAD:docs",
    ]);
    runCommand("git", [
      ...GH_CREDENTIAL_ARGS,
      "clone",
      "--branch",
      "main",
      "--depth",
      "1",
      PAGES_REPO_URL,
      syncDir,
    ]);

    // Remove stale hashed bundles while preserving .git and root files like CNAME.
    const staleSiteAssets = join(syncDir, "site-assets");
    if (existsSync(staleSiteAssets)) {
      rmSync(staleSiteAssets, { recursive: true, force: true });
    }

    runCommand("tar", ["-xf", archive, "-C", syncDir]);

    runCommand("git", ["add", "-A"], { cwd: syncDir });
    const diffCheck = runCommand("git", ["diff", "--cached", "--quiet"], {
      cwd: syncDir,
      allowFailure: true,
    });

    if (diffCheck.status === 0) {
      console.log("Pages repo is already up to date; nothing to push.");
      return;
    }

    runCommand(
      "git",
      [
        "commit",
        "-m",
        `chore(site): sync Halcyon v${newVersion} website from Halcyon/docs`,
      ],
      { cwd: syncDir },
    );
    runCommand("git", [...GH_CREDENTIAL_ARGS, "push", "origin", "main"], {
      cwd: syncDir,
    });
    console.log(`Synced docs/ to halcyonhub/halcyonhub.github.io (v${newVersion}).`);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  if (!opts.version) {
    printUsage();
    fail("Missing required <X.Y.Z> version argument.");
  }
  if (!SEMVER_RE.test(opts.version)) {
    fail(
      `Invalid semver "${opts.version}". Expected X.Y.Z (without a leading "v").`,
    );
  }
  if (!opts.noPush && !opts.summary) {
    fail('Missing required --summary "<short summary>" for release commit.');
  }

  const pkgPath = join(ROOT, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const oldVersion = pkg.version;
  if (!oldVersion || !SEMVER_RE.test(oldVersion)) {
    fail(`Could not parse current semver from package.json (got "${oldVersion}")`);
  }
  if (opts.version !== oldVersion && !opts.notesFile && !opts.allowStaleNotes) {
    fail("A version change requires --notes-file <path>. Use --allow-stale-notes only to reuse the existing highlights.");
  }

  let notesContent = null;
  if (opts.notesFile) {
    if (!existsSync(opts.notesFile)) {
      fail(`Notes file does not exist: ${opts.notesFile}`);
    }
    notesContent = readFileSync(opts.notesFile, "utf8")
      .replace(/^\uFEFF/, "")
      .trim();
    if (!notesContent) {
      fail(`Notes file is empty: ${opts.notesFile}`);
    }
  }

  const tag = `v${opts.version}`;
  const specs = buildUpdateSpecs(opts.version, notesContent);
  const managedFiles = new Set([...specs.map((spec) => spec.path), SITE_INDEX]);
  if (!opts.dryRun) {
    checkReleaseTree(managedFiles);
    if (!opts.noPush) {
      const existingTag = runCommand("git", ["rev-parse", "-q", "--verify", `refs/tags/${tag}`], {
        capture: true,
        allowFailure: true,
      });
      if (existingTag.status === 0) {
        fail(`Git tag ${tag} already exists locally.`);
      }
    }
  }

  console.log(
    `Halcyon release ${opts.dryRun ? "(DRY RUN) " : ""}${oldVersion} -> ${opts.version} (${tag})`,
  );
  if (opts.summary) {
    console.log(`Commit message: chore(release): ${tag} — ${opts.summary}`);
  }
  if (opts.notesFile) {
    console.log(`Bundled notes:  ${opts.notesFile}`);
  }

  // 1. Synchronize version strings across all targets
  console.log("\n==> 1. Synchronizing versioned files");
  for (const spec of specs) {
    const absPath = join(ROOT, spec.path);
    if (!existsSync(absPath)) {
      if (spec.required) {
        fail(`Required file missing: ${spec.path}`);
      }
      console.log(`  [skip]      ${spec.path} (not found)`);
      continue;
    }

    const before = readFileSync(absPath, "utf8");
    const after = spec.transform(before);
    const changed = after !== before;

    if (changed) {
      const lines = countChangedLines(before, after);
      if (opts.dryRun) {
        console.log(`  [would-edit] ${spec.path} (${lines} line${lines === 1 ? "" : "s"})`);
      } else {
        writeFileSync(absPath, after, "utf8");
        console.log(`  [updated]   ${spec.path} (${lines} line${lines === 1 ? "" : "s"})`);
      }
    } else {
      console.log(`  [unchanged] ${spec.path}`);
    }
  }

  // 2. Rebuild docs/ website bundle
  console.log("\n==> 2. Rebuilding website bundle (docs/)");
  if (opts.dryRun) {
    console.log("  [dry-run] Would run: npm run build:site");
  } else {
    runCommand("npm", ["run", "build:site"]);
  }

  // 3. Scan for stale version references
  console.log("\n==> 3. Checking for stale version references");
  if (oldVersion === opts.version) {
    console.log(`  Version unchanged (${oldVersion}); skipping stale-version scan.`);
  } else if (opts.dryRun) {
    console.log(
      `  [dry-run] Would run: git grep -n -F ${oldVersion} -- ':!package-lock.json' ':!src-tauri/Cargo.lock' ':!CHANGELOG.md' ':!docs/site-assets/*'`,
    );
  } else {
    const grepRes = runCommand(
      "git",
      [
        "grep",
        "-n",
        "-F",
        oldVersion,
        "--",
        ":!package-lock.json",
        ":!src-tauri/Cargo.lock",
        ":!CHANGELOG.md",
        ":!docs/site-assets/*",
      ],
      { capture: true, allowFailure: true },
    );
    const staleOutput = (grepRes.stdout || "").trim();
    if (staleOutput) {
      console.warn(
        `\nWARNING: Remaining references to ${oldVersion} detected:\n${staleOutput}\n`,
      );
    } else {
      console.log(`  Clean: zero remaining ${oldVersion} references outside lockfiles/changelogs.`);
    }
  }

  // 4. Local CI parity verification
  console.log("\n==> 4. Local CI parity verification");
  if (opts.skipVerify) {
    console.log("  Skipped (--skip-verify).");
  } else if (opts.dryRun) {
    console.log("  [dry-run] Would run: npm run verify");
    if (opts.fullRustTests) {
      console.log("  [dry-run] Would run: cargo test --manifest-path src-tauri/Cargo.toml");
    }
  } else {
    runCommand("npm", ["run", "verify"]);
    if (opts.fullRustTests) {
      runCommand("cargo", ["test", "--manifest-path", "src-tauri/Cargo.toml"]);
    }
  }

  // 5. Commit, tag, push & sync GitHub Pages
  console.log("\n==> 5. Git commit, tag, push & website sync");
  if (opts.noPush) {
    console.log("  Skipped commit/tag/push (--no-push).");
    return;
  }

  const commitMessage = `chore(release): ${tag} — ${opts.summary}`;
  const pushArgs = ["push", "--atomic", "--no-follow-tags", "origin", "refs/heads/main", `refs/tags/${tag}`];

  if (opts.dryRun) {
    console.log(`  [dry-run] Would stage changes only in: ${[...managedFiles, SITE_ASSETS].join(" ")}`);
    console.log(`  [dry-run] Would commit: git commit -m "${commitMessage}"`);
    console.log(`  [dry-run] Would tag:    git tag -a ${tag} -m "Halcyon ${tag}"`);
    console.log(
      `  [dry-run] Would push:   git ${pushArgs.join(" ")}`,
    );
    if (opts.noSiteSync) {
      console.log("  [dry-run] Website sync skipped (--no-site-sync).");
    } else {
      console.log(
        `  [dry-run] Would sync HEAD:docs -> ${PAGES_REPO_URL} (cleaning stale site-assets/ while preserving .git & CNAME)`,
      );
    }
    console.log("\nDry run complete. Working tree was not modified.");
    return;
  }

  // Re-read the whole diff after the build and checks. A prior --no-push or
  // failed verification may have already written some or all version changes.
  const changes = checkReleaseTree(managedFiles);
  if (!changes.length) {
    fail("No release changes to commit.");
  }
  const unstaged = changes.filter(({ code }) => code[1] !== " ").map(({ path }) => path);
  if (unstaged.length) {
    runCommand("git", ["--literal-pathspecs", "add", "-A", "--", ...unstaged]);
  }
  const commitPaths = new Set(changes.map(({ path }) => path));
  runCommand("git", ["--literal-pathspecs", "commit", "--only", "-m", commitMessage, "--", ...commitPaths]);
  runCommand("git", ["tag", "-a", tag, "-m", `Halcyon ${tag}`]);
  runCommand("git", [...GH_CREDENTIAL_ARGS, ...pushArgs]);

  console.log(
    `\nPushed ${tag}! Cloud release workflow triggered:\n  https://github.com/halcyonhub/Halcyon/actions/workflows/release.yml\n  https://github.com/halcyonhub/Halcyon/releases/tag/${tag}`,
  );

  if (opts.noSiteSync) {
    console.log("Skipped website sync (--no-site-sync).");
  } else {
    syncWebsiteToPagesRepo(opts.version);
  }
}

try {
  main();
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
}
