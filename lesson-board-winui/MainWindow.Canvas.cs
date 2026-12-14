using LessonBoardWinUI.Models;
using LessonBoardWinUI.Services;
using Microsoft.Graphics.Canvas.UI;
using Microsoft.Graphics.Canvas.UI.Xaml;
using Microsoft.UI;
using Microsoft.UI.Input;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Windows.Foundation;
using Windows.System;
using Windows.UI.Core;
using DispatcherQueueTimer = Microsoft.UI.Dispatching.DispatcherQueueTimer;

namespace LessonBoardWinUI;

public sealed partial class MainWindow
{
    private enum DragKind { None, DrawStroke, DrawShape, Erase, Pan, MoveItem, ResizeItem, DragCurtain }
    private DragKind _dragKind = DragKind.None;
    private Point _panStartClient;
    private float _panStartX, _panStartY;
    private StagePoint _lastWorldPt;
    private ResizeHandle _activeResizeHandle = ResizeHandle.None;
    private bool _dragMutated;

    // ==================== STAGE SIZING & RENDERING ====================

    private void StageViewport_SizeChanged(object sender, SizeChangedEventArgs e)
    {
        double availW = Math.Max(320, e.NewSize.Width - 40);
        double availH = Math.Max(180, e.NewSize.Height - 40);
        const double ratio = 16.0 / 9.0;
        double w = availW;
        double h = w / ratio;
        if (h > availH)
        {
            h = availH;
            w = h * ratio;
        }
        StageFrameBorder.Width = Math.Floor(w);
        StageFrameBorder.Height = Math.Floor(h);
        // The canvas gets its new size after this event, so wait for layout before lining the editor up with it.
        DispatcherQueue.TryEnqueue(RepositionInlineEditor);
    }

    private void StageCanvas_CreateResources(CanvasControl sender, CanvasCreateResourcesEventArgs args)
    {
        // Device (re)created: bitmaps owned by the old device are gone.
        if (args.Reason != CanvasCreateResourcesReason.FirstTime)
        {
            _pdfs.Clear();
            _imageCache.Clear();
            args.TrackAsyncAction(ReloadAfterDeviceLostAsync().AsAsyncAction());
        }
    }

    private async Task ReloadAfterDeviceLostAsync()
    {
        if (_currentFilePath is not null && File.Exists(_currentFilePath)) await LoadProjectFileAsync(_currentFilePath, quiet: true);
    }

    /// <summary>Make sure the active page's PDF bitmap(s) are rendering; prefetch the next page.</summary>
    private void EnsureActivePdfLoaded()
    {
        if (_pages.Count == 0) return;
        var page = ActivePage;
        if (!page.IsPdf) return;

        async Task Load(LessonPage p, int n)
        {
            var bmp = await _pdfs.RenderPageAsync(StageCanvas, p.PdfId, n);
            if (bmp is not null && ReferenceEquals(p, ActivePage)) StageCanvas.Invalidate();
        }

        _ = Load(page, page.PdfPageNumber!.Value);
        if (page.PdfPageNumber2 is int n2) _ = Load(page, n2);

        // Prefetch the following page so turning pages is instant.
        if (_activePageIndex + 1 < _pages.Count && _pages[_activePageIndex + 1] is { IsPdf: true } next)
        {
            _ = _pdfs.RenderPageAsync(StageCanvas, next.PdfId, next.PdfPageNumber!.Value);
            if (next.PdfPageNumber2 is int nn) _ = _pdfs.RenderPageAsync(StageCanvas, next.PdfId, nn);
        }
    }

    private Size PdfPageSize(LessonPage p, int n) => _pdfs.PageSize(p.PdfId, n);

    /// <param name="snapshot">True for the recorder: copies every list so the background thread never sees a half-edited scene.</param>
    private RenderContext BuildRenderContext(bool isExportFrame, bool snapshot = false, LessonPage? pageOverride = null)
    {
        var page = pageOverride ?? ActivePage;
        bool isPdf = page.IsPdf;
        var cam = snapshot ? new CameraTransform { Zoom = _camera.Zoom, PanX = _camera.PanX, PanY = _camera.PanY } : _camera;
        if (pageOverride is not null) cam = new CameraTransform();

        return new RenderContext
        {
            Background = page.Background,
            IsPdf = isPdf,
            PdfBitmap = isPdf ? _pdfs.TryGetPage(page.PdfId, page.PdfPageNumber!.Value) : null,
            PdfBitmap2 = isPdf && page.PdfPageNumber2 is int n2 ? _pdfs.TryGetPage(page.PdfId, n2) : null,
            PdfSize1 = isPdf ? PdfPageSize(page, page.PdfPageNumber!.Value) : default,
            PdfSize2 = isPdf && page.PdfPageNumber2 is int m2 ? PdfPageSize(page, m2) : null,
            Items = snapshot ? page.Items.ToArray() : page.Items,
            DraftItem = pageOverride is not null ? null : snapshot ? _draftItem?.Clone() : _draftItem,
            SelectedId = isExportFrame ? null : _selectedId,
            EditingId = isExportFrame ? null : _editingItemId,
            Camera = cam,
            ImageCache = snapshot ? new Dictionary<string, Microsoft.Graphics.Canvas.CanvasBitmap>(_imageCache) : _imageCache,
            LaserTrail = pageOverride is not null ? [] : snapshot ? _laserTrail.ToArray() : _laserTrail,
            LaserColorHex = _style.LaserColorHex,
            SpotlightActive = pageOverride is null && _activeTool == ToolType.Spotlight,
            PointerStagePos = pageOverride is null ? _pointerStagePos : null,
            ClickRipples = pageOverride is not null ? [] : snapshot ? _clickRipples.ToArray() : _clickRipples,
            Curtain = pageOverride is not null ? new CurtainState() : snapshot ? new CurtainState { Enabled = _curtain.Enabled, FromTop = _curtain.FromTop, PositionY = _curtain.PositionY } : _curtain,
            LowerThird = pageOverride is not null ? new LowerThirdConfig() : snapshot
                ? new LowerThirdConfig { Visible = _lowerThird.Visible, Title = _lowerThird.Title, Subtitle = _lowerThird.Subtitle, AccentHex = _lowerThird.AccentHex, Position = _lowerThird.Position }
                : _lowerThird,
            ShowClickRipples = _recSettings.ShowClickRipples,
            ShowCursorInStudio = _recSettings.ShowCursorInStudio,

            WebcamOptions = pageOverride is null && _webcam.IsRunning ? (snapshot ? CloneWebcamOptions() : _settings.Webcam) : null,
            IsExportFrame = isExportFrame,
            NowMs = _clock.ElapsedMilliseconds,
        };
    }

