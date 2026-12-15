#!/usr/bin/env python3
"""
Headed browser session for signing in to your own bank / card-issuer sites by hand,
so an assistant can later read offer pages over the Chrome DevTools Protocol (CDP).

The HUMAN types every password and completes every MFA prompt in the browser window.
The assistant never sees credentials. The persistent profile holds session cookies,
so delete it (or use --wipe) when you are done.

Usage
-----
  # 1. Open the browser on the VNC display, with one tab per issuer page
  python3 scripts/browser-session.py --urls https://www.example-issuer.com/offers

  # Use another profile directory (default: ~/Documents/tmp/khagna/bank-profile)
  python3 scripts/browser-session.py --profile ~/Documents/tmp/khagna/other-profile

  # Delete the profile automatically when the browser closes
  python3 scripts/browser-session.py --wipe

  # 2. From another terminal, check that the assistant can attach (prints titles + hosts only)
  python3 scripts/browser-session.py attach-check

Closing: press Ctrl+C in this terminal, or type 'q' and Enter.

Environment
-----------
DISPLAY and XAUTHORITY are set to the TigerVNC display (":1" and
~/.config/tigervnc/Xauthority) only when they are not already set.

Requires: Python 3 and Playwright for Python (sync API), with Chromium installed
(`python3 -m playwright install chromium`).
"""

import argparse
import os
import shutil
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

CDP_PORT = 9222
CDP_URL = f"http://127.0.0.1:{CDP_PORT}"
DEFAULT_PROFILE = Path.home() / "Documents" / "tmp" / "khagna" / "bank-profile"
VNC_XAUTHORITY = "/home/subho/.config/tigervnc/Xauthority"


def ensure_display_env() -> None:
    """Point at the VNC display, but never override values that are already set."""
    os.environ.setdefault("DISPLAY", ":1")
    os.environ.setdefault("XAUTHORITY", VNC_XAUTHORITY)


def safe_profile_path(raw: str) -> Path:
    """Expand and resolve the profile path, refusing dangerous targets for --wipe."""
    path = Path(raw).expanduser().resolve()
    if path in (Path("/"), Path.home().resolve()):
        sys.exit(f"Refusing to use {path} as a browser profile.")
    return path


def wipe_profile(path: Path) -> None:
    if path.exists():
        shutil.rmtree(path)
        print(f"Deleted profile directory: {path}")
    else:
        print(f"Profile directory not found (nothing to delete): {path}")


def cmd_open(args: argparse.Namespace) -> int:
    from playwright.sync_api import sync_playwright

    ensure_display_env()
    profile = safe_profile_path(args.profile)
    profile.mkdir(parents=True, exist_ok=True)

    print("=" * 72)
    print("Browser session starting on DISPLAY=%s" % os.environ.get("DISPLAY"))
    print("Profile: %s" % profile)
    print("Remote debugging: %s" % CDP_URL)
    print()
    print("  * YOU must type all passwords and complete MFA yourself in the window.")
    print("  * The assistant never sees your credentials.")
    print("  * To close the browser: press Ctrl+C here, or type 'q' and Enter.")
    print("=" * 72)

    with sync_playwright() as pw:
        context = pw.chromium.launch_persistent_context(
            str(profile),
            headless=False,
            args=[
                "--ozone-platform=x11",
                f"--remote-debugging-port={CDP_PORT}",
                "--remote-debugging-address=127.0.0.1",
                "--no-first-run",
            ],
        )
        try:
            if args.urls:
                for i, url in enumerate(args.urls):
                    page = context.pages[0] if (i == 0 and context.pages) else context.new_page()
                    try:
                        page.goto(url)
                    except Exception as exc:  # keep the session alive on a bad URL
                        print(f"Could not open {url}: {exc}")
            else:
                if not context.pages:
                    context.new_page()

            wait_for_exit()
        except KeyboardInterrupt:
            print("\nCtrl+C received, closing the browser.")
        finally:
            context.close()

    print()
    print("Browser closed.")
    if args.wipe:
        wipe_profile(profile)
    else:
        print("REMINDER: the profile holds session cookies. Delete it when you are done:")
        print("  rm -rf %s" % profile)
        print("or run with --wipe next time to delete it automatically on exit.")
    return 0


def wait_for_exit() -> None:
    """Block until the user types 'q' + Enter or presses Ctrl+C.

    If stdin is not a terminal (EOF immediately), keep running until Ctrl+C.
    """
    while True:
        try:
            line = input()
        except EOFError:
            while True:
                time.sleep(3600)
        if line.strip().lower() == "q":
            return


def cmd_attach_check(_args: argparse.Namespace) -> int:
    from playwright.sync_api import sync_playwright

    with sync_playwright() as pw:
        try:
            browser = pw.chromium.connect_over_cdp(CDP_URL)
        except Exception:
            print("Could not attach to %s. Is browser-session.py running?" % CDP_URL)
            return 1
        try:
            pages = [p for ctx in browser.contexts for p in ctx.pages]
            if not pages:
                print("No open pages.")
            for page in pages:
                parsed = urlparse(page.url)
                host_only = f"{parsed.scheme}://{parsed.netloc}" if parsed.netloc else page.url.split("?")[0]
                print(f"{page.title()!r}\t{host_only}")
        finally:
            browser.close()
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Headed Chromium session for manual sign-in, with CDP attach for an assistant.",
    )
    parser.add_argument(
        "--profile",
        default=str(DEFAULT_PROFILE),
        help="persistent profile directory (default: %(default)s)",
    )
    parser.add_argument(
        "--urls",
        nargs="+",
        default=[],
        metavar="URL",
        help="pages to open, one tab each (default: a blank tab)",
    )
    parser.add_argument(
        "--wipe",
        action="store_true",
        help="delete the profile directory when the browser closes",
    )
    sub = parser.add_subparsers(dest="command")
    sub.add_parser("attach-check", help="list open pages over CDP (titles and hosts only)")
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    if args.command == "attach-check":
        return cmd_attach_check(args)
    return cmd_open(args)


if __name__ == "__main__":
    sys.exit(main())
