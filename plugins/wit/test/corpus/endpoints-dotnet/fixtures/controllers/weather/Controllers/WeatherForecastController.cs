using Asp.Versioning;
using Microsoft.AspNetCore.Mvc;

namespace Weather.Controllers;

[ApiController]
[ApiVersion("1.0")]
[ApiVersion("2.0")]
[Route("api/v{version:apiVersion}/[controller]")]
public class WeatherForecastController : ControllerBase
{
    private static readonly string[] Summaries =
    [
        "Freezing", "Bracing", "Chilly", "Cool", "Mild", "Warm", "Balmy", "Hot", "Sweltering", "Scorching"
    ];

    [HttpGet]
    [MapToApiVersion("1.0")]
    public IEnumerable<WeatherForecast> Get()
    {
        return Enumerable.Range(1, 5).Select(index => new WeatherForecast
        {
            Date = DateOnly.FromDateTime(DateTime.Now.AddDays(index)),
            TemperatureC = Random.Shared.Next(-20, 55),
            Summary = Summaries[Random.Shared.Next(Summaries.Length)]
        })
        .ToArray();
    }

    [HttpGet("{city}")]
    public WeatherForecast ForCity(string city) => new() { Summary = city };

    [HttpGet("{city}/hourly")]
    [MapToApiVersion("2.0")]
    public IEnumerable<WeatherForecast> Hourly(string city) => Array.Empty<WeatherForecast>();

    [HttpPost("{city}/alerts")]
    [MapToApiVersion("2.0")]
    public IActionResult Subscribe(string city, AlertRequest request) => Accepted();
}
