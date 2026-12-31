using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

// Folia 云服务后端（C# / ASP.NET Core + SQLite）。
// 协议与现有 Hono sync-server 完全兼容，可直接打开既有 ai_cache 数据库接管 api.folia-ce.cn。
// 环境变量：FOLIA_DB_PATH（默认 ./folia-sync.db）、SYNC_TOKEN（保护设置/主题同步接口）、PORT。

const int SchemaVersion = 2;
const int MaxPayloadBytes = 64 * 1024;
var dbPath = Environment.GetEnvironmentVariable("FOLIA_DB_PATH") ?? "folia-sync.db";
var syncToken = Environment.GetEnvironmentVariable("SYNC_TOKEN") ?? string.Empty;
var dbConnectionString = new SqliteConnectionStringBuilder
{
    DataSource = dbPath,
    Mode = SqliteOpenMode.ReadWriteCreate,
    Cache = SqliteCacheMode.Shared,
    DefaultTimeout = 30,
}.ToString();

SqliteConnection Open()
{
    var conn = new SqliteConnection(dbConnectionString);
    conn.Open();
    using var pragma = conn.CreateCommand();
    pragma.CommandText = "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=30000;";
    pragma.ExecuteNonQuery();
    return conn;
}

void InitSchema()
{
    using var conn = Open();
    using var cmd = conn.CreateCommand();
    cmd.CommandText = """
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS themes (
          fingerprint TEXT PRIMARY KEY, bucket_id INTEGER NOT NULL, theme_json TEXT NOT NULL,
          source TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS theme_buckets (
          bucket_id INTEGER PRIMARY KEY, count INTEGER NOT NULL, hash TEXT NOT NULL, updated_at TEXT);
        CREATE INDEX IF NOT EXISTS idx_themes_updated_at ON themes(updated_at);
        CREATE INDEX IF NOT EXISTS idx_themes_bucket_id ON themes(bucket_id);
        CREATE TABLE IF NOT EXISTS font_market (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, family TEXT NOT NULL, category TEXT NOT NULL,
          license TEXT, file_name TEXT, mime_type TEXT, file_size INTEGER NOT NULL DEFAULT 0,
          enabled INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS font_files (font_id TEXT PRIMARY KEY, data BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS font_previews (font_id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS ai_cache (
          kind TEXT NOT NULL, cache_key TEXT NOT NULL, payload_json TEXT NOT NULL,
          payload_bytes INTEGER NOT NULL DEFAULT 0, song_title TEXT, provider TEXT, model TEXT,
          platform TEXT, hits INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
          PRIMARY KEY (kind, cache_key));
        CREATE TABLE IF NOT EXISTS ai_cache_title_token (
          kind TEXT NOT NULL, token TEXT NOT NULL, cache_key TEXT NOT NULL,
          song_title TEXT NOT NULL, updated_at TEXT NOT NULL,
          PRIMARY KEY (kind, token, cache_key));
        CREATE TABLE IF NOT EXISTS ai_cache_backups (
          id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, cache_key TEXT NOT NULL,
          payload_json TEXT NOT NULL, payload_bytes INTEGER NOT NULL DEFAULT 0, song_title TEXT,
          provider TEXT, model TEXT, platform TEXT, hits INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL, archived_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS ai_cache_hits (
          id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, cache_key TEXT NOT NULL,
          song_title TEXT, at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_ai_cache_song_group ON ai_cache(song_title, updated_at);
        """;
    cmd.ExecuteNonQuery();
}

InitSchema();

static string? Str(SqliteDataReader r, string name) => r.IsDBNull(r.GetOrdinal(name)) ? null : r.GetString(r.GetOrdinal(name));
static string Now() => DateTimeOffset.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
static string EscapeLike(string s) => s.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
static bool IsHex32(string s) => Regex.IsMatch(s, "^[0-9a-f]{32}$");
static bool IsKind(string s) => s is "stage" or "theme" or "director";

