#!/usr/bin/env python3
"""Open SEO toolkit launcher. Usage: python3 seo.py <command> <url> [options]  (see --help)."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

if sys.version_info < (3, 9):
    sys.exit("open-seo needs Python 3.9 or newer.")

from seo_toolkit.cli import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
