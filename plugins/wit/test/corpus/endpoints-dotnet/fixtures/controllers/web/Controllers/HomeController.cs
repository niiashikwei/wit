using System.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Web.Models;

namespace Web.Controllers;

public class HomeController : Controller
{
    private readonly ILogger<HomeController> _logger;

    public HomeController(ILogger<HomeController> logger)
    {
        _logger = logger;
    }

    [Route("")]
    [Route("home")]
    [Route("home/index")]
    public IActionResult Index()
    {
        return View();
    }

    [Route("about")]
    public IActionResult About() => View();

    [HttpGet("contact")]
    public IActionResult Contact() => View(new ContactModel());

    [HttpPost("contact")]
    [ValidateAntiForgeryToken]
    public IActionResult Contact(ContactModel model)
    {
        if (!ModelState.IsValid)
        {
            return View("Contact", model);
        }

        TempData["Sent"] = true;
        return RedirectToAction(nameof(Index));
    }

    [Route("error/{code:int}")]
    [ResponseCache(Duration = 0, Location = ResponseCacheLocation.None, NoStore = true)]
    public IActionResult Error(int code)
    {
        return View(new ErrorViewModel { RequestId = Activity.Current?.Id ?? HttpContext.TraceIdentifier, Code = code });
    }

    [HttpGet("privacy", Name = "privacy")]
    public IActionResult Privacy() => View();
}
