using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("CY·Studio")]
[assembly: System.Reflection.AssemblyProduct("CY·Studio")]
[assembly: System.Reflection.AssemblyVersion("1.3.0.0")]

static class Launcher
{
    internal static string Url = "http://127.0.0.1:8800/";
    internal static int Port = 8800;
    static string WorkspaceName = "jobs";

    [STAThread]
    static int Main(string[] args)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        bool quiet = Array.IndexOf(args, "--no-browser") >= 0;
        try
        {
            var manifest = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(
                File.ReadAllText(Path.Combine(root, "hub-package.json")));
            if (manifest.ContainsKey("port")) Port = Convert.ToInt32(manifest["port"]);
            if (manifest.ContainsKey("workspace")) WorkspaceName = manifest["workspace"] as string;
            if (WorkspaceName != "jobs" && WorkspaceName != "jobs-v5" && WorkspaceName != "jobs-v6") throw new IOException("工作目录配置无效。");
            if (Port < 1024 || Port > 65535) throw new IOException("软件端口配置无效。");
            Url = "http://127.0.0.1:" + Port + "/";
            int research = Array.IndexOf(args, "--book-research");
            if (research >= 0)
            {
                if (research + 1 >= args.Length) throw new ArgumentException("请选择对标网页来源。");
                return ResearchWindow.Run(root, args[research + 1], research + 2 < args.Length ? args[research + 2] : "");
            }
            int collect = Array.IndexOf(args, "--book-collect-douyin");
            if (collect >= 0)
            {
                if (collect + 2 != args.Length) return 1;
                return ResearchWindow.CollectDouyin(root, args[collect + 1]);
            }
            if (quiet) StartServer(root);
            else return RunDesktop(root);
            return 0;
        }
        catch (Exception error)
        {
            Directory.CreateDirectory(Path.Combine(root, "logs"));
            File.AppendAllText(Path.Combine(root, "logs", "desktop.log"), DateTime.Now.ToString("s") + " " + error + "\n");
            if (!quiet) MessageBox.Show(error.Message + "\n\n启动日志：" + Path.Combine(root, "logs", "server.log"),
                "CY·Studio", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static int RunDesktop(string root)
    {
        using (var activate = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\CYStudio-Show-" + Port))
        using (var instance = new Mutex(false, @"Local\CYStudio-Desktop-" + Port))
        {
            bool held;
            try { held = instance.WaitOne(0); }
            catch (AbandonedMutexException) { held = true; }
            if (!held)
            {
                activate.Set();
                return 0;
            }

            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using (var window = new HubWindow(root, activate))
                {
                    Application.Run(window);
                    return window.ExitCode;
                }
            }
            finally { instance.ReleaseMutex(); }
        }
    }

    internal static Uri StartServer(string root)
    {
        if (!File.Exists(Path.Combine(root, "hub-package.json")))
            throw new IOException("找不到工作台文件。请从完整的安装目录打开 EXE。");
        using (var mutex = new Mutex(false, @"Local\CYStudio-Server-" + Port))
        {
            bool held;
            try { held = mutex.WaitOne(TimeSpan.FromSeconds(35)); }
            catch (AbandonedMutexException) { held = true; }
            if (!held) throw new IOException("工作台正在启动，请稍后再试。");
            try { return EnsureRunning(root); }
            finally { mutex.ReleaseMutex(); }
        }
    }

    static Uri EnsureRunning(string root)
    {
        Uri origin;
        if (TryReadHealth(root, 700, out origin)) return origin;
        var start = new ProcessStartInfo(Path.Combine(root, "runtime", "python", "python.exe"),
            "-I -X utf8 -B \"" + Path.Combine(root, "app", "hub_server.py") + "\"") {
            WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true
        };
        foreach (string key in new[] {"NODE_PATH", "NODE_OPTIONS", "REMOTION_BROWSER_EXECUTABLE"})
            start.EnvironmentVariables.Remove(key);
        using (var server = Process.Start(start))
        {
            var timer = Stopwatch.StartNew();
            while (timer.ElapsedMilliseconds < 30000)
            {
                if (TryReadHealth(root, 700, out origin)) return origin;
                if (server.HasExited)
                    throw new IOException("后台未能启动。请检查本地端口 " + Port + " 是否已被占用，或查看启动日志。");
                Thread.Sleep(180);
            }
            throw new IOException("后台启动超时，请查看启动日志。");
        }
    }

    // The desktop shell and preview share a validated UTF-8 response, independent of the Windows code page.
    internal static bool TryReadHealth(string root, int timeout, out Uri editorOrigin)
    {
        editorOrigin = null;
        try
        {
            var request = (HttpWebRequest)WebRequest.Create(Url + "api/health");
            request.Proxy = null;
            request.Timeout = timeout;
            request.ReadWriteTimeout = timeout;
            request.AllowAutoRedirect = false;
            using (var response = request.GetResponse())
            using (var stream = response.GetResponseStream())
            using (var reader = new StreamReader(stream, new System.Text.UTF8Encoding(false, true), false))
            {
                if (response.ContentLength < 0 || response.ContentLength > 8192) return false;
                var data = new JavaScriptSerializer { MaxJsonLength = 8192 }.Deserialize<Dictionary<string, object>>(reader.ReadToEnd());
                object app, output, origin;
                if (data == null || !data.TryGetValue("app", out app) || (app as string) != "shotcraft-batch"
                    || !data.TryGetValue("output", out output) || !String.Equals(output as string,
                        Path.Combine(root, WorkspaceName), StringComparison.OrdinalIgnoreCase)) return false;
                Uri value;
                if (data.TryGetValue("editorOrigin", out origin) && Uri.TryCreate(origin as string, UriKind.Absolute, out value)
                    && value.Scheme == "http" && value.Host == "127.0.0.1" && value.UserInfo.Length == 0)
                    editorOrigin = value;
                return true;
            }
        }
        catch (WebException) { return false; }
        catch (ArgumentException) { return false; }
        catch (InvalidOperationException) { return false; }
        catch (IOException) { return false; }
    }
}
