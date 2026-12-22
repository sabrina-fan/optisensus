using System;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// This separate WebView has no Studio host objects, messages, or local API access.
// Its persistent WebView2 profile retains the site's normal login session locally.
sealed class ResearchWindow : Form
{
    readonly string root;
    readonly string source, caption, initialUrl, jobPath;
    readonly WebView2 view;
    readonly Label status;
    readonly System.Windows.Forms.Timer activation;
    readonly Icon appIcon;
    CoreWebView2Environment environment;

    internal static string DouyinSearch(string keyword)
    {
        return "https://www.douyin.com/search/" + Uri.EscapeDataString(keyword) + "?type=general";
    }

    internal static int Run(string root, string source, string keyword)
    {
        if (source != "admuse" && source != "douyin") throw new ArgumentException("对标网页来源无效。");
        using (var signal = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\CYStudio-BookWeb-Show-" + source))
        using (var instance = new Mutex(false, @"Local\CYStudio-BookWeb-" + source))
        {
            bool held;
            try { held = instance.WaitOne(0); }
            catch (AbandonedMutexException) { held = true; }
            if (!held) { signal.Set(); return 0; }
            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using (var window = new ResearchWindow(root, source, keyword, signal, null)) Application.Run(window);
                return 0;
            }
            finally { instance.ReleaseMutex(); }
        }
    }

    internal static int CollectDouyin(string root, string jobPath)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var window = new ResearchWindow(root, "douyin", "", null, jobPath)) Application.Run(window);
        return 0;
    }

    ResearchWindow(string root, string source, string keyword, EventWaitHandle signal, string jobPath)
    {
        this.root = root;
        this.source = source;
        this.jobPath = jobPath;
        caption = "图书对标网页 · " + (source == "douyin" ? "抖音" : "腾讯妙思") + " · CY·Studio";
        initialUrl = source == "admuse" ? "https://admuse.qq.com/#/idea" :
            String.IsNullOrWhiteSpace(keyword) ? "https://www.douyin.com/" : DouyinSearch(keyword);
        Text = caption;
        appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        if (appIcon != null) Icon = appIcon;
        StartPosition = FormStartPosition.CenterScreen;
        var area = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(1380, area.Width - 40), Math.Min(930, area.Height - 40));
        MinimumSize = new Size(720, 540);
        BackColor = Color.FromArgb(246, 248, 247);
        view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
        var toolbar = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 45, Padding = new Padding(8, 6, 0, 0), WrapContents = false };
        var back = new Button { Text = "返回", AutoSize = true };
        var home = new Button { Text = source == "douyin" ? "抖音搜索" : "视频号广告参考", AutoSize = true };
        var reload = new Button { Text = "刷新", AutoSize = true };
        back.Click += (sender, args) => { if (view.CoreWebView2 != null && view.CoreWebView2.CanGoBack) view.CoreWebView2.GoBack(); };
        home.Click += (sender, args) => { if (view.CoreWebView2 != null) view.CoreWebView2.Navigate(initialUrl); };
        reload.Click += (sender, args) => { if (view.CoreWebView2 != null) view.CoreWebView2.Reload(); };
        toolbar.Controls.AddRange(new Control[] { back, home, reload });
        status = new Label { Dock = DockStyle.Bottom, Height = 47, Padding = new Padding(12, 5, 8, 0),
            Text = "正在打开对标网页… 登录会话保留在本机。" };
        Controls.Add(view); Controls.Add(toolbar); Controls.Add(status);
        activation = new System.Windows.Forms.Timer { Interval = 200 };
        activation.Tick += (sender, args) => {
            if (signal == null || !signal.WaitOne(0)) return;
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Show(); Activate();
        };
        if (signal != null) activation.Start();
        if (jobPath != null)
        {
            // The background reader does not take the foreground from the user's current work.
            ShowInTaskbar = false;
            Opacity = 0;
        }
        Shown += async (sender, args) => await OpenAsync();
    }

    bool AllowedPage(string value)
    {
        Uri target;
        if (!Uri.TryCreate(value, UriKind.Absolute, out target) || target.Scheme != "https" ||
            target.UserInfo.Length != 0 || !target.IsDefaultPort) return false;
        var host = target.IdnHost.ToLowerInvariant();
        if (source == "douyin")
            return host == "douyin.com" || host.EndsWith(".douyin.com", StringComparison.Ordinal);
        return host == "qq.com" || host.EndsWith(".qq.com", StringComparison.Ordinal) ||
               host == "weixin.com" || host.EndsWith(".weixin.com", StringComparison.Ordinal);
    }

    async Task ConfigureAsync(WebView2 control)
    {
        await control.EnsureCoreWebView2Async(environment);
        var core = control.CoreWebView2;
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsWebMessageEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsStatusBarEnabled = true;
        core.NavigationStarting += (sender, args) => args.Cancel = !AllowedPage(args.Uri);
        core.FrameNavigationStarting += (sender, args) => {
            if (args.Uri != "about:blank" && !AllowedPage(args.Uri)) args.Cancel = true;
        };
        core.LaunchingExternalUriScheme += (sender, args) => args.Cancel = true;
        core.PermissionRequested += (sender, args) => args.State = CoreWebView2PermissionState.Default;
        core.DownloadStarting += (sender, args) => args.Cancel = true;
        core.NewWindowRequested += async (sender, args) => {
            var defer = args.GetDeferral();
            try
            {
                args.Handled = true;
                if (!AllowedPage(args.Uri)) return;
                if (jobPath != null) return;
                var popup = new Form { Text = caption + " · 网页窗口", Size = new Size(1050, 800), StartPosition = FormStartPosition.CenterParent };
                var child = new WebView2 { Dock = DockStyle.Fill };
                popup.Controls.Add(child);
                popup.Show(this);
                await ConfigureAsync(child);
                if (IsDisposed) { popup.Dispose(); return; }
                args.NewWindow = child.CoreWebView2;
            }
            catch (Exception) { status.Text = "网页新窗口未能打开，请返回页面后重试。"; }
            finally { defer.Complete(); }
        };
        core.NavigationCompleted += (sender, args) => {
            status.Text = args.IsSuccess
                ? (source == "douyin" ? "抖音网页版 · 可以搜索公开视频。如需登录，请在此窗口本人完成。\n对标只记录页面显示的互动和商品入口。" :
                    "腾讯妙思 · " + new Uri(core.Source).Host + " · 登录会话保留在本机，过期后请重新登录。\n部分榜单免费；广告分数、投放效果和真实销量分别记录。")
                : "网页未能加载，可点击“刷新”。请本人完成登录或验证。";
        };
    }

    async Task OpenAsync()
    {
        try
        {
            environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(root, "desktop-data", "book-research", source));
            if (IsDisposed) return;
            await ConfigureAsync(view);
            if (IsDisposed) return;
            if (jobPath == null) view.CoreWebView2.Navigate(initialUrl);
            else await DouyinCollector.RunAsync(root, jobPath, view.CoreWebView2);
        }
        catch (Exception)
        {
            status.Text = "对标网页未能打开，请检查 WebView2 运行时后重新打开。";
            if (jobPath != null) DouyinCollector.Fail(jobPath, status.Text);
        }
        finally { if (jobPath != null && !IsDisposed) Close(); }
    }

    protected override bool ShowWithoutActivation { get { return jobPath != null; } }

    protected override void Dispose(bool disposing)
    {
        if (disposing) activation.Dispose();
        base.Dispose(disposing);
        if (disposing && appIcon != null) appIcon.Dispose();
    }
}
