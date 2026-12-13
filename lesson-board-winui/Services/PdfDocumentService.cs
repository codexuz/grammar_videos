using Microsoft.Graphics.Canvas;
using Windows.Data.Pdf;
using Windows.Foundation;
using Windows.Storage;
using Windows.Storage.Streams;

namespace LessonBoardWinUI.Services;

public sealed record PdfRef(string Id, string Path);

/// <summary>
/// Holds every PDF used by the lesson (a lesson can mix several PDFs and blank boards).
/// Full-size page bitmaps are kept in a small LRU cache so long books don't eat GPU memory.
/// </summary>
public sealed class PdfLibrary : IDisposable
{
    private sealed class Doc
    {
        public required string Id { get; init; }
        public required string Path { get; init; }
        public required PdfDocument Pdf { get; init; }
    }

    private const int MaxFullPages = 10;
    private const int MaxThumbPages = 400;

    private readonly Dictionary<string, Doc> _docs = [];
    private readonly List<string> _order = [];
    private readonly Dictionary<string, CanvasBitmap> _full = [];
    private readonly LinkedList<string> _fullLru = new();
    private readonly Dictionary<string, CanvasBitmap> _thumbs = [];
    private readonly Dictionary<string, Task<CanvasBitmap?>> _inflight = [];

    public IReadOnlyList<PdfRef> Documents => _order.Select(id => new PdfRef(id, _docs[id].Path)).ToList();
    public bool IsEmpty => _docs.Count == 0;
    public string? FirstId => _order.Count > 0 ? _order[0] : null;

    public string? Resolve(string? pdfId) => pdfId is not null && _docs.ContainsKey(pdfId) ? pdfId : FirstId;

    public string? FileName(string? pdfId) => Resolve(pdfId) is string id ? System.IO.Path.GetFileName(_docs[id].Path) : null;

    public int PageCount(string? pdfId) => Resolve(pdfId) is string id ? (int)_docs[id].Pdf.PageCount : 0;

    public async Task<(string Id, int Pages)> AddAsync(string filePath, string? id = null)
    {
        var existing = _docs.Values.FirstOrDefault(d => string.Equals(d.Path, filePath, StringComparison.OrdinalIgnoreCase));
        if (existing is not null && (id is null || id == existing.Id))
            return (existing.Id, (int)existing.Pdf.PageCount);

        var file = await StorageFile.GetFileFromPathAsync(filePath);
        var pdf = await PdfDocument.LoadFromFileAsync(file);
        id ??= Guid.NewGuid().ToString("N")[..10];
        _docs[id] = new Doc { Id = id, Path = filePath, Pdf = pdf };
        _order.Add(id);
        return (id, (int)pdf.PageCount);
    }

    public Size PageSize(string? pdfId, int pageNumber)
    {
        if (Resolve(pdfId) is not string id) return new Size(612, 792);
        var doc = _docs[id].Pdf;
        if (pageNumber < 1 || pageNumber > doc.PageCount) return new Size(612, 792);
        using var page = doc.GetPage((uint)(pageNumber - 1));
        return page.Size;
    }

    /// <summary>The cached full-size bitmap if it is ready, else null (never blocks).</summary>
    public CanvasBitmap? TryGetPage(string? pdfId, int pageNumber)
    {
        if (Resolve(pdfId) is not string id) return null;
        var key = $"{id}:{pageNumber}";
        if (_full.TryGetValue(key, out var bmp))
        {
            Touch(key);
            return bmp;
        }
        return _thumbs.GetValueOrDefault(key);
    }

    public Task<CanvasBitmap?> RenderPageAsync(ICanvasResourceCreator creator, string? pdfId, int pageNumber)
        => RenderAsync(creator, pdfId, pageNumber, thumb: false);

    public Task<CanvasBitmap?> RenderThumbAsync(ICanvasResourceCreator creator, string? pdfId, int pageNumber)
        => RenderAsync(creator, pdfId, pageNumber, thumb: true);

    public CanvasBitmap? TryGetThumb(string? pdfId, int pageNumber)
        => Resolve(pdfId) is string id ? _thumbs.GetValueOrDefault($"{id}:{pageNumber}") ?? _full.GetValueOrDefault($"{id}:{pageNumber}") : null;

    private async Task<CanvasBitmap?> RenderAsync(ICanvasResourceCreator creator, string? pdfId, int pageNumber, bool thumb)
    {
        if (Resolve(pdfId) is not string id) return null;
        var doc = _docs[id].Pdf;
        if (pageNumber < 1 || pageNumber > doc.PageCount) return null;

        string key = $"{id}:{pageNumber}";
        var cache = thumb ? _thumbs : _full;
        if (cache.TryGetValue(key, out var cached))
        {
            if (!thumb) Touch(key);
            return cached;
        }

        string flightKey = (thumb ? "t:" : "f:") + key;
        if (_inflight.TryGetValue(flightKey, out var running)) return await running;

        var task = RenderCoreAsync(creator, doc, pageNumber, thumb ? 420u : 2600u);
        _inflight[flightKey] = task;
        try
        {
            var bmp = await task;
            if (bmp is null) return null;
            if (thumb)
            {
                if (_thumbs.Count >= MaxThumbPages)
                {
                    var first = _thumbs.Keys.First();
                    _thumbs[first].Dispose();
                    _thumbs.Remove(first);
                }
                _thumbs[key] = bmp;
            }
            else
            {
                _full[key] = bmp;
                Touch(key);
                while (_fullLru.Count > MaxFullPages)
                {
                    var old = _fullLru.Last!.Value;
                    _fullLru.RemoveLast();
                    if (_full.Remove(old, out var gone)) gone.Dispose();
                }
            }
            return bmp;
        }
        finally
        {
            _inflight.Remove(flightKey);
        }
    }

    private static async Task<CanvasBitmap?> RenderCoreAsync(ICanvasResourceCreator creator, PdfDocument doc, int pageNumber, uint longEdge)
    {
        using var page = doc.GetPage((uint)(pageNumber - 1));
        var size = page.Size;
        double scale = longEdge / Math.Max(1.0, Math.Max(size.Width, size.Height));
        var opts = new PdfPageRenderOptions
        {
            DestinationWidth = (uint)Math.Max(16, Math.Round(size.Width * scale)),
            DestinationHeight = (uint)Math.Max(16, Math.Round(size.Height * scale)),
            BackgroundColor = Windows.UI.Color.FromArgb(255, 255, 255, 255),
        };
        using var stream = new InMemoryRandomAccessStream();
        await page.RenderToStreamAsync(stream, opts);
        stream.Seek(0);
        return await CanvasBitmap.LoadAsync(creator, stream);
    }

    private void Touch(string key)
    {
        var node = _fullLru.Find(key);
        if (node is not null) _fullLru.Remove(node);
        _fullLru.AddFirst(key);
    }

    public void Clear()
    {
        foreach (var b in _full.Values) b.Dispose();
        foreach (var b in _thumbs.Values) b.Dispose();
        _full.Clear();
        _thumbs.Clear();
        _fullLru.Clear();
        _docs.Clear();
        _order.Clear();
    }

    public void Dispose() => Clear();
}
