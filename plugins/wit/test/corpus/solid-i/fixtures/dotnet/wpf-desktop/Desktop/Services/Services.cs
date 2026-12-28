using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;

namespace Desktop.Services
{
    public interface IDialogService
    {
        bool Confirm(string title, string message);
        string? OpenFile(string filter);
        string? SaveFile(string filter, string suggestedName);
        void ShowError(string message);
    }

    public interface ISettingsStore
    {
        string? Read(string key);
        void Write(string key, string value);
        IReadOnlyDictionary<string, string> ReadAll();
        void Reset();
    }

    public interface IUpdateChecker
    {
        Task<Version?> LatestAsync();
        Task DownloadAsync(Version version, IProgress<double> progress);
        void ScheduleInstall();
    }

    public class WpfDialogService : IDialogService
    {
        public bool Confirm(string title, string message) =>
            System.Windows.MessageBox.Show(message, title, System.Windows.MessageBoxButton.YesNo) == System.Windows.MessageBoxResult.Yes;

        public string? OpenFile(string filter)
        {
            var dlg = new Microsoft.Win32.OpenFileDialog { Filter = filter };
            return dlg.ShowDialog() == true ? dlg.FileName : null;
        }

        public string? SaveFile(string filter, string suggestedName)
        {
            throw new NotImplementedException();
        }

        public void ShowError(string message) => System.Windows.MessageBox.Show(message, "Error");
    }

    public class JsonSettingsStore : ISettingsStore
    {
        private readonly string _path;
        private Dictionary<string, string> _values;

        public JsonSettingsStore(string path)
        {
            _path = path;
            _values = File.Exists(path)
                ? System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(path)) ?? new()
                : new();
        }

        public string? Read(string key) => _values.TryGetValue(key, out var v) ? v : null;

        public void Write(string key, string value)
        {
            _values[key] = value;
            File.WriteAllText(_path, System.Text.Json.JsonSerializer.Serialize(_values));
        }

        public IReadOnlyDictionary<string, string> ReadAll() => _values;

        public void Reset()
        {
            _values = new();
            File.Delete(_path);
        }
    }

    public class RegistrySettingsStore : ISettingsStore
    {
        private const string Root = @"Software\Desktop";

        public string? Read(string key) => Microsoft.Win32.Registry.CurrentUser.OpenSubKey(Root)?.GetValue(key) as string;

        public void Write(string key, string value) => Microsoft.Win32.Registry.CurrentUser.CreateSubKey(Root).SetValue(key, value);

        public IReadOnlyDictionary<string, string> ReadAll() => throw new NotSupportedException();

        public void Reset() { }
    }

    public class GitHubUpdateChecker : IUpdateChecker
    {
        private readonly System.Net.Http.HttpClient _http = new();

        public async Task<Version?> LatestAsync()
        {
            var tag = await _http.GetStringAsync("https://example.invalid/releases/latest");
            return Version.TryParse(tag.TrimStart('v'), out var v) ? v : null;
        }

        public Task DownloadAsync(Version version, IProgress<double> progress)
        {
            throw new NotImplementedException("downloads open the browser for now");
        }

        public void ScheduleInstall()
        {
            throw new NotImplementedException("downloads open the browser for now");
        }
    }

    public class DisabledUpdateChecker : IUpdateChecker
    {
        public Task<Version?> LatestAsync() => Task.FromResult<Version?>(null);
        public Task DownloadAsync(Version version, IProgress<double> progress) => Task.CompletedTask;
        public void ScheduleInstall() { }
    }
}
