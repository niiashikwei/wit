using System;
using System.Collections;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.CompilerServices;

namespace Desktop.ViewModels
{
    public abstract class ViewModelBase : INotifyPropertyChanged
    {
        public event PropertyChangedEventHandler? PropertyChanged;

        protected void OnPropertyChanged([CallerMemberName] string? name = null) =>
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
    }

    public class CustomerViewModel : ViewModelBase, IDataErrorInfo
    {
        private string _email = "";

        public string Email
        {
            get => _email;
            set { _email = value; OnPropertyChanged(); }
        }

        public string Error
        {
            get { throw new NotImplementedException(); }
        }

        public string this[string columnName] =>
            columnName == nameof(Email) && !_email.Contains('@') ? "Enter a valid email" : string.Empty;
    }

    public class SettingsViewModel : ViewModelBase, INotifyDataErrorInfo
    {
        private readonly Dictionary<string, List<string>> _errors = new();

        public bool HasErrors => _errors.Count > 0;

        public event EventHandler<DataErrorsChangedEventArgs>? ErrorsChanged;

        public IEnumerable GetErrors(string? propertyName) =>
            propertyName is not null && _errors.TryGetValue(propertyName, out var list) ? list : Array.Empty<string>();

        public void SetError(string property, string message)
        {
            _errors[property] = new List<string> { message };
            ErrorsChanged?.Invoke(this, new DataErrorsChangedEventArgs(property));
        }
    }

    public class ShellViewModel : ViewModelBase, IDisposable
    {
        private readonly IDisposable _subscription;

        public ShellViewModel(IObservable<string> titles)
        {
            _subscription = titles.Subscribe(new TitleObserver(this));
        }

        public string Title { get; private set; } = "";

        public void Dispose() => _subscription.Dispose();

        private sealed class TitleObserver : IObserver<string>
        {
            private readonly ShellViewModel _vm;

            public TitleObserver(ShellViewModel vm) => _vm = vm;

            public void OnNext(string value)
            {
                _vm.Title = value;
                _vm.OnPropertyChanged(nameof(Title));
            }

            public void OnError(Exception error)
            {
            }

            public void OnCompleted()
            {
                throw new NotImplementedException();
            }
        }
    }
}
