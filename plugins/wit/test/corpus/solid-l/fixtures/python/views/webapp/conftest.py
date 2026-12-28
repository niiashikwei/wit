import pytest

from webapp.views import BaseView


class StubView(BaseView):
    def post(self, request):
        pass


@pytest.fixture
def view():
    return StubView()
