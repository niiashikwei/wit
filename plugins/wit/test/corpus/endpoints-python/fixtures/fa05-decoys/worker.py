from celery import Celery

celery = Celery("tasks", broker="redis://localhost:6379/0")


@celery.task
def send_report(report_id):
    import requests

    requests.get(f"https://reports.example.com/{report_id}")


class Cache:
    def get(self, key):
        def wrap(fn):
            return fn

        return wrap


cache = Cache()


@cache.get("/users/{id}")
def not_a_route():
    pass