    private WebcamSettings CloneWebcamOptions()
    {
        var w = _settings.Webcam;
        return new WebcamSettings { Enabled = w.Enabled, Corner = w.Corner, Shape = w.Shape, Size = w.Size, Mirror = w.Mirror, DeviceId = w.DeviceId };
    }

    private void StageCanvas_Draw(CanvasControl sender, CanvasDrawEventArgs args)
    {
        if (_pages.Count == 0) return;
        Win2DStudioRenderer.Render(args.DrawingSession, sender, (float)sender.ActualWidth, (float)sender.ActualHeight,
            BuildRenderContext(isExportFrame: false) with { Webcam = _webcamPicture.Update(sender.Device, _webcam.Feed) });

        // Hand the recorder a frozen copy of what is now on screen.
        if (_recorder.IsRecording)
        {
            _recorder.PublishFrame(BuildRenderContext(isExportFrame: true, snapshot: true));
        }
    }

    private void AnimTimer_Tick(DispatcherQueueTimer sender, object args)
    {
        long now = _clock.ElapsedMilliseconds;
        bool needRedraw = false;
        if (_laserTrail.Count > 0)
        {
            _laserTrail.RemoveAll(p => now - p.TimestampMs > 780);
            needRedraw = true;
        }
        if (_clickRipples.Count > 0)
        {
            _clickRipples.RemoveAll(r => now - r.TimestampMs > 520);
            needRedraw = true;
        }
        if (_webcamDirty)
        {
            _webcamDirty = false;
            needRedraw = true;
        }
        if (needRedraw) StageCanvas.Invalidate();
    }

    // ==================== COORDINATES ====================

    private StagePoint ClientToStage(Point pt)
    {
        double w = Math.Max(1.0, StageCanvas.ActualWidth);
        double h = Math.Max(1.0, StageCanvas.ActualHeight);
        return new StagePoint((float)(pt.X / w * StudioConstants.StageWidth), (float)(pt.Y / h * StudioConstants.StageHeight));
    }

    private StagePoint StageToWorld(StagePoint stage)
    {
        float wx = (stage.X - StudioConstants.StageWidth / 2f - _camera.PanX) / _camera.Zoom + StudioConstants.StageWidth / 2f;
        float wy = (stage.Y - StudioConstants.StageHeight / 2f - _camera.PanY) / _camera.Zoom + StudioConstants.StageHeight / 2f;
        return new StagePoint(wx, wy);
    }

    private Point WorldToCanvasPx(StagePoint world)
    {
        float sx = (world.X - StudioConstants.StageWidth / 2f) * _camera.Zoom + StudioConstants.StageWidth / 2f + _camera.PanX;
        float sy = (world.Y - StudioConstants.StageHeight / 2f) * _camera.Zoom + StudioConstants.StageHeight / 2f + _camera.PanY;
        return new Point(sx / StudioConstants.StageWidth * StageCanvas.ActualWidth, sy / StudioConstants.StageHeight * StageCanvas.ActualHeight);
    }

    private static bool IsKeyDown(VirtualKey k) => InputKeyboardSource.GetKeyStateForCurrentThread(k).HasFlag(CoreVirtualKeyStates.Down);

    // ==================== POINTER ====================

