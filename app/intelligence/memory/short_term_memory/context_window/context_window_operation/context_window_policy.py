from abc import ABC, abstractmethod

from app.intelligence.messages import MessageBase
from app.intelligence.memory import ContextWindowOperation


class ContextWindowPolicy(ABC):
    """Decides which sequence of ContextWindowOperation instances to apply when
    the window reaches capacity. Concrete subclasses encode a specific eviction
    strategy — slide the window, compress via summarisation, truncate individual
    messages, or any composition thereof. The policy is stateless: given the same
    message list and capacity it always produces the same operation pipeline,
    which the ContextWindowOperationManager then executes. applies() says when the
    window asks for operations at all: once it is full, unless a policy also watches
    something else, such as the size of what the messages hold."""

    @abstractmethod
    def resolve(self, messages: list[MessageBase],
        capacity: int) -> list[ContextWindowOperation]:
        raise NotImplementedError("Must be implemented")

    def applies(self, messages: list[MessageBase], capacity: int) -> bool:
        return len(messages) >= capacity
