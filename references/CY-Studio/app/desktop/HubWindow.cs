using System;
using System.Drawing;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed class HubWindow : Form
{
    readonly string root;
    readonly Uri home;
    Uri editorOrigin;
    readonly Label startup;
    readonly System.Windows.Forms.Timer activation;
    readonly Icon appIcon;
    internal readonly WebView2 View;
    internal int ExitCode { get; private set; }

    internal HubWindow(string root, EventWaitHandle showRequest)
    {
        this.root = root;
        home = new Uri(Launcher.Url);
        Text = "CY·Studio";
        appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        if (appIcon != null) Icon = appIcon;
        StartPosition = FormStartPosition.CenterScreen;
        var screen = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(1300, screen.Width - 32), Math.Min(900, screen.Height - 32));
        MinimumSize = new Size(360, 420);
        BackColor = Color.FromArgb(246, 248, 247);
        startup = new Label {
            Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
            Text = "正在启动 CY·Studio…", ForeColor = Color.FromArgb(37, 79, 64)
        };
        View = new WebView2 { Dock = DockStyle.Fill, Visible = false, DefaultBackgroundColor = BackColor };
        Controls.Add(View);
        Controls.Add(startup);
        activation = new System.Windows.Forms.Timer { Interval = 200 };
        activation.Tick += (sender, args) => {
            if (!showRequest.WaitOne(0)) return;
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
        };
        activation.Start();
        Shown += async (sender, args) => await OpenAsync();
    }

    async Task OpenAsync()
    {
        try
        {
            bool missingWebView = false;
            try { CoreWebView2Environment.GetAvailableBrowserVersionString(); }
            catch (WebView2RuntimeNotFoundException) { missingWebView = true; }
            if (missingWebView)
            {
                var setup = Path.Combine(root, "prerequisites", "MicrosoftEdgeWebview2Setup.exe");
                if (!File.Exists(setup) || MessageBox.Show(this,
                    "首次使用需要 Microsoft WebView2。现在打开随包附带的微软安装程序？安装时需要联网，可能需要管理员确认。",
                    Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
                    throw new WebView2RuntimeNotFoundException();
                using (var installer = Process.Start(new ProcessStartInfo(setup) { UseShellExecute = true }))
                    await Task.Run(() => installer.WaitForExit());
                CoreWebView2Environment.GetAvailableBrowserVersionString();
            }
            editorOrigin = await Task.Run(() => Launcher.StartServer(root));
            if (IsDisposed) return;
            var profile = Path.Combine(root, "desktop-data");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed) return;
            await View.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;

            View.AllowExternalDrop = true;
            var core = View.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.NavigationStarting += (sender, args) => args.Cancel = !IsLocal(args.Uri);
            core.FrameNavigationStarting += (sender, args) => {
                if (IsLocal(args.Uri) || IsEditor(args.Uri)) return;
                args.Cancel = true;
                Uri candidate;
                if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out candidate) || candidate.Scheme != "http" ||
                    candidate.Host != "127.0.0.1" || candidate.UserInfo.Length != 0 ||
                    !System.Text.RegularExpressions.Regex.IsMatch(candidate.AbsolutePath, @"^/editor-frame/[0-9a-f]{16}$")) return;
                Uri refreshed;
                if (Launcher.TryReadHealth(root, 2000, out refreshed) && refreshed != null)
                {
                    editorOrigin = refreshed;
                    args.Cancel = !IsEditor(args.Uri);
                }
            };
            core.LaunchingExternalUriScheme += (sender, args) => args.Cancel = true;
            core.NewWindowRequested += (sender, args) => args.Handled = true;
            core.PermissionRequested += (sender, args) => {
                args.State = IsLocal(args.Uri) && args.PermissionKind == CoreWebView2PermissionKind.ClipboardRead
                    ? CoreWebView2PermissionState.Default : CoreWebView2PermissionState.Deny;
            };
            core.DownloadStarting += (sender, args) => {
                if (!IsLocal(args.DownloadOperation.Uri)) args.Cancel = true;
            };
            core.NavigationCompleted += (sender, args) => {
                if (!args.IsSuccess && startup.Visible && args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    startup.Text = "无法打开本机工作台。请关闭窗口后再启动。";
                if (!args.IsSuccess) return;
                startup.Hide();
                View.Show();
                View.Focus();
            };
            core.Navigate(home.AbsoluteUri);
        }
        catch (Exception error)
        {
            Directory.CreateDirectory(Path.Combine(root, "logs"));
            File.AppendAllText(Path.Combine(root, "logs", "desktop.log"), DateTime.Now.ToString("s") + " " + error + "\n");
            if (IsDisposed) return;
            ExitCode = 1;
            string message = error is WebView2RuntimeNotFoundException
                ? "缺少 Microsoft Edge WebView2 运行时。安装后再启动 CY·Studio。"
                : error.Message;
            MessageBox.Show(this, message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    bool IsLocal(string value)
    {
        Uri target;
        return Uri.TryCreate(value, UriKind.Absolute, out target) && target.Scheme == home.Scheme &&
            target.Host == home.Host && target.Port == home.Port && target.UserInfo.Length == 0;
    }

    bool IsEditor(string value)
    {
        Uri target;
        return editorOrigin != null && Uri.TryCreate(value, UriKind.Absolute, out target) &&
            target.Scheme == editorOrigin.Scheme && target.Host == editorOrigin.Host && target.Port == editorOrigin.Port &&
            target.UserInfo.Length == 0 && target.AbsolutePath.StartsWith("/editor-frame/", StringComparison.Ordinal);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && activation != null) activation.Dispose();
        base.Dispose(disposing);
        if (disposing && appIcon != null) appIcon.Dispose();
    }
}
