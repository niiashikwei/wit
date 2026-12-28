using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;

namespace Identity.Api.Controllers;

[Route("api/[controller]/[action]")]
[ApiController]
public class AccountController : ControllerBase
{
    private readonly SignInManager<AppUser> _signIn;
    private readonly ITokenService _tokens;

    public AccountController(SignInManager<AppUser> signIn, ITokenService tokens)
    {
        _signIn = signIn;
        _tokens = tokens;
    }

    [HttpPost]
    [AllowAnonymous]
    public async Task<IActionResult> Login(LoginRequest request)
    {
        var result = await _signIn.PasswordSignInAsync(request.Email, request.Password, request.Remember, lockoutOnFailure: true);
        if (!result.Succeeded)
        {
            return Unauthorized();
        }

        return Ok(await _tokens.IssueAsync(request.Email));
    }

    [HttpPost]
    public async Task<IActionResult> LogoutAsync()
    {
        await _signIn.SignOutAsync();
        return NoContent();
    }

    [HttpPost]
    [ActionName("refresh-token")]
    public async Task<IActionResult> RefreshAsync([FromBody] string refreshToken)
    {
        return Ok(await _tokens.RefreshAsync(refreshToken));
    }

    [HttpGet]
    public IActionResult Me() => Ok(new { name = User.Identity?.Name });

    [HttpGet("{provider}")]
    [AllowAnonymous]
    public IActionResult External(string provider, string? returnUrl = null)
    {
        var redirectUrl = Url.Action(nameof(ExternalCallback), new { returnUrl });
        var properties = _signIn.ConfigureExternalAuthenticationProperties(provider, redirectUrl);
        return Challenge(properties, provider);
    }

    [HttpGet]
    [AllowAnonymous]
    public async Task<IActionResult> ExternalCallback(string? returnUrl = null)
    {
        var info = await _signIn.GetExternalLoginInfoAsync();
        return info is null ? Unauthorized() : LocalRedirect(returnUrl ?? "/");
    }

    [HttpPost, HttpPut]
    public async Task<IActionResult> Profile(ProfileDto profile)
    {
        await Task.CompletedTask;
        return Ok(profile);
    }
}
