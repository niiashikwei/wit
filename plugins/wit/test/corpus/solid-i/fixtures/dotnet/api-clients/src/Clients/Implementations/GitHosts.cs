using System.Net.Http.Json;
using Clients.Contracts;
using Octokit;

namespace Clients.Implementations;

public sealed class GitHubHost : IGitHost
{
    private readonly GitHubClient _gh;

    public GitHubHost(GitHubClient gh) => _gh = gh;

    public async Task<IReadOnlyList<string>> ListRepositoriesAsync(string owner) =>
        (await _gh.Repository.GetAllForUser(owner)).Select(r => r.FullName).ToList();

    public async Task<string> CreateRepositoryAsync(string owner, string name, bool isPrivate) =>
        (await _gh.Repository.Create(new NewRepository(name) { Private = isPrivate })).FullName;

    public Task DeleteRepositoryAsync(string owner, string name) => _gh.Repository.Delete(owner, name);

    public async Task<int> OpenPullRequestAsync(string repo, string head, string baseBranch, string title)
    {
        var parts = repo.Split('/');
        return (await _gh.PullRequest.Create(parts[0], parts[1], new NewPullRequest(title, head, baseBranch))).Number;
    }

    public async Task MergePullRequestAsync(string repo, int number)
    {
        var parts = repo.Split('/');
        await _gh.PullRequest.Merge(parts[0], parts[1], number, new MergePullRequest());
    }

    public async Task<IReadOnlyList<string>> ListWebhooksAsync(string repo)
    {
        var parts = repo.Split('/');
        return (await _gh.Repository.Hooks.GetAll(parts[0], parts[1])).Select(h => h.Url).ToList();
    }
}

public sealed class GiteaHost : IGitHost
{
    private readonly HttpClient _http;

    public GiteaHost(HttpClient http) => _http = http;

    public async Task<IReadOnlyList<string>> ListRepositoriesAsync(string owner) =>
        (await _http.GetFromJsonAsync<List<GiteaRepo>>($"/api/v1/users/{owner}/repos"))!.Select(r => r.FullName).ToList();

    public async Task<string> CreateRepositoryAsync(string owner, string name, bool isPrivate)
    {
        var res = await _http.PostAsJsonAsync("/api/v1/user/repos", new { name, @private = isPrivate });
        res.EnsureSuccessStatusCode();
        return $"{owner}/{name}";
    }

    public Task DeleteRepositoryAsync(string owner, string name) => _http.DeleteAsync($"/api/v1/repos/{owner}/{name}");

    public Task<int> OpenPullRequestAsync(string repo, string head, string baseBranch, string title) =>
        throw new NotImplementedException();

    public Task MergePullRequestAsync(string repo, int number) => throw new NotImplementedException();

    public Task<IReadOnlyList<string>> ListWebhooksAsync(string repo) => throw new NotImplementedException();

    private sealed record GiteaRepo(string FullName);
}

public sealed class LocalBareHost : IGitHost
{
    private readonly string _root;

    public LocalBareHost(string root) => _root = root;

    public Task<IReadOnlyList<string>> ListRepositoriesAsync(string owner) =>
        Task.FromResult<IReadOnlyList<string>>(Directory.GetDirectories(Path.Combine(_root, owner)).Select(Path.GetFileName).ToList()!);

    public Task<string> CreateRepositoryAsync(string owner, string name, bool isPrivate)
    {
        LibGit2Sharp.Repository.Init(Path.Combine(_root, owner, name + ".git"), isBare: true);
        return Task.FromResult($"{owner}/{name}");
    }

    public Task DeleteRepositoryAsync(string owner, string name)
    {
        Directory.Delete(Path.Combine(_root, owner, name + ".git"), recursive: true);
        return Task.CompletedTask;
    }

    public Task<int> OpenPullRequestAsync(string repo, string head, string baseBranch, string title) =>
        throw new NotSupportedException("bare repositories have no pull requests");

    public Task MergePullRequestAsync(string repo, int number) =>
        throw new NotSupportedException("bare repositories have no pull requests");

    public Task<IReadOnlyList<string>> ListWebhooksAsync(string repo) => Task.FromResult<IReadOnlyList<string>>(Array.Empty<string>());
}
