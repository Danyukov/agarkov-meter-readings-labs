using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

// C# handler: one JSON request in stdin, one JSON response in stdout.
var options = new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
try
{
    using var document = JsonDocument.Parse(Console.In.ReadToEnd());
    var root = document.RootElement;
    if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("a", out var aElement)
        || !root.TryGetProperty("b", out var bElement)
        || aElement.ValueKind != JsonValueKind.String || bElement.ValueKind != JsonValueKind.String)
        throw new ArgumentException("a и b должны быть строками.");
    bool caseSensitive = true;
    if (root.TryGetProperty("caseSensitive", out var caseFlag))
    {
        if (caseFlag.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            throw new ArgumentException("caseSensitive должен быть логическим значением.");
        caseSensitive = caseFlag.GetBoolean();
    }
    string a = aElement.GetString()!, b = bElement.GetString()!;
    if (!caseSensitive) { a = a.ToUpperInvariant(); b = b.ToUpperInvariant(); }
    Rune[] x = a.EnumerateRunes().ToArray(), y = b.EnumerateRunes().ToArray();
    if (x.Length > 1000 || y.Length > 1000) throw new ArgumentException("Максимум 1000 Unicode-символов в строке.");
    // Dynamic programming; O(n*m) time and O(m) additional memory.
    int[] previous = Enumerable.Range(0, y.Length + 1).ToArray();
    for (int i = 1; i <= x.Length; i++)
    {
        int[] current = new int[y.Length + 1]; current[0] = i;
        for (int j = 1; j <= y.Length; j++)
            current[j] = Math.Min(Math.Min(previous[j] + 1, current[j - 1] + 1),
                previous[j - 1] + (x[i - 1] == y[j - 1] ? 0 : 1));
        previous = current;
    }
    Console.WriteLine(JsonSerializer.Serialize(new { data = new { distance = previous[y.Length], caseSensitive,
        lengthA = x.Length, lengthB = y.Length }, runtime = "C# / .NET" }, options));
}
catch (Exception error) when (error is JsonException or ArgumentException)
{
    Console.WriteLine(JsonSerializer.Serialize(new { error = error.Message, status = 400 }, options));
}
