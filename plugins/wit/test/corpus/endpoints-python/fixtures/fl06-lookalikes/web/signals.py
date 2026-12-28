class Bus:
    """A message bus whose subscribe decorator is called route."""

    def route(self, topic):
        def wrap(fn):
            return fn

        return wrap


bus = Bus()
