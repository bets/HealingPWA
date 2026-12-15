#!/usr/bin/env python3
"""Assemble the static HealingIM site into `_site/` (standard library only).

What it does
------------
1. Copies the app shell (`index.html`, `styles.css`, `manifest.webmanifest`,
   `.nojekyll`, `js/`, `icons/`) and `sw.js` into the output directory.
2. Copies **every** `*.json` from the repository root into the output, so the
   active plan and any other/future JSON are always part of the deployed site.
3. Reads `plan.filename` (one filename per line, at the repository root) and
   rewrites the `PLAN_FILENAME` constant in the built `sw.js` and built
   `js/app.js` (and in `js/plan.js` if it ever defines one).
4. Derives the service-worker shell cache version from the content of the
   shell files plus the plan filename: `healing-shell-<12 hex chars>`, and
   rewrites `CACHE_VERSION` in the built `sw.js`. A change to any shell file
   or to `plan.filename` therefore produces new `sw.js` bytes and a fresh
   cache name on the next deploy, so installed phones pick up the update.

The repository sources are never modified: all rewriting happens in the
assembled output directory only.

Usage
-----
    python tools/prepare_site.py [--repo PATH] [--out PATH]

Defaults: --repo is the repository containing this script; --out is
<repo>/_site.
"""
from __future__ import annotations

import argparse
import hashlib
import re
import shutil
import sys
from pathlib import Path

SHELL_FILES = ("index.html", "styles.css", "manifest.webmanifest", ".nojekyll")
SHELL_DIRS = ("js", "icons")
CACHE_RE = re.compile(r"^const CACHE_VERSION = '[^']*';$", re.MULTILINE)
PLAN_RE = re.compile(r"^const PLAN_FILENAME = '[^']*';$", re.MULTILINE)
PLAN_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.json$")
# Part of the hash input so a future change to the derivation itself also
# invalidates old caches.
HASH_DOMAIN = b"healing-shell-cache-v1"


class BuildError(Exception):
    """A problem with the inputs that should stop the build."""


def read_plan_filename(repo: Path) -> str:
    marker = repo / "plan.filename"
    if not marker.is_file():
        raise BuildError(f"plan.filename is missing at {repo}")
    raw = marker.read_text(encoding="utf-8-sig")
    lines = [line.strip() for line in raw.splitlines() if line.strip()]
    if len(lines) != 1:
        raise BuildError(f"plan.filename must contain exactly one filename, got {raw!r}")
    name = lines[0]
    if not PLAN_NAME_RE.fullmatch(name):
        raise BuildError(
            f"plan.filename must be a plain *.json filename at the repository root, got {name!r}"
        )
    if not (repo / name).is_file():
        raise BuildError(f"plan.filename points to {name!r}, but {repo / name} does not exist")
    return name


def shell_files_in(out: Path) -> list[Path]:
    files: list[Path] = []
    for name in SHELL_FILES:
        p = out / name
        if p.is_file():
            files.append(p)
    for d in SHELL_DIRS:
        root = out / d
        if root.is_dir():
            files.extend(p for p in root.rglob("*") if p.is_file())
    return sorted(files, key=lambda p: p.relative_to(out).as_posix())


def derive_cache_version(out: Path, plan_filename: str) -> str:
    digest = hashlib.sha256()
    digest.update(HASH_DOMAIN + b"\0")
    digest.update(plan_filename.encode("utf-8") + b"\0")
    for p in shell_files_in(out):
        rel = p.relative_to(out).as_posix()
        digest.update(rel.encode("utf-8") + b"\0")
        digest.update(p.read_bytes() + b"\0")
    return "healing-shell-" + digest.hexdigest()[:12]


def substitute_once(text: str, pattern: re.Pattern[str], replacement: str, where: str) -> str:
    new_text, count = pattern.subn(lambda _m: replacement, text)
    if count != 1:
        raise BuildError(f"{where}: expected exactly one {pattern.pattern!r} line, found {count}")
    return new_text


