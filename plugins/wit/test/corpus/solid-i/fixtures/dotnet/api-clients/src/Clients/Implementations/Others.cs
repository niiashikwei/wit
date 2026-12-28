using System.Net.Http.Json;
using Clients.Contracts;

namespace Clients.Implementations
{
    public class JiraTracker : IIssueTracker
    {
        private readonly HttpClient _http;

        public JiraTracker(HttpClient http) => _http = http;

        public async Task<string> CreateIssueAsync(string project, string title, string body)
        {
            var res = await _http.PostAsJsonAsync("/rest/api/3/issue", new { fields = new { project = new { key = project }, summary = title, description = body } });
            return (await res.Content.ReadFromJsonAsync<Dictionary<string, string>>())!["key"];
        }

        public Task CloseIssueAsync(string id) => _http.PostAsJsonAsync($"/rest/api/3/issue/{id}/transitions", new { transition = new { id = "31" } });

        public Task CommentAsync(string id, string text) => _http.PostAsJsonAsync($"/rest/api/3/issue/{id}/comment", new { body = text });

        public async Task<IReadOnlyList<string>> SearchAsync(string query) =>
            (await _http.GetFromJsonAsync<List<string>>($"/rest/api/3/search?jql={Uri.EscapeDataString(query)}"))!;

        public Task AssignAsync(string id, string user) => throw new NotImplementedException();
    }

    public class GitHubIssuesTracker : IIssueTracker
    {
        private readonly HttpClient _http;

        public GitHubIssuesTracker(HttpClient http) => _http = http;

        public async Task<string> CreateIssueAsync(string project, string title, string body)
        {
            var res = await _http.PostAsJsonAsync($"/repos/{project}/issues", new { title, body });
            return (await res.Content.ReadFromJsonAsync<Dictionary<string, object>>())!["number"].ToString()!;
        }

        public Task CloseIssueAsync(string id) => _http.PatchAsJsonAsync($"/issues/{id}", new { state = "closed" });

        public Task CommentAsync(string id, string text) => _http.PostAsJsonAsync($"/issues/{id}/comments", new { body = text });

        public async Task<IReadOnlyList<string>> SearchAsync(string query) =>
            (await _http.GetFromJsonAsync<List<string>>($"/search/issues?q={Uri.EscapeDataString(query)}"))!;

        public Task AssignAsync(string id, string user) => _http.PostAsJsonAsync($"/issues/{id}/assignees", new { assignees = new[] { user } });
    }

    public class SlackChatClient : IChatClient
    {
        private readonly HttpClient _http;

        public SlackChatClient(HttpClient http) => _http = http;

        public Task PostAsync(string channel, string text) => _http.PostAsJsonAsync("/api/chat.postMessage", new { channel, text });

        public Task<string> UploadFileAsync(string channel, string name, byte[] bytes)
        {
            throw new NotImplementedException("files.upload v2 needs a two-step flow");
        }

        public Task ReactAsync(string channel, string messageId, string emoji) =>
            _http.PostAsJsonAsync("/api/reactions.add", new { channel, timestamp = messageId, name = emoji });

        public async Task<IReadOnlyList<string>> ChannelsAsync() =>
            (await _http.GetFromJsonAsync<List<string>>("/api/conversations.list"))!;
    }

    public class TeamsChatClient : IChatClient
    {
        private readonly string _webhook;
        private readonly HttpClient _http = new();

        public TeamsChatClient(string webhook) => _webhook = webhook;

        public Task PostAsync(string channel, string text) => _http.PostAsJsonAsync(_webhook, new { text });

        public Task<string> UploadFileAsync(string channel, string name, byte[] bytes) => throw new NotSupportedException();

        public Task ReactAsync(string channel, string messageId, string emoji) => Task.CompletedTask;

        public Task<IReadOnlyList<string>> ChannelsAsync() => throw new NotSupportedException();
    }

    public class NominatimGeocoder : IGeocoder
    {
        private readonly HttpClient _http;

        public NominatimGeocoder(HttpClient http) => _http = http;

        public async Task<(double Lat, double Lng)?> GeocodeAsync(string address)
        {
            var hits = await _http.GetFromJsonAsync<List<Dictionary<string, string>>>($"/search?format=json&q={Uri.EscapeDataString(address)}");
            if (hits is null || hits.Count == 0) return null;
            return (double.Parse(hits[0]["lat"]), double.Parse(hits[0]["lon"]));
        }

        public async Task<string?> ReverseAsync(double lat, double lng) =>
            (await _http.GetFromJsonAsync<Dictionary<string, object>>($"/reverse?format=json&lat={lat}&lon={lng}"))?["display_name"]?.ToString();

        public Task<IReadOnlyList<string>> AutocompleteAsync(string partial)
        {
            throw new NotSupportedException("Nominatim's usage policy forbids autocomplete");
        }
    }

    public class TwilioSmsGateway : ISmsGateway
    {
        private readonly HttpClient _http;

        public TwilioSmsGateway(HttpClient http) => _http = http;

        public async Task<string> SendAsync(string to, string body)
        {
            var res = await _http.PostAsync("/Messages.json", new FormUrlEncodedContent(new Dictionary<string, string> { ["To"] = to, ["Body"] = body }));
            return (await res.Content.ReadFromJsonAsync<Dictionary<string, string>>())!["sid"];
        }

        public async Task<string> StatusAsync(string messageId) =>
            (await _http.GetFromJsonAsync<Dictionary<string, string>>($"/Messages/{messageId}.json"))!["status"];

        public Task<decimal> BalanceAsync() => throw new NotImplementedException();
    }

    public class DeepLTranslator : ITranslator
    {
        private readonly HttpClient _http;

        public DeepLTranslator(HttpClient http) => _http = http;

        public async Task<string> TranslateAsync(string text, string to, string? from = null)
        {
            var res = await _http.PostAsJsonAsync("/v2/translate", new { text = new[] { text }, target_lang = to, source_lang = from });
            return (await res.Content.ReadFromJsonAsync<Dictionary<string, List<Dictionary<string, string>>>>())!["translations"][0]["text"];
        }

        public Task<string> DetectLanguageAsync(string text) => throw new NotImplementedException();

        public IReadOnlyList<string> SupportedLanguages => new[] { "EN", "DE", "FR", "NL" };
    }

    public class EchoTranslator : ITranslator
    {
        public Task<string> TranslateAsync(string text, string to, string? from = null) => Task.FromResult(text);
        public Task<string> DetectLanguageAsync(string text) => Task.FromResult("und");
        public IReadOnlyList<string> SupportedLanguages => Array.Empty<string>();
    }
}
