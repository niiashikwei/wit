using Microsoft.AspNetCore.Mvc;

namespace I18n.Controllers;

[ApiController]
[Route(@"api/i18n")]
public class LocalizationController : ControllerBase
{
    private readonly IStringStore _strings;

    public LocalizationController(IStringStore strings) => _strings = strings;

    [HttpGet(@"cultures")]
    public IEnumerable<string> Cultures() => _strings.Cultures();

    [HttpGet("cultures/{culture}/strings")]
    public IDictionary<string, string> Strings(string culture) => _strings.For(culture);

    [HttpGet("città/{nome}")]
    public string Citta(string nome) => $"Ciao, {nome}";

    [HttpGet("\u00fcbersicht")]
    public string Overview() => "Übersicht";

    [HttpPut("cultures/{culture}/strings/{key}")]
    public IActionResult Set(string culture, string key, [FromBody] string value)
    {
        _strings.Set(culture, key, value);
        return NoContent();
    }
}
