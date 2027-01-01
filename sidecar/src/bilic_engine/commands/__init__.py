"""The command layer: every engine action is a named command in one registry.

The UI (over JSON-RPC), the MCP server and the in-app AI agent all call the same
commands, so behaviour, validation and events stay identical for every caller.
"""

from .registry import REGISTRY, Command, EngineError, Registry, command
from .session import Session

# Importing the modules registers their commands.
from . import font_commands as _font_commands  # noqa: F401,E402
from . import glyph_commands as _glyph_commands  # noqa: F401,E402
from . import svg_commands as _svg_commands  # noqa: F401,E402
from . import component_commands as _component_commands  # noqa: F401,E402
from . import glyph_manage_commands as _glyph_manage_commands  # noqa: F401,E402
from . import spacing_commands as _spacing_commands  # noqa: F401,E402
from . import kern_groups as _kern_groups  # noqa: F401,E402
from . import metrics_keys as _metrics_keys  # noqa: F401,E402
from . import spacing_tools as _spacing_tools  # noqa: F401,E402
from . import autokern as _autokern  # noqa: F401,E402
from . import family as _family  # noqa: F401,E402
from . import master_compat as _master_compat  # noqa: F401,E402
from . import interpolation as _interpolation  # noqa: F401,E402
from . import variable_export as _variable_export  # noqa: F401,E402
from . import quality_commands as _quality_commands  # noqa: F401,E402
from . import designkit_commands as _designkit_commands  # noqa: F401,E402
from . import mcp_commands as _mcp_commands  # noqa: F401,E402
from . import agent_commands as _agent_commands  # noqa: F401,E402
from . import recovery_commands as _recovery_commands  # noqa: F401,E402
from . import color_commands as _color_commands  # noqa: F401,E402
from . import hint_commands as _hint_commands  # noqa: F401,E402
from . import cid_commands as _cid_commands  # noqa: F401,E402
from . import fontinfo_commands as _fontinfo_commands  # noqa: F401,E402
from . import style_commands as _style_commands  # noqa: F401,E402
from . import revert_commands as _revert_commands  # noqa: F401,E402
from . import find_commands as _find_commands  # noqa: F401,E402
from . import select_commands as _select_commands  # noqa: F401,E402
from . import rename_commands as _rename_commands  # noqa: F401,E402
from . import glyphinfo_commands as _glyphinfo_commands  # noqa: F401,E402
from . import transform_commands as _transform_commands  # noqa: F401,E402
from . import reference_commands as _reference_commands  # noqa: F401,E402
from . import contour_order as _contour_order  # noqa: F401,E402
from . import layer_tools as _layer_tools  # noqa: F401,E402
from . import font_merge as _font_merge  # noqa: F401,E402
from . import import_commands as _import_commands  # noqa: F401,E402
from . import output_commands as _output_commands  # noqa: F401,E402
from . import distort_commands as _distort_commands  # noqa: F401,E402
from . import combination_commands as _combination_commands  # noqa: F401,E402
from . import instr_commands as _instr_commands  # noqa: F401,E402
from . import gridfit_commands as _gridfit_commands  # noqa: F401,E402
from . import othertables_commands as _othertables_commands  # noqa: F401,E402
from . import vertical_commands as _vertical_commands  # noqa: F401,E402

__all__ = ["REGISTRY", "Command", "EngineError", "Registry", "Session", "command"]
