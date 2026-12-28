namespace Classic;

public class Startup
{
    public Startup(IConfiguration configuration) => Configuration = configuration;

    public IConfiguration Configuration { get; }

    public void ConfigureServices(IServiceCollection services)
    {
        services.AddControllersWithViews();
        services.AddSignalR();
        services.AddGrpc();
    }

    public void Configure(IApplicationBuilder app, IWebHostEnvironment env)
    {
        if (env.IsDevelopment())
        {
            app.UseDeveloperExceptionPage();
        }
        else
        {
            app.UseExceptionHandler("/Home/Error");
            app.UseHsts();
        }

        app.UseRouting();
        app.UseAuthorization();

        app.UseEndpoints(endpoints =>
        {
            endpoints.MapGet("/", async context => await context.Response.WriteAsync("Hello"));
            endpoints.MapGet("/hello/{name:alpha}", async context =>
            {
                var name = context.Request.RouteValues["name"];
                await context.Response.WriteAsync($"Hello {name}!");
            });
            endpoints.MapPost("/upload", HandleUpload);
            endpoints.MapControllers();
            endpoints.MapHub<NotificationHub>("/notifications");
            endpoints.MapGrpcService<GreeterService>();
            endpoints.MapControllerRoute(name: "default", pattern: "{controller=Home}/{action=Index}/{id?}");
            endpoints.MapFallbackToController("Index", "Home");
        });

        app.Map("/legacy", legacy => legacy.Run(async ctx => await ctx.Response.WriteAsync("legacy")));
        app.MapWhen(ctx => ctx.Request.Path.StartsWithSegments("/api"), b => b.UseMiddleware<ApiKeyMiddleware>());
    }

    private static Task HandleUpload(HttpContext context) => Task.CompletedTask;
}
