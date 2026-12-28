from typing import Protocol


class Response:
    def __init__(self, status: int, body: str = "") -> None:
        self.status = status
        self.body = body


class BaseView:
    template = "base.html"

    def get(self, request) -> Response:
        return Response(200, self.render(request))

    def post(self, request) -> Response:
        return Response(201, self.handle(request))

    def delete(self, request) -> Response:
        self.remove(request)
        return Response(204)

    @property
    def title(self) -> str:
        return self.template.removesuffix(".html").title()

    def render(self, request) -> str:
        return f"<h1>{self.title}</h1>"


class ReadOnlyView(BaseView):
    def post(self, request) -> Response:
        raise NotImplementedError("this view is read-only")

    def delete(self, request) -> Response:
        raise NotImplementedError("this view is read-only")


class ReportView(BaseView):
    @property
    def title(self) -> str:
        raise NotImplementedError

    async def get(self, request) -> Response:
        return Response(200, await self.render_async(request))


class Renderable(Protocol):
    def render(self) -> str: ...


class Widget(Renderable):
    def render(self) -> str:
        raise NotImplementedError
