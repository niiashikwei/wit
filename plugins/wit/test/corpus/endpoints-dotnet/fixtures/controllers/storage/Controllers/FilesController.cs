using Microsoft.AspNetCore.Mvc;

namespace Storage.Controllers;

[ApiController]
[Route("api/files")]
public class FilesController : ControllerBase
{
    private readonly IBlobStore _blobs;

    public FilesController(IBlobStore blobs)
    {
        _blobs = blobs;
    }

    [HttpHead("{name}")]
    public async Task<IActionResult> Exists(string name) => await _blobs.ExistsAsync(name) ? Ok() : NotFound();

    [HttpOptions]
    public IActionResult Options()
    {
        Response.Headers.Allow = "GET, HEAD, POST, PUT, OPTIONS";
        return Ok();
    }

    [HttpGet]
    [Route("{name}/download")]
    public async Task<IActionResult> Download(string name)
    {
        var stream = await _blobs.OpenReadAsync(name);
        return File(stream, ContentType(name), name);
    }

    [Route("{name}/meta")]
    [HttpGet]
    [HttpHead]
    public async Task<IActionResult> Meta(string name) => Ok(await _blobs.StatAsync(name));

    [HttpPost("upload")]
    [RequestSizeLimit(10_000_000)]
    public async Task<IActionResult> Upload(IFormFile file)
    {
        await using var s = file.OpenReadStream();
        await _blobs.WriteAsync(file.FileName, s);
        return Created($"/api/files/{file.FileName}/download", null);
    }

    [HttpPut("{*path}")]
    public async Task<IActionResult> Put(string path)
    {
        await _blobs.WriteAsync(path, Request.Body);
        return NoContent();
    }

    [HttpGet("~/files/{**slug}")]
    public IActionResult Public(string slug) => Redirect($"https://cdn.example.com/{slug}");

    [Route("sync")]
    public async Task<IActionResult> Sync()
    {
        await _blobs.SyncAsync();
        return Ok();
    }

    public IActionResult Ping() => Ok("pong");

    private static string ContentType(string name) =>
        name.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ? "image/png" : "application/octet-stream";
}