def prepare(repo: Path, out: Path) -> dict:
    repo = repo.resolve()
    out = out.resolve()
    if not (repo / "index.html").is_file():
        raise BuildError(f"{repo} does not look like the HealingIM repository (no index.html)")
    if out == repo or out in repo.parents:
        raise BuildError(f"refusing to use {out} as the output directory")
    plan_name = read_plan_filename(repo)

    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)

    for name in (*SHELL_FILES, "sw.js"):
        src = repo / name
        if not src.is_file():
            raise BuildError(f"missing shell file: {src}")
        shutil.copy2(src, out / name)
    for d in SHELL_DIRS:
        shutil.copytree(repo / d, out / d, ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store"))

    json_files = sorted(p for p in repo.glob("*.json") if p.is_file())
    for p in json_files:
        shutil.copy2(p, out / p.name)
    if not (out / plan_name).is_file():
        raise BuildError(f"the active plan {plan_name!r} was not copied into {out}")

    version = derive_cache_version(out, plan_name)

    sw_path = out / "sw.js"
    sw_text = sw_path.read_text(encoding="utf-8")
    sw_text = substitute_once(sw_text, CACHE_RE, f"const CACHE_VERSION = '{version}';", "sw.js CACHE_VERSION")
    sw_text = substitute_once(sw_text, PLAN_RE, f"const PLAN_FILENAME = '{plan_name}';", "sw.js PLAN_FILENAME")
    sw_path.write_text(sw_text, encoding="utf-8")

    rewritten = []
    for rel in ("js/app.js", "js/plan.js"):
        path = out / rel
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8")
        new_text, count = PLAN_RE.subn(f"const PLAN_FILENAME = '{plan_name}';", text)
        if rel == "js/app.js" and count != 1:
            raise BuildError(f"{rel}: expected exactly one PLAN_FILENAME line, found {count}")
        if count:
            path.write_text(new_text, encoding="utf-8")
            rewritten.append(rel)

    # Paranoia: the built files must carry the derived values.
    built_sw = sw_path.read_text(encoding="utf-8")
    if f"const CACHE_VERSION = '{version}';" not in built_sw:
        raise BuildError("built sw.js does not contain the derived cache version")
    if f"const PLAN_FILENAME = '{plan_name}';" not in built_sw:
        raise BuildError("built sw.js does not contain the plan filename")
    built_app = (out / "js/app.js").read_text(encoding="utf-8")
    if f"const PLAN_FILENAME = '{plan_name}';" not in built_app:
        raise BuildError("built js/app.js does not contain the plan filename")

    return {
        "repo": repo,
        "out": out,
        "version": version,
        "plan": plan_name,
        "jsonFiles": [p.name for p in json_files],
        "shellFiles": [p.relative_to(out).as_posix() for p in shell_files_in(out)],
        "rewritten": ["sw.js", *rewritten],
    }


def main(argv: list[str] | None = None) -> int:
    default_repo = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description="Assemble the HealingIM site into _site (stdlib only).")
    parser.add_argument("--repo", type=Path, default=default_repo, help="repository root (default: parent of tools/)")
    parser.add_argument("--out", type=Path, default=None, help="output directory (default: <repo>/_site)")
    args = parser.parse_args(argv)
    repo = args.repo.resolve()
    out = (args.out if args.out is not None else repo / "_site").resolve()
    try:
        info = prepare(repo, out)
    except BuildError as exc:
        print(f"prepare_site: ERROR: {exc}", file=sys.stderr)
        return 1
    print(f"prepared {info['out']}")
    print(f"  plan.filename -> {info['plan']}")
    print(f"  shell cache   -> {info['version']}")
    print(f"  json copied   -> {', '.join(info['jsonFiles'])}")
    print(f"  shell files   -> {len(info['shellFiles'])}")
    print(f"  rewritten     -> {', '.join(info['rewritten'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
