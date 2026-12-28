import logging
from typing import Callable, Dict, List, Type

from allocation.domain import commands, events

logger = logging.getLogger(__name__)


class MessageBus:
    def __init__(self, uow, event_handlers: Dict[Type[events.Event], List[Callable]], command_handlers: Dict[Type[commands.Command], Callable]):
        self.uow = uow
        self.event_handlers = event_handlers
        self.command_handlers = command_handlers

    def handle(self, message):
        queue = [message]
        while queue:
            message = queue.pop(0)
            if isinstance(message, events.Event):
                for handler in self.event_handlers[type(message)]:
                    handler(message)
            else:
                self.command_handlers[type(message)](message)