static JsonObject MapEntry(SqliteDataReader r)
{
    JsonNode? payload = null;
    try { payload = JsonNode.Parse(Str(r, "payload_json") ?? "null"); } catch { }
    return new JsonObject
    {
        ["kind"] = Str(r, "kind"),
        ["key"] = Str(r, "cache_key"),
        ["payload"] = payload,
        ["songTitle"] = Str(r, "song_title") ?? "",
        ["provider"] = Str(r, "provider") ?? "",
        ["model"] = Str(r, "model") ?? "",
        ["platform"] = Str(r, "platform") ?? "",
        ["payloadBytes"] = r.GetInt64(r.GetOrdinal("payload_bytes")),
        ["hits"] = r.GetInt64(r.GetOrdinal("hits")),
        ["createdAt"] = Str(r, "created_at"),
        ["updatedAt"] = Str(r, "updated_at"),
    };
}

static string[] TitleTokens(string title)
{
    var raw = Regex.Replace(title.ToLowerInvariant(), @"[\s\p{P}\p{S}]+", " ").Trim();
    return raw.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
        .Where(t => t.Length >= 2).Distinct().Take(12).ToArray();
}

var builder = WebApplication.CreateBuilder(args);
builder.Logging.ClearProviders();
builder.Logging.AddConsole();
var app = builder.Build();

// 简单限流 + 公网 HTTPS 建议由前置 Cloudflare / Caddy 负责。
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    await next();
});

app.MapGet("/health", () => Results.Json(new { ok = true, schemaVersion = SchemaVersion, backend = "folia-csharp" }));

// ── 公开 AI 云缓存（与上游协议一致，免 SYNC_TOKEN）─────────────────────────
var cache = app.MapGroup("/api/ai-cache");

cache.MapGet("/songs", (int? limit, int? offset, string? q) =>
{
    var lim = Math.Clamp(limit ?? 50, 1, 200);
    var off = Math.Max(0, offset ?? 0);
    var query = (q ?? string.Empty).Trim();
    if (query.Length > 120) query = query[..120];
    using var conn = Open();
    using var cmd = conn.CreateCommand();
    var filter = query.Length > 0 ? " AND song_title LIKE $q ESCAPE '\\'" : "";
    cmd.CommandText = $"""
        SELECT COUNT(DISTINCT song_title) AS total FROM ai_cache
        WHERE song_title IS NOT NULL AND song_title <> ''{filter}
        """;
    if (query.Length > 0) cmd.Parameters.AddWithValue("$q", "%" + EscapeLike(query) + "%");
    var total = Convert.ToInt64(cmd.ExecuteScalar() ?? 0L);

    using var list = conn.CreateCommand();
    list.CommandText = $"""
        SELECT song_title, MAX(updated_at) AS updated_at, SUM(hits) AS hits,
               MAX(cache_key) AS cache_key, MAX(platform) AS platform, COUNT(*) AS versions
        FROM ai_cache
        WHERE song_title IS NOT NULL AND song_title <> ''{filter}
        GROUP BY song_title
        ORDER BY song_title ASC
        LIMIT $limit OFFSET $offset
        """;
    if (query.Length > 0) list.Parameters.AddWithValue("$q", "%" + EscapeLike(query) + "%");
    list.Parameters.AddWithValue("$limit", lim);
    list.Parameters.AddWithValue("$offset", off);
    var songs = new JsonArray();
    using var r = list.ExecuteReader();
    while (r.Read())
        songs.Add(new JsonObject
        {
            ["songTitle"] = Str(r, "song_title") ?? "",
            ["platform"] = Str(r, "platform") ?? "",
            ["key"] = Str(r, "cache_key") ?? "",
            ["updatedAt"] = Str(r, "updated_at") ?? "",
            ["hits"] = r.GetInt64(r.GetOrdinal("hits")),
            ["versions"] = r.GetInt64(r.GetOrdinal("versions")),
        });
    return Results.Json(new { ok = true, total, limit = lim, offset = off, songs });
});

