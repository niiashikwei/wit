using System;
using System.Threading.Tasks;
using System.Windows.Input;

namespace Desktop.Commands
{
    public class RelayCommand : ICommand
    {
        private readonly Action<object?> _execute;
        private readonly Predicate<object?>? _canExecute;

        public RelayCommand(Action<object?> execute, Predicate<object?>? canExecute = null)
        {
            _execute = execute;
            _canExecute = canExecute;
        }

        public event EventHandler? CanExecuteChanged
        {
            add => CommandManager.RequerySuggested += value;
            remove => CommandManager.RequerySuggested -= value;
        }

        public bool CanExecute(object? parameter) => _canExecute?.Invoke(parameter) ?? true;

        public void Execute(object? parameter) => _execute(parameter);
    }

    public class AsyncCommand : ICommand
    {
        private readonly Func<Task> _run;
        private bool _running;

        public AsyncCommand(Func<Task> run) => _run = run;

        public event EventHandler? CanExecuteChanged;

        public bool CanExecute(object? parameter) => !_running;

        public async void Execute(object? parameter)
        {
            _running = true;
            CanExecuteChanged?.Invoke(this, EventArgs.Empty);
            try { await _run(); }
            finally
            {
                _running = false;
                CanExecuteChanged?.Invoke(this, EventArgs.Empty);
            }
        }
    }

    public class OpenUrlCommand : ICommand
    {
        public event EventHandler? CanExecuteChanged { add { } remove { } }

        public bool CanExecute(object? parameter)
        {
            throw new NotImplementedException();
        }

        public void Execute(object? parameter)
        {
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(parameter?.ToString() ?? "") { UseShellExecute = true });
        }
    }
}
