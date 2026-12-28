namespace Clients.Contracts;

public interface IGitHost
{
    Task<IReadOnlyList<string>> ListRepositoriesAsync(string owner);
    Task<string> CreateRepositoryAsync(string owner, string name, bool isPrivate);
    Task DeleteRepositoryAsync(string owner, string name);
    Task<int> OpenPullRequestAsync(string repo, string head, string baseBranch, string title);
    Task MergePullRequestAsync(string repo, int number);
    Task<IReadOnlyList<string>> ListWebhooksAsync(string repo);
}

public interface IIssueTracker
{
    Task<string> CreateIssueAsync(string project, string title, string body);
    Task CloseIssueAsync(string id);
    Task CommentAsync(string id, string text);
    Task<IReadOnlyList<string>> SearchAsync(string query);
    Task AssignAsync(string id, string user);
}

public interface IChatClient
{
    Task PostAsync(string channel, string text);
    Task<string> UploadFileAsync(string channel, string name, byte[] bytes);
    Task ReactAsync(string channel, string messageId, string emoji);
    Task<IReadOnlyList<string>> ChannelsAsync();
}

public interface IGeocoder
{
    Task<(double Lat, double Lng)?> GeocodeAsync(string address);
    Task<string?> ReverseAsync(double lat, double lng);
    Task<IReadOnlyList<string>> AutocompleteAsync(string partial);
}

public interface ISmsGateway
{
    Task<string> SendAsync(string to, string body);
    Task<string> StatusAsync(string messageId);
    Task<decimal> BalanceAsync();
}

public interface ITranslator
{
    Task<string> TranslateAsync(string text, string to, string? from = null);
    Task<string> DetectLanguageAsync(string text);
    IReadOnlyList<string> SupportedLanguages { get; }
}