cache.MapPost("/resolve", async (HttpContext ctx) =>
{
    JsonObject body;
    try { body = JsonNode.Parse((await ctx.Request.ReadFromJsonAsync<JsonElement>()).GetRawText()) as JsonObject ?? new(); }
    catch { body = new(); }
    var kind = (body["kind"]?.GetValue<string>() ?? string.Empty).Trim().ToLowerInvariant();
    var songTitle = (body["songTitle"]?.GetValue<string>() ?? string.Empty).Trim();
    if (!IsKind(kind) || songTitle.Length == 0)
        return Results.Json(new { ok = true, candidates = new JsonArray() });
    using var conn = Open();
    using var cmd = conn.CreateCommand();
    cmd.CommandText = """
        SELECT DISTINCT cache_key, song_title FROM ai_cache_title_token
        WHERE kind = $kind AND song_title LIKE $q ESCAPE '\'
        LIMIT 12
        """;
    cmd.Parameters.AddWithValue("$kind", kind);
    cmd.Parameters.AddWithValue("$q", "%" + EscapeLike(songTitle) + "%");
    var candidates = new JsonArray();
    using var r = cmd.ExecuteReader();
    while (r.Read())
    {
        var key = Str(r, "cache_key") ?? "";
        var title = Str(r, "song_title") ?? "";
        var words = TitleTokens(title).Where(t => songTitle.ToLowerInvariant().Contains(t)).ToArray();
        candidates.Add(new JsonObject { ["key"] = key, ["words"] = new JsonArray(words.Select(w => (JsonNode)w).ToArray()) });
    }
    return Results.Json(new { ok = true, candidates });
});

cache.MapGet("/{kind}/{key}", (string kind, string key) =>
{
    kind = kind.ToLowerInvariant(); key = key.ToLowerInvariant();
    if (!IsKind(kind) || !IsHex32(key)) return Results.Json(new { ok = false, error = "invalid_key" }, statusCode: 400);
    using var conn = Open();
    JsonObject? entry = null;
    using (var cmd = conn.CreateCommand())
    {
        cmd.CommandText = "SELECT * FROM ai_cache WHERE kind = $kind AND cache_key = $key";
        cmd.Parameters.AddWithValue("$kind", kind);
        cmd.Parameters.AddWithValue("$key", key);
        using var r = cmd.ExecuteReader();
        if (r.Read()) entry = MapEntry(r);
    }
    if (entry is null) return Results.Json(new { ok = true, hit = false, entry = (JsonObject?)null });
    using (var hit = conn.CreateCommand())
    {
        hit.CommandText = """
            UPDATE ai_cache SET hits = hits + 1 WHERE kind = $kind AND cache_key = $key;
            INSERT INTO ai_cache_hits (kind, cache_key, song_title, at) VALUES ($kind, $key, $title, $at);
            """;
        hit.Parameters.AddWithValue("$kind", kind);
        hit.Parameters.AddWithValue("$key", key);
        hit.Parameters.AddWithValue("$title", entry["songTitle"]?.GetValue<string>() ?? "");
        hit.Parameters.AddWithValue("$at", Now());
        try { hit.ExecuteNonQuery(); } catch { }
    }
    return Results.Json(new { ok = true, hit = true, entry });
});

