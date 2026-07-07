from abc import ABC, abstractmethod

class BaseAgent(ABC):
    """Abstract base class for all agents. Implementations must be safe and
    comply with ethical research guidelines.

    Subclasses can receive *llm* and *db* through dependency injection.
    When ``None`` is passed the subclass is responsible for creating its
    own instances (preserving backward-compatible behaviour).
    """

    def __init__(self, name: str, llm=None, db=None):
        self.name = name
        self.llm = llm
        self.db = db

    @abstractmethod
    def run(self, *args, **kwargs):
        raise NotImplementedError

    def get_token_usage(self):
        """Returns the token usage if the agent has an LLM provider."""
        if hasattr(self, "llm") and self.llm and hasattr(self.llm, "get_usage"):
            return self.llm.get_usage()
        return {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
