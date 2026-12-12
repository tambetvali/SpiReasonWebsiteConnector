#!/usr/bin/env python
"""Publish this folder to a GitHub repository using only the REST API.

No git binary is needed: each file becomes one blob, all blobs one tree, the tree one
commit, and the commit one branch update. Re-running republishes changed files.

    python scripts/publish_to_github.py tambetvali/SpiReasonWebsiteConnector
    python scripts/publish_to_github.py <owner/repo> --branch main --message "msg"

Auth: `gh auth token` (GitHub CLI) or the GH_TOKEN / GITHUB_TOKEN environment variable.
The token is read by this script only; it is never written to a file.
"""
import base64
import json
import mimetypes
import os
import subprocess
import sys
import urllib.error
import urllib.request

API = "https://api.github.com"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP_DIRS = {".git", "node_modules", ".wrangler"}
SKIP_FILES = {".dev.vars", ".env"}


def token():
    for name in ("GH_TOKEN", "GITHUB_TOKEN"):
        if os.environ.get(name):
            return os.environ[name]
    try:
        return subprocess.check_output(["gh", "auth", "token"], text=True).strip()
    except Exception:
        sys.exit("No GitHub token: set GH_TOKEN or run `gh auth login`.")


def call(method, path, payload=None, tok=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(API + path, data=data, method=method, headers={
        "Authorization": f"Bearer {tok}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        "User-Agent": "laegos-connector-publisher",
    })
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            body = res.read().decode()
            return json.loads(body) if body else {}
    except urllib.error.HTTPError as err:
        detail = err.read().decode()
        sys.exit(f"{method} {path} -> {err.code}: {detail}")


def files():
    for base, dirs, names in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for name in names:
            if name in SKIP_FILES:
                continue
            full = os.path.join(base, name)
            rel = os.path.relpath(full, ROOT).replace(os.sep, "/")
            yield rel, full


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        sys.exit("usage: publish_to_github.py <owner/repo> [--branch main] [--message text]")
    repo = args[0]
    branch = "main"
    message = "Publish LaeGOS Connector"
    for i, a in enumerate(sys.argv):
        if a == "--branch":
            branch = sys.argv[i + 1]
        if a == "--message":
            message = sys.argv[i + 1]

    tok = token()
    owner, name = repo.split("/", 1)
    info = call("GET", f"/repos/{owner}/{name}", tok=tok)
    print(f"repo: {info['full_name']} ({info['html_url']})")

    # A brand-new repository has no commit, and Git objects cannot be made without one:
    # lay a placeholder root first, then build the real tree on top of it.
    try:
        call("GET", f"/repos/{owner}/{name}/git/ref/heads/{branch}", tok=tok)
    except SystemExit:
        call("PUT", f"/repos/{owner}/{name}/contents/.publish-keep",
             {"message": "Initialize repository",
              "content": base64.b64encode(b"LaegOS Connector publish root\n").decode()}, tok)
        print("  initialized an empty repository with a placeholder root")

    blobs = []
    for rel, full in sorted(files()):
        raw = open(full, "rb").read()
        blob = call("POST", f"/repos/{owner}/{name}/git/blobs",
                    {"content": base64.b64encode(raw).decode(), "encoding": "base64"}, tok)
        blobs.append({"path": rel, "mode": "100755" if rel.endswith(".py") else "100644",
                      "type": "blob", "sha": blob["sha"]})
        print(f"  blob {rel} ({len(raw)} bytes)")

    tree = call("POST", f"/repos/{owner}/{name}/git/trees", {"tree": blobs}, tok)
    parents = []
    try:
        head = call("GET", f"/repos/{owner}/{name}/git/ref/heads/{branch}", tok=tok)
        parents = [head["object"]["sha"]]
    except SystemExit:
        parents = []  # the branch does not exist yet
    commit = call("POST", f"/repos/{owner}/{name}/git/commits",
                  {"message": message, "tree": tree["sha"], "parents": parents}, tok)
    if parents:
        call("PATCH", f"/repos/{owner}/{name}/git/refs/heads/{branch}", {"sha": commit["sha"]}, tok)
    else:
        call("POST", f"/repos/{owner}/{name}/git/refs",
             {"ref": f"refs/heads/{branch}", "sha": commit["sha"]}, tok)
    print(f"commit {commit['sha']} on {branch}: {info['html_url']}/tree/{branch}")


if __name__ == "__main__":
    main()