cache.MapPut("/{kind}/{key}", async (string kind, string key, HttpContext ctx) =>
{
    kind = kind.ToLowerInvariant(); key = key.ToLowerInvariant();
    if (!IsKind(kind) || !IsHex32(key)) return Results.Json(new { ok = false, error = "invalid_key" }, statusCode: 400);
    JsonObject body;
    try { body = JsonNode.Parse((await ctx.Request.ReadFromJsonAsync<JsonElement>()).GetRawText()) as JsonObject ?? new(); }
    catch { return Results.Json(new { ok = false, error = "invalid_payload", stored = false }, statusCode: 400); }
    var payload = body["payload"];
    if (payload is null) return Results.Json(new { ok = false, error = "invalid_payload", stored = false }, statusCode: 400);
    var json = payload.ToJsonString();
    var bytes = Encoding.UTF8.GetByteCount(json);
    if (bytes == 0 || bytes > MaxPayloadBytes)
        return Results.Json(new { ok = false, error = "invalid_payload", stored = false }, statusCode: 400);
    var songTitle = (body["songTitle"]?.GetValue<string>() ?? string.Empty).Trim();
    if (songTitle.Length > 200) songTitle = songTitle[..200];
    var platform = (body["platform"]?.GetValue<string>() ?? string.Empty).Trim();
    if (platform.Length > 40) platform = platform[..40];
    var provider = (body["provider"]?.GetValue<string>() ?? string.Empty).Trim();
    var model = (body["model"]?.GetValue<string>() ?? string.Empty).Trim();
    var now = Now();

    using var conn = Open();
    using var tx = conn.BeginTransaction();
    using (var cmd = conn.CreateCommand())
    {
        cmd.Transaction = tx;
        cmd.CommandText = """
            INSERT INTO ai_cache_backups
              (kind, cache_key, payload_json, payload_bytes, song_title, provider, model, platform, hits, created_at, archived_at)
            SELECT kind, cache_key, payload_json, payload_bytes, song_title, provider, model, platform, hits, created_at, $now
            FROM ai_cache WHERE kind = $kind AND cache_key = $key;
            INSERT INTO ai_cache
              (kind, cache_key, payload_json, payload_bytes, song_title, provider, model, platform, hits, created_at, updated_at)
            VALUES ($kind, $key, $json, $bytes, $title, $provider, $model, $platform, 0, $now, $now)
            ON CONFLICT(kind, cache_key) DO UPDATE SET
              payload_json = excluded.payload_json, payload_bytes = excluded.payload_bytes,
              song_title = excluded.song_title, provider = excluded.provider, model = excluded.model,
              platform = excluded.platform, updated_at = excluded.updated_at;
            """;
        cmd.Parameters.AddWithValue("$now", now);
        cmd.Parameters.AddWithValue("$kind", kind);
        cmd.Parameters.AddWithValue("$key", key);
        cmd.Parameters.AddWithValue("$json", json);
        cmd.Parameters.AddWithValue("$bytes", bytes);
        cmd.Parameters.AddWithValue("$title", songTitle);
        cmd.Parameters.AddWithValue("$provider", provider);
        cmd.Parameters.AddWithValue("$model", model);
        cmd.Parameters.AddWithValue("$platform", platform);
        cmd.ExecuteNonQuery();
    }
    using (var del = conn.CreateCommand())
    {
        del.Transaction = tx;
        del.CommandText = "DELETE FROM ai_cache_title_token WHERE kind = $kind AND cache_key = $key";
        del.Parameters.AddWithValue("$kind", kind);
        del.Parameters.AddWithValue("$key", key);
        del.ExecuteNonQuery();
    }
    foreach (var token in TitleTokens(songTitle))
    {
        using var ins = conn.CreateCommand();
        ins.Transaction = tx;
        ins.CommandText = """
            INSERT OR IGNORE INTO ai_cache_title_token (kind, token, cache_key, song_title, updated_at)
            VALUES ($kind, $token, $key, $title, $now)
            """;
        ins.Parameters.AddWithValue("$kind", kind);
        ins.Parameters.AddWithValue("$token", token);
        ins.Parameters.AddWithValue("$key", key);
        ins.Parameters.AddWithValue("$title", songTitle);
        ins.Parameters.AddWithValue("$now", now);
        ins.ExecuteNonQuery();
    }
    tx.Commit();
    return Results.Json(new { ok = true, stored = true, verification = new { status = "unverified", platform, source = "csharp", note = "" } });
});