    private void StageCanvas_PointerPressed(object sender, PointerRoutedEventArgs e)
    {
        var pp = e.GetCurrentPoint(StageCanvas);
        bool left = pp.Properties.IsLeftButtonPressed || pp.PointerDeviceType != Microsoft.UI.Input.PointerDeviceType.Mouse;
        bool middle = pp.Properties.IsMiddleButtonPressed;
        bool penEraser = pp.Properties.IsEraser;
        if (!left && !middle) return;
        e.Handled = true; // otherwise the window moves keyboard focus after us and the text editor closes at once
        bool wasEditing = _editingItemId is not null;

        // Take keyboard focus off text boxes / buttons so shortcuts work right after drawing.
        StageCanvas.Focus(FocusState.Pointer);
        StageCanvas.CapturePointer(e.Pointer);
        var stagePt = ClientToStage(pp.Position);
        var worldPt = StageToWorld(stagePt);
        _pointerStagePos = stagePt;

        if (_recSettings.ShowClickRipples && _activeTool is not (ToolType.Pen or ToolType.Highlighter or ToolType.Laser))
        {
            _clickRipples.Add(new ClickRipple(stagePt.X, stagePt.Y, _clock.ElapsedMilliseconds, _style.ColorHex));
        }

        if (_curtain.Enabled && MathF.Abs(stagePt.Y - _curtain.PositionY * StudioConstants.StageHeight) <= 26f)
        {
            _dragKind = DragKind.DragCurtain;
            return;
        }

        CloseInlineEditor(commit: true);

        if (_spacePanning || _activeTool == ToolType.Pan || middle)
        {
            _dragKind = DragKind.Pan;
            _panStartClient = pp.Position;
            _panStartX = _camera.PanX;
            _panStartY = _camera.PanY;
            return;
        }

        var tool = penEraser ? ToolType.Eraser : _activeTool;

        if (tool == ToolType.Laser)
        {
            _laserTrail.Add(new LaserTrailPoint(stagePt.X, stagePt.Y, _clock.ElapsedMilliseconds));
            StageCanvas.Invalidate();
            return;
        }
        if (tool == ToolType.Spotlight)
        {
            StageCanvas.Invalidate();
            return;
        }

        if (tool == ToolType.Select)
        {
            if (!string.IsNullOrEmpty(_selectedId) && ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId) is { } currentSel)
            {
                var handle = HitTestHelper.HitTestResizeHandle(HitTestHelper.GetBounds(currentSel), worldPt, 18f / _camera.Zoom);
                if (handle != ResizeHandle.None)
                {
                    _dragKind = DragKind.ResizeItem;
                    _activeResizeHandle = handle;
                    _lastWorldPt = worldPt;
                    _dragMutated = false;
                    return;
                }
            }

            var hit = HitTestHelper.FindTopmostHit(ActivePage.Items, worldPt);
            _selectedId = hit?.Id;
            if (hit is not null)
            {
                _dragKind = DragKind.MoveItem;
                _lastWorldPt = worldPt;
                _dragMutated = false;
            }
            SyncPropertiesVisibility();
            StageCanvas.Invalidate();
            return;
        }

        if (tool is ToolType.Pen or ToolType.Highlighter)
        {
            _selectedId = null;
            bool hl = tool == ToolType.Highlighter;
            _draftItem = new StrokeItem
            {
                IsHighlighter = hl,
                ColorHex = _style.ColorHex,
                Width = hl ? _style.HighlighterWidth : _style.StrokeWidth,
                Opacity = hl ? 0.36f : 1f,
                Points = [worldPt],
            };
            _dragKind = DragKind.DrawStroke;
            PanelSelectionActions.Visibility = Visibility.Collapsed;
            StageCanvas.Invalidate();
            return;
        }

        if (tool == ToolType.Eraser)
        {
            _selectedId = null;
            _dragKind = DragKind.Erase;
            _dragMutated = false;
            EraseAt(worldPt);
            return;
        }

        if (tool is ToolType.Line or ToolType.Arrow or ToolType.DoubleArrow or ToolType.Rect or ToolType.Ellipse or ToolType.Callout)
        {
            _selectedId = null;
            _draftItem = new ShapeItem
            {
                ShapeKind = tool,
                X1 = worldPt.X, Y1 = worldPt.Y, X2 = worldPt.X, Y2 = worldPt.Y,
                StrokeColorHex = _style.ColorHex,
                FillColorHex = _style.ColorHex,
                FillOpacity = _style.FillOpacity,
                StrokeWidth = _style.StrokeWidth,
                Dashed = _style.Dashed,
            };
            _dragKind = DragKind.DrawShape;
            PanelSelectionActions.Visibility = Visibility.Collapsed;
            StageCanvas.Invalidate();
            return;
        }

        if (tool == ToolType.Text)
        {
            // Clicking an existing text box edits it instead of stacking a new one on top.
            var existing = HitTestHelper.FindTopmostHit(ActivePage.Items, worldPt) as TextItem;
            if (existing is null && wasEditing) { SyncPropertiesVisibility(); return; } // this click only finished the last text
            OpenInlineEditorFromClick(existing ?? AddTextItemAt(worldPt), isNew: existing is null);
            return;
        }

        if (tool == ToolType.Sticky)
        {
            if (wasEditing) { SyncPropertiesVisibility(); return; }
            var sticky = new StickyNoteItem
            {
                X = MathF.Max(20f, worldPt.X - 150f),
                Y = MathF.Max(20f, worldPt.Y - 95f),
                Width = 300f,
                Height = 200f,
                Title = "Grammar tip",
                Text = string.Empty,
                Theme = _style.StickyTheme,
            };
            ActivePage.Items.Add(sticky);
            OpenInlineEditorFromClick(sticky, isNew: true);
            return;
        }

