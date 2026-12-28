import os

API_V1_STR = "/api/v1"
SECRET_KEY = os.environ.get("SECRET_KEY", "changethis")
DATABASE_URL = "postgresql://app:hunter2@db:5432/app"
