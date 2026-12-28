import typer

app = typer.Typer()


@app.command()
def create(name: str):
    typer.echo(f"Creating user: {name}")


@app.callback()
def main():
    """Manage users.

    @app.get("/users")
    """
