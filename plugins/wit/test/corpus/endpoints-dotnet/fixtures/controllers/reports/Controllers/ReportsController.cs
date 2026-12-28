using Microsoft.AspNetCore.Mvc;
using Refit;

namespace Reports;

public interface IGitHubApi
{
    [Get("/users/{user}")]
    Task<GitHubUser> GetUser(string user);

    [Post("/repos/{owner}/{repo}/issues")]
    Task<Issue> CreateIssue(string owner, string repo, [Body] NewIssue issue);

    [HttpGet("contract/{id}")]
    Task<Report> Contract(int id);
}

[NonController]
public class InternalToolsController : ControllerBase
{
    [HttpGet("tools/reindex")]
    public IActionResult Reindex() => Ok();
}

internal class HiddenController : ControllerBase
{
    [HttpGet("hidden")]
    public IActionResult Hidden() => Ok();
}

class DefaultAccessController : ControllerBase
{
    [HttpGet("default-access")]
    public IActionResult Get() => Ok();
}

public class GenericController<T> : ControllerBase where T : class
{
    [HttpGet("generic")]
    public IActionResult List() => Ok(Array.Empty<T>());
}

public abstract class ReportControllerBase : ControllerBase
{
    protected IActionResult Csv(string body) => File(System.Text.Encoding.UTF8.GetBytes(body), "text/csv");
}

public class ReportsController : ReportControllerBase
{
    [HttpGet("reports/daily")]
    public IActionResult Daily() => Csv("day");

    [HttpGet("reports/monthly/{year:int}/{month:int}")]
    public IActionResult Monthly(int year, int month) => Csv($"{year}-{month}");

    [HttpGet("reports/static")]
    public static IActionResult Static() => new OkResult();

    [HttpGet("reports/generic/{id}")]
    public IActionResult Generic<TKey>(TKey id) => Ok(id);

    [HttpGet("reports/protected")]
    protected IActionResult Protected() => Ok();

    [HttpGet("reports/internal")]
    internal IActionResult Internal() => Ok();

    public class ExportController : ControllerBase
    {
        [HttpGet("reports/export")]
        public IActionResult Export() => Ok();
    }
}

public class PocoController
{
    [HttpGet("poco")]
    public string Get() => "plain";
}
