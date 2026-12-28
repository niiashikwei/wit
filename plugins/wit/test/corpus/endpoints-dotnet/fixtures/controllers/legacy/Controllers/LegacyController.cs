using Microsoft.AspNetCore.Mvc;

namespace Legacy.Controllers;

[ApiController]
[Route("api/legacy")]
public class LegacyController : ControllerBase
{
    private const string Doc = "Old clients used [HttpDelete(\"purge\")] here.";

    [HttpGet("current")]
    public IActionResult Current() => Ok();

    // [HttpGet("old")]
    // public IActionResult Old() => Ok();

    /*
    [HttpPost("bulk")]
    public IActionResult Bulk(IEnumerable<Item> items) => Ok();
    */

    /// <summary>Replaces <c>[HttpGet("v1/current")]</c>.</summary>
    [HttpGet("v2/current")]
    public IActionResult CurrentV2() => Ok();

    [HttpGet("doc")]
    public string Docs() => Doc;

    [Obsolete("Use v2/current")]
    [HttpGet("deprecated")]
    public IActionResult Deprecated() => Ok();

    // [HttpPut("disabled")]
    [NonAction]
    public IActionResult Disabled() => Ok();

    //[HttpPatch("{id}")]
    private IActionResult Patch(int id) => Ok(id);
}