// ── 受 SYNC_TOKEN 保护的同步接口 ───────────────────────────────────────────
app.Use(async (ctx, next) =>
{
    if (!ctx.Request.Path.StartsWithSegments("/api", out var rest) || rest.StartsWithSegments("/ai-cache"))
    {
        await next();
        return;
    }
    if (syncToken.Length < 8)
    {
        await ctx.Response.WriteAsJsonAsync(new { ok = false, error = "SYNC_TOKEN is too weak. Must be at least 8 characters long." });
        return;
    }
    var auth = ctx.Request.Headers.Authorization.ToString();
    if (!auth.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) || !CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(auth["Bearer ".Length..]), Encoding.UTF8.GetBytes(syncToken)))
    {
        ctx.Response.StatusCode = 401;
        await ctx.Response.WriteAsJsonAsync(new { ok = false, error = "unauthorized" });
        return;
    }
    await next();
});
var api = app.MapGroup("/api");

api.MapGet("/state", () =>
{
    using var conn = Open();
    using var cmd = conn.CreateCommand();
    cmd.CommandText = """
        SELECT (SELECT updated_at FROM settings WHERE key = 'visual') AS settingsUpdatedAt,
               (SELECT MAX(updated_at) FROM theme_buckets) AS themesUpdatedAt,
               (SELECT SUM(count) FROM theme_buckets) AS themeCount
        """;
    using var r = cmd.ExecuteReader();
    r.Read();
    return Results.Json(new
    {
        schemaVersion = SchemaVersion,
        settingsUpdatedAt = Str(r, "settingsUpdatedAt"),
        themesUpdatedAt = Str(r, "themesUpdatedAt"),
        themeCount = r.IsDBNull(r.GetOrdinal("themeCount")) ? 0 : r.GetInt64(r.GetOrdinal("themeCount")),
    });
});

api.MapGet("/settings", () =>
{
    using var conn = Open();
    using var cmd = conn.CreateCommand();
    cmd.CommandText = "SELECT value_json FROM settings WHERE key = 'visual'";
    var value = cmd.ExecuteScalar() as string;
    return Results.Content(value ?? "null", "application/json");
});

api.MapPut("/settings", async (HttpContext ctx) =>
{
    JsonElement body;
    try { body = await ctx.Request.ReadFromJsonAsync<JsonElement>(); }
    catch { return Results.Json(new { ok = false, error = "invalid_settings" }, statusCode: 400); }
    if (body.ValueKind != JsonValueKind.Object ||
        !body.TryGetProperty("schemaVersion", out var sv) ||
        (sv.GetInt32() != 1 && sv.GetInt32() != SchemaVersion) ||
        !body.TryGetProperty("updatedAt", out var updatedAt) ||
        !body.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Object)
        return Results.Json(new { ok = false, error = "invalid_settings" }, statusCode: 400);
    using var conn = Open();
    using var cmd = conn.CreateCommand();
    cmd.CommandText = """
        INSERT INTO settings (key, value_json, updated_at) VALUES ('visual', $json, $at)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
        WHERE excluded.updated_at >= settings.updated_at
        """;
    cmd.Parameters.AddWithValue("$json", body.GetRawText());
    cmd.Parameters.AddWithValue("$at", updatedAt.GetString() ?? Now());
    cmd.ExecuteNonQuery();
    return Results.Json(new { ok = true, accepted = true });
});

app.MapGet("/admin/api/stats", () =>
{
    using var conn = Open();
    using var cmd = conn.CreateCommand();
    cmd.CommandText = "SELECT COUNT(*) FROM ai_cache";
    var entries = Convert.ToInt64(cmd.ExecuteScalar() ?? 0L);
    using var hitCmd = conn.CreateCommand();
    hitCmd.CommandText = "SELECT COUNT(DISTINCT song_title) FROM ai_cache WHERE song_title IS NOT NULL AND song_title <> ''";
    var songs = Convert.ToInt64(hitCmd.ExecuteScalar() ?? 0L);
    return Results.Json(new { ok = true, schemaVersion = SchemaVersion, backend = "folia-csharp", entries, songs });
});

var port = Environment.GetEnvironmentVariable("PORT") ?? "8080";
app.Run($"http://0.0.0.0:{port}");
