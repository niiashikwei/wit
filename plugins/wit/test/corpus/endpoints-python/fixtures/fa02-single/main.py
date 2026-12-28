"""A todo service.

Usage in another module::

    @app.get("/todos/archived")
    def list_archived(): ...
"""
from typing import Optional

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

app = FastAPI()

todos: dict[int, dict] = {}


def some_cache(ttl):
    def wrap(fn):
        return fn

    return wrap


@app.on_event("startup")
async def startup():
    todos.clear()


@app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Process-Time"] = "0"
    return response


@app.exception_handler(ValueError)
async def value_error_handler(request: Request, exc: ValueError):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.get("/todos")
def list_todos(done: Optional[bool] = None):
    return list(todos.values())


@app.post("/todos", status_code=201)
def create_todo(todo: dict):
    todos[len(todos) + 1] = todo
    return todo


@app.get('/todos/{todo_id}')
def get_todo(todo_id: int):
    return todos[todo_id]


@app.put("/todos/{todo_id}")
def replace_todo(todo_id: int, todo: dict):
    todos[todo_id] = todo
    return todo


@app.patch("/todos/{todo_id}")
def update_todo(todo_id: int, todo: dict):
    todos[todo_id].update(todo)
    return todos[todo_id]


@app.delete("/todos/{todo_id}")
def delete_todo(todo_id: int):
    todos.pop(todo_id)


@app.head("/todos")
def head_todos():
    return None


@app.options("/todos")
def options_todos():
    return {"allow": "GET, POST"}


@app.get("/files/{file_path:path}")
async def read_file(file_path: str):
    return {"file_path": file_path}


@app.get("/search", response_model=list[dict])
@some_cache(ttl=60)
async def search(q: str = ""):
    # @app.get("/search/legacy") was removed in 2.0
    return []


def helper():
    s = "@app.post('/not-a-route')"
    return s
