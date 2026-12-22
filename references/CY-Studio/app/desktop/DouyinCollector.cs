using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;

// Read the normal Douyin search page and its opened video cards. No request signing,
// account data, media downloads, private endpoints, or changes to the browser profile.
static class DouyinCollector
{
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 128 * 1024 };
    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);
    static readonly Regex Book = new Regex(@"图书|书籍|手册|好书|书单|教程书|这本书|一本书|出版社|DeepSeek实战|豆包AI时代创富|《", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    static readonly Regex Topic = new Regex(@"宠物|宠业|萌宠|猫狗", RegexOptions.Compiled);
    static readonly Regex Work = new Regex(@"经营|开店|变现|开一家|获客|门店|宠物店|宠物行业|宠物经济|副业|实战", RegexOptions.Compiled);

    static string Value(Dictionary<string, object> row, string key)
    {
        object value;
        return row != null && row.TryGetValue(key, out value) ? value as string ?? "" : "";
    }

    static object Item(Dictionary<string, object> row, string key)
    {
        object value;
        return row != null && row.TryGetValue(key, out value) ? value : null;
    }

    static double Likes(string text)
    {
        double n;
        var m = Regex.Match(text, @"^([\d.,]+)([万亿]?)");
        if (!m.Success || !Double.TryParse(m.Groups[1].Value.Replace(",", ""),
            System.Globalization.NumberStyles.AllowDecimalPoint, System.Globalization.CultureInfo.InvariantCulture, out n)) return 0;
        return n * (m.Groups[2].Value == "万" ? 10000 : m.Groups[2].Value == "亿" ? 100000000 : 1);
    }

    static string BlockMessage(string block)
    {
        return block == "verification"
            ? "抖音页面要求验证。请从“打开对标网页”在本机窗口完成验证，然后重试。"
            : "抖音页面要求先登录。请从“打开对标网页”在本机窗口登录，然后重试。";
    }

    static void Result(string path, string status, string note, List<Dictionary<string, object>> references)
    {
        // The launcher opens a unique request from Studio; the private results file is
        // adjacent to that request. No page value is used in filenames.
        var result = Path.ChangeExtension(path, ".result.json");
        var temp = result + ".tmp";
        File.WriteAllText(temp, Json.Serialize(new { status, note, references }), Utf8);
        File.Move(temp, result);
    }

    internal static void Fail(string path, string message)
    {
        if (!Path.IsPathRooted(path) || Path.GetFileName(path) != "douyin-request.json" ||
            !File.Exists(path) || File.Exists(Path.ChangeExtension(path, ".result.json"))) return;
        Result(path, "blocked", message, new List<Dictionary<string, object>>());
    }

    internal static async Task RunAsync(string root, string path, CoreWebView2 page)
    {
        if (!Path.IsPathRooted(path) || Path.GetFileName(path) != "douyin-request.json" || !File.Exists(path)) return;
        var input = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(path, Utf8));
        var keywords = (Item(input, "keywords") as System.Collections.IEnumerable);
        if (keywords == null || keywords is string) throw new ArgumentException("Invalid keyword list");
        var terms = keywords.Cast<object>().OfType<string>().Select(x => x.Trim()).Where(x => x.Length > 0 && x.Length <= 100)
            .Distinct().Take(3).ToArray();
        if (terms.Length == 0) throw new ArgumentException("Missing search terms");
        var script = File.ReadAllText(Path.Combine(root, "app", "desktop", "douyin-page.js"), Utf8);
        Func<string, string, Task<Dictionary<string, object>>> read = async (act, vid) => {
            var output = await page.ExecuteScriptAsync(script.Trim() + "(" + Json.Serialize(act) + "," + Json.Serialize(vid) + ");");
            return Json.Deserialize<Dictionary<string, object>>(output) ?? new Dictionary<string, object>();
        };
        var visited = new HashSet<string>(StringComparer.Ordinal);
        var rows = new List<Dictionary<string, object>>();
        int searched = 0;
        bool rendered = false;
        bool noResults = false;
        bool searchDocument = false;
        bool layoutWithoutCards = false;
        string navigationError = "";
        string problem = "";
        page.NavigationCompleted += (sender, args) => {
            if (!args.IsSuccess && args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                navigationError = args.WebErrorStatus.ToString();
        };
        foreach (var keyword in terms)
        {
            if (rows.Count >= 6 || problem != "") break;
            var href = ResearchWindow.DouyinSearch(keyword);
            page.Navigate(href);
            object[] cards = null;
            for (int tries = 0; tries < 16; tries++)
            {
                await Task.Delay(650);
                var state = await read("cards", "");
                var block = Value(state, "block");
                if (block != "") { problem = BlockMessage(block); break; }
                // A navigation can still expose the previous document while loading.
                if (Value(state, "query") != keyword) continue;
                searchDocument = true;
                rendered |= Value(state, "pageState") == "rendered";
                layoutWithoutCards |= Value(state, "pageState") == "layout";
                noResults |= Object.Equals(Item(state, "empty"), true);
                var list = Item(state, "cards") as System.Collections.IEnumerable;
                if (list != null) cards = list.Cast<object>().ToArray();
                if ((cards != null && cards.Length > 0) || Object.Equals(Item(state,"empty"),true)) break;
            }
            if (problem != "") break;
            if (cards == null || cards.Length == 0) continue;
            searched++;
            bool topicSearch = Topic.IsMatch(keyword);
            var candidates = cards.OfType<Dictionary<string, object>>()
                .Where(c => Regex.IsMatch(Value(c, "id"), @"^\d{15,22}$") && !visited.Contains(Value(c, "id")))
                .Where(c => Book.IsMatch(Value(c, "caption")) || (topicSearch && Topic.IsMatch(Value(c, "caption")) && Work.IsMatch(Value(c, "caption"))))
                .OrderByDescending(c => {
                    var title = Value(c, "caption");
                    // Keep one informative topic lead and reserve most visits for books.
                    return (Book.IsMatch(title) ? 6 : 0) + (topicSearch && Topic.IsMatch(title) ? 2 : 0) +
                           Math.Log10(1 + Likes(Value(c, "likes")));
                }).Take(topicSearch ? 4 : 5).ToList();
            if (topicSearch)
            {
                var lead = cards.OfType<Dictionary<string, object>>()
                    .Where(c => Topic.IsMatch(Value(c, "caption")) && Work.IsMatch(Value(c, "caption")) &&
                        !Book.IsMatch(Value(c, "caption")) && !visited.Contains(Value(c, "id")))
                    .OrderByDescending(c => Regex.IsMatch(Value(c, "caption"), @"宠物店|门店|经营") ? 1 : 0)
                    .ThenByDescending(c => Likes(Value(c, "likes"))).FirstOrDefault();
                if (lead != null && !candidates.Any(c => Value(c, "id") == Value(lead, "id")))
                {
                    if (candidates.Count >= 4) candidates.RemoveAt(candidates.Count - 1);
                    candidates.Add(lead);
                }
            }
            foreach (var card in candidates)
            {
                if (rows.Count >= 6 || problem != "") break;
                string id = Value(card, "id");
                if (!visited.Add(id)) continue;
                var click = await read("open", id);
                var blocked = Value(click, "block");
                if (blocked != "") { problem = BlockMessage(blocked); break; }
                if (!(Item(click, "clicked") is bool) || !(bool)Item(click, "clicked")) continue;
                Dictionary<string, object> detail = null;
                for (int wait = 0; wait < 12; wait++)
                {
                    await Task.Delay(250);
                    var state = await read("detail", id);
                    blocked = Value(state, "block");
                    if (blocked != "") { problem = BlockMessage(blocked); break; }
                    detail = Item(state, "detail") as Dictionary<string, object>;
                    if (detail != null && (Value(detail, "product") != "" || wait >= 5)) break;
                }
                if (problem != "") break;
                if (detail != null)
                {
                    var caption = Value(detail, "caption");
                    var product = Value(detail, "product");
                    var isBook = Book.IsMatch(caption) || (product != "" && Book.IsMatch(product));
                    var isTopic = topicSearch && Topic.IsMatch(caption) && Work.IsMatch(caption);
                    if (product != "" || isTopic || isBook)
                    {
                        detail["query"] = keyword;
                        detail["url"] = "https://www.douyin.com/video/" + id;
                        detail["category"] = "mixed";
                        detail["formatVerified"] = false;
                        detail["referenceType"] = isBook ? (product == "" ? "图书候选" : "图书推广") :
                            (isTopic ? "宠物选题参考" : "商品候选");
                        detail["note"] = (isTopic ? "宠物主题；" : "相邻题材；") +
                            (product == "" ? "本次未核实图书商品入口。" : "页面显示购物入口：" + product + "。") +
                            "仅核查网页标题、可见指标与商品入口，未分析全片镜头。";
                        rows.Add(detail);
                    }
                }
                await read("close", "");
                await Task.Delay(350);
                // If the player doesn't handle a synthetic Escape, return to its search
                // results via ordinary navigation, and wait for cards to render again.
                var after = await read("cards", "");
                if (Value(after, "block") != "") { problem = BlockMessage(Value(after, "block")); break; }
                if (Object.Equals(Item(after, "modal"), true))
                {
                    page.Navigate(href);
                    for (int retry = 0; retry < 14; retry++)
                    {
                        await Task.Delay(450);
                        var state = await read("cards", "");
                        if (Value(state, "block") != "") { problem = BlockMessage(Value(state, "block")); break; }
                        if (Value(state, "query") == keyword && Item(state, "cards") is System.Collections.ICollection &&
                            ((System.Collections.ICollection)Item(state, "cards")).Count != 0) break;
                    }
                }
            }
        }
        int books = rows.Count(x => Value(x, "referenceType") == "图书推广");
        string note = searched > 0
            ? "抖音网页版有结果的搜索词 " + searched + " 个；核查 " + rows.Count + " 条视频，其中 " + books + " 条显示图书购物入口。"
            : noResults ? "抖音页面显示没有相关结果，可以换个词再试。"
                : navigationError != "" ? "抖音搜索页加载失败（" + navigationError + "）。请打开对标网页检查网络连接。"
                : rendered || layoutWithoutCards ? "抖音搜索页已打开，但网页没有提供可读的视频卡片。请在对标网页检查是否需要登录。"
                : searchDocument ? "抖音搜索页没有完成加载。请打开对标网页检查页面状态。"
                : "未能进入抖音搜索列表。请打开对标网页检查页面状态。";
        if (problem != "") note += " " + problem;
        else if (searched > 0 && !rows.Any(x => Value(x, "referenceType") == "图书推广" && Value(x, "note").StartsWith("宠物主题；")))
            note += " 本轮未核实同题材挂书视频。";
        Result(path, rows.Count == 0 && (problem != "" || (searched == 0 && !noResults)) ? "blocked" :
            books >= 3 && searched == terms.Length && problem == "" ? "complete" : "partial", note, rows);
    }
}
