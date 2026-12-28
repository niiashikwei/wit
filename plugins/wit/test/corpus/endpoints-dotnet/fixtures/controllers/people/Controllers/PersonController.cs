using Microsoft.AspNetCore.Mvc;

namespace People.Controllers;

[ApiController]
[ControllerName("people")]
[Route("api/[controller]")]
public class PersonController : ControllerBase
{
    private readonly IPeople _people;

    public PersonController(IPeople people) => _people = people;

    [HttpGet]
    public IAsyncEnumerable<Person> All() => _people.AllAsync();

    [HttpGet("[action]")]
    public Task<IReadOnlyList<Person>> Search([FromQuery] string q) => _people.SearchAsync(q);

    [HttpGet("[action]/{id}")]
    [ActionName("photo")]
    public async Task<IActionResult> GetPhotoAsync(int id)
    {
        var bytes = await _people.PhotoAsync(id);
        return bytes is null ? NotFound() : File(bytes, "image/jpeg");
    }

    [HttpPost("{id}/[action]")]
    public async Task<IActionResult> MergeAsync(int id, [FromQuery] int into)
    {
        await _people.MergeAsync(id, into);
        return NoContent();
    }
}
