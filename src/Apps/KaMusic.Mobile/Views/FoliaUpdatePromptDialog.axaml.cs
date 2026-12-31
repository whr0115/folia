using Avalonia.Controls;

namespace KaMusic.Mobile.Views;

public enum FoliaUpdateAction
{
    Download,
    Later,
    NeverForThisVersion
}

public partial class FoliaUpdatePromptDialog : UserControl
{
    public event Action<FoliaUpdateAction>? ActionSelected;

    public FoliaUpdatePromptDialog()
    {
        InitializeComponent();
        DownloadButton.Click += (_, _) => Complete(FoliaUpdateAction.Download);
        LaterButton.Click += (_, _) => Complete(FoliaUpdateAction.Later);
        NeverButton.Click += (_, _) => Complete(FoliaUpdateAction.NeverForThisVersion);
        CloseButton.Click += (_, _) => Complete(FoliaUpdateAction.Later);
    }

    public void Show(string versionTag, string? message = null)
    {
        VersionText.Text = $"Folia {versionTag}";
        MessageText.Text = string.IsNullOrWhiteSpace(message)
            ? "有新版本可以更新。下载后覆盖安装即可，播放与设置都会保留。"
            : message;
        IsVisible = true;
        IsHitTestVisible = true;
    }

    public void Hide()
    {
        IsVisible = false;
        IsHitTestVisible = false;
    }

    private void Complete(FoliaUpdateAction action)
    {
        Hide();
        ActionSelected?.Invoke(action);
    }
}
