# -*- coding: utf-8 -*-
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Optional


class TargetType:
    EMAIL = "email"
    DOMAIN = "domain"
    NAME = "name"
    ANY = "any"


@dataclass
class RunContext:
    config: object
    deep: bool = False
    search_query: str = ""
    org_context: Optional[dict] = None


class BaseOSINTTool(ABC):
    name: str = ""
    description: str = ""
    target_types: list = []
    requires_config: list = []
    enabled_by_default: bool = True
    # Seconds the Scout waits for this tool (counted from launch) before skipping it.
    timeout_s: int = 45

    def is_available(self, config) -> bool:
        return all(bool(getattr(config, k, "")) for k in self.requires_config)

    @abstractmethod
    def run(self, target: str, ctx: RunContext) -> list:
        """Return list of {title, link, snippet, category} dicts."""
        ...
