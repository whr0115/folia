using Avalonia.Threading;
using KaMusic.Mobile.Views;

namespace KaMusic.Mobile.Services;

public interface IFoliaUpdatePromptService
{
    bool IsAvailable { get; }
    void AttachHost(FoliaUpdatePromptDialog view);
    void DetachHost(FoliaUpdatePromptDialog view);
    bool IsIgnored(string versionTag);
    void Ignore(string versionTag);
    Task<FoliaUpdateAction> ShowAsync(string versionTag, string message);
    void Dismiss();
}

public sealed class FoliaUpdatePromptService(IMobilePlatformServices platform) : IFoliaUpdatePromptService
{
    private const string IgnoreFileName = "folia-update-ignored.txt";
    private readonly string _ignorePath = Path.Combine(platform.CacheDirectory, IgnoreFileName);
    private FoliaUpdatePromptDialog? _view;
    private TaskCompletionSource<FoliaUpdateAction>? _pending;

    public bool IsAvailable => _view is not null;

    public void AttachHost(FoliaUpdatePromptDialog view)
    {
        if (!Dispatcher.UIThread.CheckAccess())
        {
            Dispatcher.UIThread.Post(() => AttachHost(view));
            return;
        }
        if (_view is not null && _view != view)
            DetachHost(_view);
        _view = view;
        view.ActionSelected += OnActionSelected;
    }

    public void DetachHost(FoliaUpdatePromptDialog view)
    {
        if (!Dispatcher.UIThread.CheckAccess())
        {
            Dispatcher.UIThread.Post(() => DetachHost(view));
            return;
        }
        if (_view != view)
            return;
        view.ActionSelected -= OnActionSelected;
        view.Hide();
        _view = null;
        Complete(FoliaUpdateAction.Later);
    }

    public bool IsIgnored(string versionTag)
    {
        try
        {
            return File.Exists(_ignorePath) &&
                   string.Equals(File.ReadAllText(_ignorePath).Trim(), versionTag.Trim(), StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }

    public void Ignore(string versionTag)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_ignorePath)!);
            File.WriteAllText(_ignorePath, versionTag.Trim());
        }
        catch
        {
            // 忽略状态只是体验优化，写入失败不影响正常使用。
        }
    }

    public Task<FoliaUpdateAction> ShowAsync(string versionTag, string message)
    {
        Dismiss();
        if (_view is null)
            return Task.FromResult(FoliaUpdateAction.Later);

        _pending = new TaskCompletionSource<FoliaUpdateAction>(TaskCreationOptions.RunContinuationsAsynchronously);
        var pending = _pending;
        Dispatcher.UIThread.Post(() =>
        {
            if (_view is null)
            {
                pending.TrySetResult(FoliaUpdateAction.Later);
                return;
            }
            _view.Show(versionTag, message);
        });
        return pending.Task;
    }

    public void Dismiss()
    {
        if (!Dispatcher.UIThread.CheckAccess())
        {
            Dispatcher.UIThread.Post(Dismiss);
            return;
        }
        _view?.Hide();
        Complete(FoliaUpdateAction.Later);
    }

    private void OnActionSelected(FoliaUpdateAction action) => Complete(action);

    private void Complete(FoliaUpdateAction action)
    {
        var pending = Interlocked.Exchange(ref _pending, null);
        pending?.TrySetResult(action);
    }
}
