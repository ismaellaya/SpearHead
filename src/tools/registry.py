# -*- coding: utf-8 -*-
from .base_tool import BaseOSINTTool, TargetType


class ToolRegistry:
    _tools: dict = {}

    @classmethod
    def register(cls, tool: BaseOSINTTool) -> None:
        cls._tools[tool.name] = tool

    @classmethod
    def get_tool(cls, name: str) -> BaseOSINTTool | None:
        return cls._tools.get(name)

    @classmethod
    def get_tools(cls, target_type: str, config) -> list[BaseOSINTTool]:
        """Return enabled, available tools matching the given target type."""
        return [
            t for t in cls._tools.values()
            if t.enabled_by_default
            and t.is_available(config)
            and (target_type in t.target_types or TargetType.ANY in t.target_types)
        ]

    @classmethod
    def all_names(cls) -> list[str]:
        return list(cls._tools.keys())


from .adapters import _register_builtin_tools  # noqa: E402
_register_builtin_tools()
