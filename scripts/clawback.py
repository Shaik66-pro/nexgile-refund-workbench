"""Safety-gated wrapper replacing unsafe automated customer clawbacks.

By rule and financial safety policy, this script operates in read-only audit mode
and NEVER executes external customer re-charges.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.clawback_preview import build_clawback_preview


def main() -> None:
    preview = build_clawback_preview()
    print(json.dumps(preview, indent=2))


if __name__ == "__main__":
    main()
