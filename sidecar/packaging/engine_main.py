"""Entry point of the frozen engine: `bilic-engine serve | mcp | dump ...`."""

import sys

from bilic_engine.cli import main

if __name__ == "__main__":
    sys.exit(main())
