using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Admin.Areas.Admin.Controllers;

[Area("Admin")]
[Route("[area]/[controller]")]
[Authorize(Roles = "Admin")]
public class UsersController : Controller
{
    private readonly IUserDirectory _directory;
    private readonly ILogger<UsersController> _log;

    public UsersController(IUserDirectory directory, ILogger<UsersController> log)
    {
        _directory = directory;
        _log = log;
    }

    [HttpGet("")]
    public async Task<IActionResult> Index(string? filter)
    {
        var users = await _directory.SearchAsync(filter);
        return View(users);
    }

    [HttpGet("{id}")]
    public async Task<IActionResult> Details(string id)
    {
        var user = await _directory.FindAsync(id);
        return user is null ? NotFound() : View(user);
    }

    [HttpGet("create")]
    public IActionResult Create() => View(new CreateUserModel());

    [HttpPost("create")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Create(CreateUserModel model)
    {
        if (!ModelState.IsValid)
        {
            return View(model);
        }

        var id = await _directory.CreateAsync(model);
        return RedirectToAction(nameof(Details), new { id });
    }

    [HttpPost("{id}/lock")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Lock(string id)
    {
        await _directory.LockAsync(id);
        _log.LogInformation("Locked {User}", id);
        return RedirectToAction("Index", "Users", new { area = "Admin" });
    }

    public override void OnActionExecuting(ActionExecutingContext context)
    {
        ViewData["Section"] = "Users";
        base.OnActionExecuting(context);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _directory.Dispose();
        }

        base.Dispose(disposing);
    }
}
