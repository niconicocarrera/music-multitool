"""What the wizard can do. actions.json is the only copy of the list."""

import json
from pathlib import Path

ACTIONS = json.loads((Path(__file__).parent / "actions.json").read_text())