        if (tool == ToolType.Badge)
        {
            ActivePage.Items.Add(new BadgeItem { X = worldPt.X, Y = worldPt.Y, Number = _nextBadgeNum++, ColorHex = _style.ColorHex, Radius = 26f });
            ActivePage.PushHistory();
            TxtNextStamp.Text = $"Next #{_nextBadgeNum}";
            SyncPageFooterAndNotes();
            MarkDirty();
            StageCanvas.Invalidate();
        }
    }

    private void EraseAt(StagePoint worldPt)
    {
        var hit = HitTestHelper.FindTopmostHit(ActivePage.Items, worldPt);
        if (hit is null) return;
        ActivePage.Items.Remove(hit);
        _dragMutated = true;
        StageCanvas.Invalidate();
    }

    private void StageCanvas_PointerMoved(object sender, PointerRoutedEventArgs e)
    {
        var pp = e.GetCurrentPoint(StageCanvas);
        var stagePt = ClientToStage(pp.Position);
        var worldPt = StageToWorld(stagePt);
        _pointerStagePos = stagePt;

        if (_activeTool == ToolType.Laser && (_dragKind == DragKind.None || pp.IsInContact))
        {
            _laserTrail.Add(new LaserTrailPoint(stagePt.X, stagePt.Y, _clock.ElapsedMilliseconds));
            StageCanvas.Invalidate();
        }
        else if (_activeTool == ToolType.Spotlight
            || (_recorder.IsRecording && _recSettings.RecordsBoard && (_recSettings.ShowCursorInStudio || _recSettings.Mode == CaptureMode.FollowCursor)))
        {
            StageCanvas.Invalidate();
        }

        // Cursor hints (cached so we don't allocate a new InputSystemCursor every PointerMoved)
        SetStageCursor(_dragKind == DragKind.Pan || _spacePanning || _activeTool == ToolType.Pan
            ? InputSystemCursorShape.SizeAll
            : _activeTool == ToolType.Select ? InputSystemCursorShape.Arrow
            : _activeTool == ToolType.Text ? InputSystemCursorShape.IBeam
            : InputSystemCursorShape.Cross);

        if (_dragKind == DragKind.None) return;

        // Pointer intermediate points give smooth ink when the UI is busy.
        var intermediates = _dragKind == DragKind.DrawStroke ? e.GetIntermediatePoints(StageCanvas) : null;

        switch (_dragKind)
        {
            case DragKind.DragCurtain:
                _curtain.PositionY = Math.Clamp(stagePt.Y / StudioConstants.StageHeight, 0.04f, 0.96f);
                bool prev = _suppressUiEvents;
                _suppressUiEvents = true;
                SliderCurtainPos.Value = Math.Round(_curtain.PositionY * 100);
                _suppressUiEvents = prev;
                StageCanvas.Invalidate();
                break;

            case DragKind.Pan:
                float scaleX = StudioConstants.StageWidth / (float)Math.Max(1.0, StageCanvas.ActualWidth);
                float scaleY = StudioConstants.StageHeight / (float)Math.Max(1.0, StageCanvas.ActualHeight);
                _camera.PanX = _panStartX + (float)(pp.Position.X - _panStartClient.X) * scaleX;
                _camera.PanY = _panStartY + (float)(pp.Position.Y - _panStartClient.Y) * scaleY;
                RepositionInlineEditor();
                StageCanvas.Invalidate();
                break;

            case DragKind.DrawStroke when _draftItem is StrokeItem stroke:
                bool added = false;
                if (intermediates is not null)
                {
                    for (int i = intermediates.Count - 1; i >= 0; i--)
                    {
                        var wp = StageToWorld(ClientToStage(intermediates[i].Position));
                        var last = stroke.Points[^1];
                        if ((wp.X - last.X) * (wp.X - last.X) + (wp.Y - last.Y) * (wp.Y - last.Y) >= 4f)
                        {
                            stroke.Points.Add(wp);
                            added = true;
                        }
                    }
                }
                if (added) StageCanvas.Invalidate();
                break;

            case DragKind.DrawShape when _draftItem is ShapeItem shape:
                float x2 = worldPt.X, y2 = worldPt.Y;
                if (IsKeyDown(VirtualKey.Shift))
                {
                    float dx = x2 - shape.X1, dy = y2 - shape.Y1;
                    if (shape.ShapeKind is ToolType.Line or ToolType.Arrow or ToolType.DoubleArrow)
                    {
                        float angle = MathF.Round(MathF.Atan2(dy, dx) / (MathF.PI / 4f)) * (MathF.PI / 4f);
                        float dist = MathF.Sqrt(dx * dx + dy * dy);
                        x2 = shape.X1 + MathF.Cos(angle) * dist;
                        y2 = shape.Y1 + MathF.Sin(angle) * dist;
                    }
                    else
                    {
                        float side = MathF.Max(MathF.Abs(dx), MathF.Abs(dy));
                        x2 = shape.X1 + (dx >= 0 ? side : -side);
                        y2 = shape.Y1 + (dy >= 0 ? side : -side);
                    }
                }
                shape.X2 = x2;
                shape.Y2 = y2;
                StageCanvas.Invalidate();
                break;

            case DragKind.Erase:
                EraseAt(worldPt);
                break;

            case DragKind.MoveItem when !string.IsNullOrEmpty(_selectedId):
                float mdx = worldPt.X - _lastWorldPt.X, mdy = worldPt.Y - _lastWorldPt.Y;
                if (ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId) is { } sel && (MathF.Abs(mdx) > 0.2f || MathF.Abs(mdy) > 0.2f))
                {
                    HitTestHelper.MoveItem(sel, mdx, mdy);
                    _lastWorldPt = worldPt;
                    _dragMutated = true;
                    StageCanvas.Invalidate();
                }
                break;

            case DragKind.ResizeItem when !string.IsNullOrEmpty(_selectedId):
                float rdx = worldPt.X - _lastWorldPt.X, rdy = worldPt.Y - _lastWorldPt.Y;
                if (ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId) is { } rsel && (MathF.Abs(rdx) > 0.2f || MathF.Abs(rdy) > 0.2f))
                {
                    if (!_dragMutated && rsel is TextItem snap) TextItemLayout.SnapWidthToText(snap);
                    HitTestHelper.ResizeItem(rsel, _activeResizeHandle, rdx, rdy);
                    _lastWorldPt = worldPt;
                    _dragMutated = true;
                    StageCanvas.Invalidate();
                }
                break;
        }
    }

    private void StageCanvas_PointerCaptureLost(object sender, PointerRoutedEventArgs e)
    {
        if (_dragKind != DragKind.None) FinishDrag();
    }

    private void StageCanvas_PointerReleased(object sender, PointerRoutedEventArgs e)
    {
        StageCanvas.ReleasePointerCapture(e.Pointer);
        FinishDrag();
    }

    private void FinishDrag()
    {
        var kind = _dragKind;
        _dragKind = DragKind.None;

        if (kind == DragKind.DrawStroke && _draftItem is StrokeItem stroke)
        {
            _draftItem = null;
            ActivePage.Items.Add(stroke);
            CommitChange();
        }
        else if (kind == DragKind.DrawShape && _draftItem is ShapeItem shape)
        {
            _draftItem = null;
            if (MathF.Sqrt((shape.X2 - shape.X1) * (shape.X2 - shape.X1) + (shape.Y2 - shape.Y1) * (shape.Y2 - shape.Y1)) > 6f)
            {
                ActivePage.Items.Add(shape);
                CommitChange();
            }
            StageCanvas.Invalidate();
        }
        else if (kind is DragKind.Erase or DragKind.MoveItem or DragKind.ResizeItem && _dragMutated)
        {
            CommitChange();
        }
        else if (kind == DragKind.DragCurtain)
        {
            StageCanvas.Invalidate();
        }
    }

    /// <summary>Record an undo step after an edit and refresh dependent UI.</summary>
    private void CommitChange()
    {
        ActivePage.PushHistory();
        SyncPageFooterAndNotes();
        if (_selectedId is not null && ActivePage.Items.All(i => i.Id != _selectedId)) _selectedId = null;
        PanelSelectionActions.Visibility = _selectedId is not null ? Visibility.Visible : Visibility.Collapsed;
        MarkDirty();
        StageCanvas.Invalidate();
    }

    private void StageCanvas_PointerExited(object sender, PointerRoutedEventArgs e)
    {
        if (_dragKind != DragKind.None) return;
        _pointerStagePos = null;
        StageCanvas.Invalidate();
    }

    private void StageCanvas_PointerWheelChanged(object sender, PointerRoutedEventArgs e)
    {
        var pt = e.GetCurrentPoint(StageCanvas);
        int delta = pt.Properties.MouseWheelDelta;
        if (IsKeyDown(VirtualKey.Control))
        {
            ZoomAt(ClientToStage(pt.Position), delta > 0 ? 1.12f : 1f / 1.12f);
        }
        else if (_camera.Zoom > 1.01f)
        {
            // Scroll pans when zoomed in (Shift = horizontal).
            float step = delta * 0.6f;
            if (IsKeyDown(VirtualKey.Shift) || pt.Properties.IsHorizontalMouseWheel) _camera.PanX += step;
            else _camera.PanY += step;
            RepositionInlineEditor();
            StageCanvas.Invalidate();
        }
        else
        {
            // Wheel over the board turns pages, like a PDF reader.
            if (delta < 0) _ = SelectPageAsync(_activePageIndex + 1);
            else _ = SelectPageAsync(_activePageIndex - 1);
        }
        e.Handled = true;
    }

    private void ZoomAt(StagePoint anchorStage, float factor)
    {
        float oldZoom = _camera.Zoom;
        float newZoom = Math.Clamp(oldZoom * factor, 0.5f, 4f);
        if (MathF.Abs(newZoom - oldZoom) < 0.0001f) return;
        // Keep the point under the cursor fixed.
        float cx = StudioConstants.StageWidth / 2f, cy = StudioConstants.StageHeight / 2f;
        float wx = (anchorStage.X - cx - _camera.PanX) / oldZoom;
        float wy = (anchorStage.Y - cy - _camera.PanY) / oldZoom;
        _camera.Zoom = newZoom;
        _camera.PanX = anchorStage.X - cx - wx * newZoom;
        _camera.PanY = anchorStage.Y - cy - wy * newZoom;
        if (MathF.Abs(newZoom - 1f) < 0.02f) { _camera.Zoom = 1f; _camera.PanX = 0; _camera.PanY = 0; }
        TxtZoomPct.Text = $"{(int)MathF.Round(_camera.Zoom * 100f)}%";
        RepositionInlineEditor();
        StageCanvas.Invalidate();
    }

    private void AdjustZoom(float factor) => ZoomAt(new StagePoint(StudioConstants.StageWidth / 2f, StudioConstants.StageHeight / 2f), factor);

    private void BtnZoomIn_Click(object sender, RoutedEventArgs e) => AdjustZoom(1.15f);
    private void BtnZoomOut_Click(object sender, RoutedEventArgs e) => AdjustZoom(1f / 1.15f);
    private void BtnZoomReset_Click(object sender, RoutedEventArgs e) => ResetZoom();

    private void ResetZoom()
    {
        _camera.Zoom = 1f;
        _camera.PanX = 0f;
        _camera.PanY = 0f;
        TxtZoomPct.Text = "100%";
        RepositionInlineEditor();
        StageCanvas.Invalidate();
    }

    private void StageCanvas_DoubleTapped(object sender, DoubleTappedRoutedEventArgs e)
    {
        var worldPt = StageToWorld(ClientToStage(e.GetPosition(StageCanvas)));
        var hit = HitTestHelper.FindTopmostHit(ActivePage.Items, worldPt);
        if (hit is TextItem or StickyNoteItem && hit.Id != _editingItemId) OpenInlineEditorFromClick(hit);
    }

    // ==================== INLINE TEXT / STICKY EDITOR ====================

    private bool _editingIsNew;
    private string _editingBefore = string.Empty; // the item as it was, to tell a real edit from a look

    // The TextBox template swaps its own colours in on hover and focus. These brushes replace every
    // one of those states; changing their Color restyles the editor live.
    private readonly SolidColorBrush _inlineText = new(Colors.Black);
    private readonly SolidColorBrush _inlineHint = new(Colors.Gray);
    private readonly SolidColorBrush _inlineFill = new(Colors.Transparent);
    private readonly SolidColorBrush _inlineEdge = new(StudioConstants.ParseHex("#993B82F6"));
    private const double InlineEdge = 1;

    private void InitInlineEditor()
    {
        var r = InlineTextBox.Resources;
        foreach (string state in new[] { "", "PointerOver", "Focused" })
        {
            r["TextControlForeground" + state] = _inlineText;
            r["TextControlPlaceholderForeground" + state] = _inlineHint;
            r["TextControlBackground" + state] = _inlineFill;
            r["TextControlBorderBrush" + state] = _inlineEdge;
        }
        r["TextControlBorderThemeThickness"] = new Thickness(InlineEdge);
        r["TextControlBorderThemeThicknessFocused"] = new Thickness(InlineEdge);
        InlineTextBox.Foreground = _inlineText;
        InlineTextBox.Background = _inlineFill;
        InlineTextBox.BorderBrush = _inlineEdge;
        CmbFontFamily.DropDownClosed += (_, _) => RefocusInlineText();
    }

    private AnnotationItem? EditingItem => _editingItemId is null ? null : ActivePage.Items.FirstOrDefault(i => i.Id == _editingItemId);

    /// <summary>Selected or being edited: the text the font controls act on.</summary>
    private TextItem? CurrentTextItem => (EditingItem ?? ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId)) as TextItem;

    private static string Snapshot(AnnotationItem item) => System.Text.Json.JsonSerializer.Serialize(item);

    /// <summary>Start a text box under the pointer, kept inside the visible board.</summary>
    private TextItem AddTextItemAt(StagePoint at)
    {
        var min = StageToWorld(new StagePoint(12f, 12f));
        var max = StageToWorld(new StagePoint(StudioConstants.StageWidth - 12f, StudioConstants.StageHeight - 12f));
        float lineH = _style.FontSize * 1.4f;
        float x = MathF.Max(min.X, MathF.Min(at.X, max.X - 260f));
        // The click marks the middle of the first line, where the I-beam was.
        float y = Math.Clamp(at.Y - lineH / 2f, min.Y, MathF.Max(min.Y, max.Y - lineH));
        var txt = new TextItem
        {
            X = x,
            Y = y,
            Width = Math.Clamp(max.X - x - 28f, 240f, 1100f),
            Text = string.Empty,
            FontSize = _style.FontSize,
            FontFamily = _style.FontFamily,
            Bold = _style.Bold,
            ColorHex = _style.ColorHex,
            BgEnabled = _style.TextBgEnabled,
            BgColorHex = _style.TextBgColorHex,
        };
        ActivePage.Items.Add(txt);
        return txt;
    }

    private void RepositionInlineEditor()
    {
        if (EditingItem is { } item) PositionInlineEditor(item);
    }

    /// <summary>Put the editor exactly where the finished item is drawn: same spot, font size and wrap width.</summary>
    private void PositionInlineEditor(AnnotationItem item)
    {
        if (item is TextItem t)
        {
            var px = WorldToCanvasPx(new StagePoint(t.X, t.Y));
            double scale = StageCanvas.ActualWidth / StudioConstants.StageWidth * _camera.Zoom;
            var (padX, padY) = TextItemLayout.Padding(t);
            double left = Math.Max(0, padX * scale - InlineEdge), top = Math.Max(0, padY * scale - InlineEdge);
            InlineTextBox.Margin = new Thickness(px.X, px.Y, 0, 0);
            InlineTextBox.Padding = new Thickness(left, top, left, top);
            InlineTextBox.MaxWidth = TextItemLayout.WrapWidth(t) * scale + (left + InlineEdge) * 2;
            InlineTextBox.FontSize = Math.Max(1, t.FontSize * scale);
            InlineTextBox.FontFamily = new FontFamily(t.FontFamily);
            InlineTextBox.FontWeight = TextItemLayout.Weight(t);
            _inlineText.Color = StudioConstants.ParseHex(t.ColorHex);
            _inlineHint.Color = StudioConstants.ParseHex(t.ColorHex, 110);
            _inlineFill.Color = t.BgEnabled ? StudioConstants.ParseHex(t.BgColorHex) : Colors.Transparent;
            return;
        }

        if (item is StickyNoteItem s)
        {
            var px = WorldToCanvasPx(new StagePoint(s.X, s.Y));
            double left = Math.Clamp(px.X, 8, Math.Max(8, StageCanvas.ActualWidth - 330));
            double top = Math.Clamp(px.Y, 8, Math.Max(8, StageCanvas.ActualHeight - 230));
            InlineEditorCard.Margin = new Thickness(left, top, 0, 0);
        }
    }

    private bool _openingFromClick;

    /// <summary>
    /// Open during the click itself, so the first keys typed always land in the new box. Waiting for an
    /// idle moment isn't an option: while recording, the interface may not have one for seconds.
    /// </summary>
    private void OpenInlineEditorFromClick(AnnotationItem item, bool isNew = false)
    {
        _openingFromClick = true;
        OpenInlineEditor(item, isNew);
        DispatcherQueue.TryEnqueue(() =>
        {
            // The rest of the click can still move focus away; take it back once.
            _openingFromClick = false;
            if (_editingItemId != item.Id || IsTypingFocus()) return;
            if (item is TextItem) InlineTextBox.Focus(FocusState.Programmatic);
            else TxtInlineBody.Focus(FocusState.Programmatic);
        });
    }

    private void OpenInlineEditor(AnnotationItem item, bool isNew = false)
    {
        _selectedId = item.Id;
        _editingItemId = item.Id;
        _editingIsNew = isNew;
        _editingBefore = Snapshot(item);
        bool prev = _suppressUiEvents;
        _suppressUiEvents = true;
        PositionInlineEditor(item);

        if (item is TextItem txt)
        {
            InlineEditorCard.Visibility = Visibility.Collapsed;
            InlineTextBox.Text = txt.Text;
            InlineTextBox.Visibility = Visibility.Visible;
            _suppressUiEvents = prev;
            InlineTextBox.Focus(FocusState.Programmatic);
            InlineTextBox.SelectionStart = InlineTextBox.Text.Length;
        }

        if (item is StickyNoteItem sticky)
        {
            InlineTextBox.Visibility = Visibility.Collapsed;
            TxtInlineTitle.Visibility = Visibility.Visible;
            TxtInlineTitle.Text = sticky.Title;
            TxtInlineBody.Text = sticky.Text;
            TxtInlineBody.PlaceholderText = "Rule, example or tip…";
            InlineEditorCard.Visibility = Visibility.Visible;
            _suppressUiEvents = prev;
            TxtInlineBody.Focus(FocusState.Programmatic);
            TxtInlineBody.SelectAll();
        }
        SyncPropertiesVisibility();
        StageCanvas.Invalidate();
    }

    private void CloseInlineEditor(bool commit, bool focusBoard = true)
    {
        if (string.IsNullOrEmpty(_editingItemId)) return;
        var item = EditingItem;
        bool isNew = _editingIsNew;
        _editingItemId = null; // first: hiding the editor raises LostFocus, which lands here again
        InlineEditorCard.Visibility = Visibility.Collapsed;
        InlineTextBox.Visibility = Visibility.Collapsed;

        if (item is TextItem t && string.IsNullOrWhiteSpace(t.Text))
        {
            // An empty new text box is simply discarded; emptying an old one deletes it.
            ActivePage.Items.Remove(t);
            _selectedId = null;
            if (!isNew) CommitChange();
        }
        else if (item is not null && (isNew || (commit && Snapshot(item) != _editingBefore)))
        {
            CommitChange();
        }
        if (focusBoard) StageCanvas.Focus(FocusState.Programmatic);
        SyncPropertiesVisibility();
        StageCanvas.Invalidate();
    }

    private void InlineTextBox_TextChanged(object sender, TextChangedEventArgs e)
    {
        if (_suppressUiEvents || EditingItem is not TextItem txt) return;
        txt.Text = TextItemLayout.NormalizeLines(InlineTextBox.Text);
        StageCanvas.Invalidate(); // the video shows the text while it is typed
    }

    private void InlineTextBox_LostFocus(object sender, RoutedEventArgs e)
    {
        if (_openingFromClick || _editingItemId is null || InlineTextBox.Visibility != Visibility.Visible) return;
        // Stay open while the font, size or colour is changed, and when the whole window loses focus.
        var focused = FocusManager.GetFocusedElement(RootGrid.XamlRoot) as DependencyObject;
        if (focused is null or ComboBoxItem || ReferenceEquals(focused, InlineTextBox)) return;
        for (var el = focused; el is not null; el = VisualTreeHelper.GetParent(el))
        {
            if (ReferenceEquals(el, PropertiesBar)) return;
        }
        CloseInlineEditor(commit: true, focusBoard: false); // the user clicked somewhere else; leave focus there
    }

    // Preview: the TextBox would otherwise turn Ctrl+Enter into a line break before we see it.
    private void InlineTextBox_PreviewKeyDown(object sender, KeyRoutedEventArgs e)
    {
        if (!IsKeyDown(VirtualKey.Control)) return;
        if (e.Key == VirtualKey.Enter)
        {
            CloseInlineEditor(commit: true);
            e.Handled = true;
        }
        else if (e.Key == VirtualKey.B && !IsKeyDown(VirtualKey.Shift) && !IsKeyDown(VirtualKey.Menu))
        {
            ToggleBold();
            e.Handled = true;
        }
    }

    /// <summary>A style control changed the text being edited: restyle the editor and go back to typing.</summary>
    private void SyncActiveInlineTextStyle()
    {
        if (EditingItem is not TextItem) return;
        RepositionInlineEditor();
        if (!CmbFontFamily.IsDropDownOpen) RefocusInlineText();
        StageCanvas.Invalidate();
    }

    private void RefocusInlineText()
    {
        if (EditingItem is TextItem) InlineTextBox.Focus(FocusState.Programmatic);
    }

    private void BtnBold_Click(object sender, RoutedEventArgs e) => ToggleBold();

    private void ToggleBold()
    {
        _style.Bold = !(CurrentTextItem?.Bold ?? _style.Bold);
        if (CurrentTextItem is { } t)
        {
            t.Bold = _style.Bold;
            QueueStyleCommit();
            StageCanvas.Invalidate();
        }
        SyncPropertiesVisibility();
        SyncActiveInlineTextStyle();
    }

    private void InlineEditor_Changed(object sender, TextChangedEventArgs e)
    {
        if (_suppressUiEvents || string.IsNullOrEmpty(_editingItemId)) return;
        var item = ActivePage.Items.FirstOrDefault(i => i.Id == _editingItemId);
        if (item is StickyNoteItem sticky)
        {
            sticky.Title = TxtInlineTitle.Text;
            sticky.Text = TxtInlineBody.Text;
        }
        else if (item is TextItem txt)
        {
            txt.Text = TxtInlineBody.Text;
        }
        StageCanvas.Invalidate();
    }

    private void BtnInlineDone_Click(object sender, RoutedEventArgs e) => CloseInlineEditor(commit: true);

    // ==================== SELECTION ACTIONS ====================

    private void SelectTool(ToolType tool)
    {
        CloseInlineEditor(commit: true);
        _activeTool = tool;
        if (tool != ToolType.Select) _selectedId = null;
        SyncToolRailHighlights();
        SyncPropertiesVisibility();
        StageCanvas.Invalidate();
    }

    private void ToolRail_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button b && b.Tag is string tag && Enum.TryParse<ToolType>(tag, out var tool)) SelectTool(tool);
    }

    private void BtnUndo_Click(object sender, RoutedEventArgs e) => DoUndo();
    private void BtnRedo_Click(object sender, RoutedEventArgs e) => DoRedo();

    private void DoUndo()
    {
        CommitQueuedStyle();
        CloseInlineEditor(commit: true); // text being typed becomes a step of its own, and that is what gets undone
        if (!ActivePage.CanUndo) { ShowToast("Nothing to undo on this page"); return; }
        ActivePage.Undo();
        AfterHistoryJump();
    }

    private void DoRedo()
    {
        CloseInlineEditor(commit: true);
        if (!ActivePage.CanRedo) return;
        ActivePage.Redo();
        AfterHistoryJump();
    }

    private void AfterHistoryJump()
    {
        _selectedId = null;
        SyncPageFooterAndNotes();
        SyncPropertiesVisibility();
        MarkDirty();
        StageCanvas.Invalidate();
    }

    private async void BtnClearPage_Click(object sender, RoutedEventArgs e) => await ClearPageAsync();

    private async Task ClearPageAsync()
    {
        if (ActivePage.Items.Count == 0) return;
        if (!_recorder.IsRecording && ActivePage.Items.Count > 3)
        {
            var dlg = NewDialog("Clear this page?", $"All {ActivePage.Items.Count} drawings on this page will be removed. You can undo with {_shortcuts.Primary(ShortcutAction.Undo)}.", "Clear");
            if (await ShowDialogAsync(dlg) != ContentDialogResult.Primary) return;
        }
        CloseInlineEditor(commit: false);
        ActivePage.Items.Clear();
        _selectedId = null;
        CommitChange();
        SyncPropertiesVisibility();
        ShowToast($"Page cleared ({_shortcuts.Primary(ShortcutAction.Undo)} to undo)");
    }

    private void BtnDuplicateSelected_Click(object sender, RoutedEventArgs e) => DuplicateSelection();

    private void DuplicateSelection()
    {
        if (ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId) is not { } src) return;
        var copy = src.Clone();
        copy.Id = Guid.NewGuid().ToString("N");
        HitTestHelper.MoveItem(copy, 28f, 28f);
        ActivePage.Items.Add(copy);
        _selectedId = copy.Id;
        CommitChange();
    }

    private void BtnDeleteSelected_Click(object sender, RoutedEventArgs e) => DeleteSelection();

    private void DeleteSelection()
    {
        if (string.IsNullOrEmpty(_selectedId)) return;
        ActivePage.Items.RemoveAll(i => i.Id == _selectedId);
        _selectedId = null;
        CommitChange();
        SyncPropertiesVisibility();
    }

    private void BtnBringFront_Click(object sender, RoutedEventArgs e) => Reorder(front: true);
    private void BtnSendBack_Click(object sender, RoutedEventArgs e) => Reorder(front: false);

    private void Reorder(bool front)
    {
        var item = ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId);
        if (item is null) return;
        ActivePage.Items.Remove(item);
        if (front) ActivePage.Items.Add(item);
        else ActivePage.Items.Insert(0, item);
        CommitChange();
    }

    private void NudgeSelection(float dx, float dy)
    {
        if (ActivePage.Items.FirstOrDefault(i => i.Id == _selectedId) is not { } item) return;
        HitTestHelper.MoveItem(item, dx, dy);
        StageCanvas.Invalidate();
        _nudgeCommitPending = true;
    }

    private bool _nudgeCommitPending;

    private static readonly System.Reflection.PropertyInfo? ProtectedCursorProp =
        typeof(UIElement).GetProperty("ProtectedCursor", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
    private InputSystemCursorShape? _lastCursorShape;

    private void SetStageCursor(InputSystemCursorShape? shape)
    {
        if (_lastCursorShape == shape) return;
        _lastCursorShape = shape;
        try
        {
            ProtectedCursorProp?.SetValue(StageCanvas, shape is InputSystemCursorShape s ? InputSystemCursor.Create(s) : null);
        }
        catch { }
    }
}
