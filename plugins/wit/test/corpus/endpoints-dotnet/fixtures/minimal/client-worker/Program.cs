using System.Net.Http.Json;

// A console client of the Todo API: it calls routes, it declares none.
var http = new HttpClient { BaseAddress = new Uri("https://localhost:5001") };

var todos = await http.GetFromJsonAsync<Todo[]>("/todos");
var created = await http.PostAsJsonAsync("/todos", new Todo(0, "write docs", false));
await http.PutAsJsonAsync("/todos/1", new Todo(1, "write docs", true));
await http.DeleteAsync("/todos/1");
var request = new HttpRequestMessage(HttpMethod.Get, "/todos/2");
var sent = await http.SendAsync(request);
var patch = await http.PatchAsync("/todos/3", JsonContent.Create(new { done = true }));

Console.WriteLine("Try app.MapGet(\"/fake\", () => 1) in your own app");
var sample = @"app.MapPost(""/verbatim"", () => 1);";
var id = 4;
var tmpl = $"app.MapDelete(\"/todos/{id}\")";

// app.MapGet("/commented", () => "no");
/* app.MapPut("/block", () => "no"); */
#if NEVER
#endif

record Todo(int Id, string Title, bool Done);
