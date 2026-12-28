using Microsoft.AspNetCore.Mvc;

var builder = WebApplication.CreateSlimBuilder(args);
var app = builder.Build();

app.MapPatch("/users/{id}/email", (int id, [FromBody] string email) => Results.NoContent());
app.MapMethods("/users/{id}", new[] { "PUT", "PATCH" }, (int id) => Results.NoContent());
app.MapMethods("/webdav/{*path}", ["PROPFIND", "MKCOL"], (string path) => Results.StatusCode(207));
app.MapGet("/files/{**path}", (string path) => Results.File(path));
app.MapGet("/search", ([FromQuery(Name = "q")] string query) => Results.Ok(query));
app.MapPost("/items/{id:int:min(1)}", (int id) => Results.Created($"/items/{id}", null));
app.MapGet("/ünïcödé/{name}", (string name) => name);
app.MapDelete(@"/verbatim/{id}", (int id) => Results.NoContent());

app.Run();
