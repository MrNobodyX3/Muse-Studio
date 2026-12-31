import { useMemo, useRef, useState, type MouseEvent } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Save,
  Scan,
  SquareDashedMousePointer,
  Trash2
} from 'lucide-react'
import { resolveGenerationPrompts } from '@shared/promptRecovery'
import type { AssetRef, SegmentBoxPrompt, SegmentPointPrompt } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'
import { useAutoScrollToBottom } from '../../hooks/useAutoScrollToBottom'
import { PromptRecoveryBlock } from '../common/PromptRecoveryBlock'

type DrawTool = 'pos_point' | 'neg_point' | 'box'

const OVERLAY_COLORS = [
  '#38bdf8',
  '#34d399',
  '#fbbf24',
  '#f472b6',
  '#a78bfa',
  '#fb7185',
  '#2dd4bf',
  '#fb923c'
]

interface ParsedOverlay {
  id: string
  label?: string
  score?: number
  color: string
  box?: { x1: number; y1: number; x2: number; y2: number }
  points: Array<{ x: number; y: number }>
  polygons: Array<Array<{ x: number; y: number }>>
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function toFiniteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function normalizeCoord(val: number, maxDim: number | null, isPixel: boolean): number {
  const scaled = isPixel && maxDim && maxDim > 0 ? val / maxDim : val
  return Math.max(0, Math.min(1, scaled))
}

function parsePointTuple(raw: unknown): { x: number; y: number } | null {
  if (Array.isArray(raw) && raw.length >= 2) {
    const x = toFiniteNumber(raw[0])
    const y = toFiniteNumber(raw[1])
    if (x !== null && y !== null) return { x, y }
  } else if (isRecord(raw)) {
    const x = toFiniteNumber(raw.x)
    const y = toFiniteNumber(raw.y)
    if (x !== null && y !== null) return { x, y }
  }
  return null
}

function parseSegmentationOverlays(
  outputText: string | undefined,
  naturalSize: { width: number; height: number } | null
): ParsedOverlay[] {
  if (!outputText || !outputText.trim()) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(outputText)
  } catch {
    return []
  }

  let items: unknown[] = []
  if (Array.isArray(parsed)) {
    items = parsed
  } else if (isRecord(parsed)) {
    const collectionKey = ['segments', 'detections', 'boxes', 'masks'].find((k) =>
      Array.isArray(parsed[k])
    )
    if (collectionKey) {
      items = parsed[collectionKey] as unknown[]
    } else if (Array.isArray(parsed.frames) && parsed.frames.length > 0) {
      const firstFrame = parsed.frames[0]
      if (isRecord(firstFrame)) {
        const frameKey = ['segments', 'detections', 'boxes', 'masks'].find((k) =>
          Array.isArray(firstFrame[k])
        )
        if (frameKey) {
          items = firstFrame[frameKey] as unknown[]
        }
      }
    }
  }

  if (items.length === 0) return []

  const rawRecords = items.filter(isRecord)
  let hasPixelCoords = false
  for (const rec of rawRecords) {
    const box = rec.box ?? rec.bbox
    if (Array.isArray(box) && box.some((n) => typeof n === 'number' && n > 1)) {
      hasPixelCoords = true
      break
    }
    if (isRecord(box)) {
      const vals = [box.x, box.y, box.width, box.height, box.x1, box.y1, box.x2, box.y2]
      if (vals.some((n) => typeof n === 'number' && n > 1)) {
        hasPixelCoords = true
        break
      }
    }
    if (Array.isArray(rec.points)) {
      for (const p of rec.points) {
        const pt = parsePointTuple(p)
        if (pt && (pt.x > 1 || pt.y > 1)) {
          hasPixelCoords = true
          break
        }
      }
    }
    if (hasPixelCoords) break
  }

  const nw = naturalSize?.width ?? null
  const nh = naturalSize?.height ?? null

  const overlays: ParsedOverlay[] = []
  rawRecords.forEach((rec, idx) => {
    const color = OVERLAY_COLORS[idx % OVERLAY_COLORS.length]
    const label =
      typeof rec.label === 'string'
        ? rec.label
        : typeof rec.name === 'string'
          ? rec.name
          : typeof rec.class === 'string'
            ? rec.class
            : typeof rec.category === 'string'
              ? rec.category
              : undefined
    const score = toFiniteNumber(rec.score ?? rec.confidence) ?? undefined

    let box: ParsedOverlay['box']
    const rawBox = rec.box ?? rec.bbox
    if (Array.isArray(rawBox) && rawBox.length >= 4) {
      const a = toFiniteNumber(rawBox[0])
      const b = toFiniteNumber(rawBox[1])
      const c = toFiniteNumber(rawBox[2])
      const d = toFiniteNumber(rawBox[3])
      if (a !== null && b !== null && c !== null && d !== null) {
        const x1 = normalizeCoord(Math.min(a, c), nw, hasPixelCoords)
        const y1 = normalizeCoord(Math.min(b, d), nh, hasPixelCoords)
        const x2 = normalizeCoord(Math.max(a, c), nw, hasPixelCoords)
        const y2 = normalizeCoord(Math.max(b, d), nh, hasPixelCoords)
        if (x2 > x1 && y2 > y1) {
          box = { x1, y1, x2, y2 }
        }
      }
    } else if (isRecord(rawBox)) {
      const x = toFiniteNumber(rawBox.x)
      const y = toFiniteNumber(rawBox.y)
      const w = toFiniteNumber(rawBox.width)
      const h = toFiniteNumber(rawBox.height)
      const x1Raw = toFiniteNumber(rawBox.x1)
      const y1Raw = toFiniteNumber(rawBox.y1)
      const x2Raw = toFiniteNumber(rawBox.x2)
      const y2Raw = toFiniteNumber(rawBox.y2)
      if (x !== null && y !== null && w !== null && h !== null) {
        const x1 = normalizeCoord(x, nw, hasPixelCoords)
        const y1 = normalizeCoord(y, nh, hasPixelCoords)
        const x2 = normalizeCoord(x + w, nw, hasPixelCoords)
        const y2 = normalizeCoord(y + h, nh, hasPixelCoords)
        if (x2 > x1 && y2 > y1) {
          box = { x1, y1, x2, y2 }
        }
      } else if (x1Raw !== null && y1Raw !== null && x2Raw !== null && y2Raw !== null) {
        const x1 = normalizeCoord(Math.min(x1Raw, x2Raw), nw, hasPixelCoords)
        const y1 = normalizeCoord(Math.min(y1Raw, y2Raw), nh, hasPixelCoords)
        const x2 = normalizeCoord(Math.max(x1Raw, x2Raw), nw, hasPixelCoords)
        const y2 = normalizeCoord(Math.max(y1Raw, y2Raw), nh, hasPixelCoords)
        if (x2 > x1 && y2 > y1) {
          box = { x1, y1, x2, y2 }
        }
      }
    }

    const points: Array<{ x: number; y: number }> = []
    if (Array.isArray(rec.points)) {
      for (const rawPt of rec.points) {
        const pt = parsePointTuple(rawPt)
        if (pt) {
          const isPx = hasPixelCoords || pt.x > 1 || pt.y > 1
          points.push({
            x: normalizeCoord(pt.x, nw, isPx),
            y: normalizeCoord(pt.y, nh, isPx)
          })
        }
      }
    }

    const polygons: Array<Array<{ x: number; y: number }>> = []
    const rawMask = rec.mask ?? rec.polygon ?? rec.polygons
    const pushPoly = (arr: unknown[]) => {
      const pts: Array<{ x: number; y: number }> = []
      let polyIsPx = hasPixelCoords
      for (const entry of arr) {
        const pt = parsePointTuple(entry)
        if (pt) {
          if (pt.x > 1 || pt.y > 1) polyIsPx = true
          pts.push(pt)
        }
      }
      if (pts.length >= 3) {
        polygons.push(
          pts.map((pt) => ({
            x: normalizeCoord(pt.x, nw, polyIsPx),
            y: normalizeCoord(pt.y, nh, polyIsPx)
          }))
        )
      }
    }

    if (Array.isArray(rawMask) && rawMask.length > 0) {
      const first = rawMask[0]
      if (Array.isArray(first) && Array.isArray(first[0])) {
        for (const poly of rawMask) {
          if (Array.isArray(poly)) pushPoly(poly)
        }
      } else {
        pushPoly(rawMask)
      }
    } else if (isRecord(rawMask)) {
      if (Array.isArray(rawMask.polygon)) {
        pushPoly(rawMask.polygon)
      } else if (Array.isArray(rawMask.points)) {
        pushPoly(rawMask.points)
      } else if (Array.isArray(rawMask.polygons)) {
        for (const poly of rawMask.polygons) {
          if (Array.isArray(poly)) pushPoly(poly)
        }
      }
    }

    if (box || points.length > 0 || polygons.length > 0) {
      overlays.push({
        id: typeof rec.id === 'string' || typeof rec.id === 'number' ? String(rec.id) : `seg-${idx}`,
        label,
        score,
        color,
        box,
        points,
        polygons
      })
    }
  })

  return overlays
}

export function SegmentStudio() {
  const activeProject = useAppStore((s) => s.activeProject)
  const attachedInputs = useAppStore((s) => s.attachedInputs)
  const assets = useAppStore((s) => s.assets)
  const runs = useAppStore((s) => s.runs)
  const segmentParams = useAppStore((s) => s.segmentParams)
  const feedLayout = useAppStore((s) => s.feedLayout)

  const updateSegmentParams = useAppStore((s) => s.updateSegmentParams)
  const attachInput = useAppStore((s) => s.attachInput)
  const promoteOutputToReference = useAppStore((s) => s.promoteOutputToReference)
  const renameAsset = useAppStore((s) => s.renameAsset)

  const [tool, setTool] = useState<DrawTool>('pos_point')
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null)
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null)
  const [expandedRunIds, setExpandedRunIds] = useState<Set<string>>(() => new Set())
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [showOverlays, setShowOverlays] = useState(true)
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null)
  const renameHandledRef = useRef(false)
  const imgRef = useRef<HTMLImageElement | null>(null)

  const commitRename = (out: AssetRef, cancel = false) => {
    if (renameHandledRef.current) return
    renameHandledRef.current = true
    const next = renameDraft.trim()
    setRenamingId(null)
    if (!cancel && next && next !== out.filename) {
      void renameAsset(out.id, next)
    }
  }

  const toggleRunExpanded = (id: string) => {
    setExpandedRunIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const sourceMedia = useMemo(
    () =>
      attachedInputs.find((a) => a.modality === 'image' || a.modality === 'video') ??
      assets.find((a) => a.modality === 'image' || a.modality === 'video') ??
      null,
    [attachedInputs, assets]
  )
  const isVideoSource = sourceMedia?.modality === 'video'

  const segmentRuns = useMemo(
    () =>
      runs
        .filter((r) => r.studioMode === 'segment')
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [runs]
  )

  const latestCompletedRun = useMemo(() => {
    for (let i = segmentRuns.length - 1; i >= 0; i--) {
      const r = segmentRuns[i]
      if (r.status === 'completed' && r.outputText) return r
    }
    return null
  }, [segmentRuns])

  const parsedOverlays = useMemo(
    () => parseSegmentationOverlays(latestCompletedRun?.outputText, naturalSize),
    [latestCompletedRun, naturalSize]
  )

  const { containerRef, contentRef } = useAutoScrollToBottom({
    resetDeps: [activeProject?.id, segmentRuns.length],
    stickDeps: [feedLayout]
  })

  const assetMap = useMemo(() => {
    const map = new Map<string, AssetRef>()
    for (const a of assets) map.set(a.id, a)
    return map
  }, [assets])

  const getRelativeCoords = (e: MouseEvent<HTMLDivElement>) => {
    const rect = imgRef.current?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
    return { x, y }
  }

  const handleMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    if (!sourceMedia || isVideoSource) return
    const pt = getRelativeCoords(e)
    if (tool === 'box') {
      setDragStart(pt)
      setDragCurrent(pt)
    } else {
      const point: SegmentPointPrompt = {
        x: Math.round(pt.x * 1000) / 1000,
        y: Math.round(pt.y * 1000) / 1000,
        label: tool === 'pos_point' ? 1 : 0
      }
      updateSegmentParams({
        points: [...(segmentParams.points ?? []), point]
      })
    }
  }

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (tool !== 'box' || !dragStart) return
    setDragCurrent(getRelativeCoords(e))
  }

  const handleMouseUp = () => {
    if (tool !== 'box' || !dragStart || !dragCurrent) return
    const x1 = Math.min(dragStart.x, dragCurrent.x)
    const y1 = Math.min(dragStart.y, dragCurrent.y)
    const x2 = Math.max(dragStart.x, dragCurrent.x)
    const y2 = Math.max(dragStart.y, dragCurrent.y)
    if (x2 - x1 > 0.01 && y2 - y1 > 0.01) {
      const box: SegmentBoxPrompt = {
        x1: Math.round(x1 * 1000) / 1000,
        y1: Math.round(y1 * 1000) / 1000,
        x2: Math.round(x2 * 1000) / 1000,
        y2: Math.round(y2 * 1000) / 1000
      }
      updateSegmentParams({
        boxes: [...(segmentParams.boxes ?? []), box]
      })
    }
    setDragStart(null)
    setDragCurrent(null)
  }

  const points = segmentParams.points ?? []
  const boxes = segmentParams.boxes ?? []

  return (
    <div ref={containerRef} className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
      {!activeProject ? (
        <div className="h-full flex flex-col items-center justify-center text-center gap-2">
          <Scan className="w-10 h-10" style={{ color: 'var(--status-streaming)' }} />
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            Segmentation Studio (SAM 3.1)
          </h2>
          <p className="text-xs max-w-md" style={{ color: 'var(--text-muted)' }}>
            Open a project folder and attach an image or video frame to detect, segment, and track
            objects using text, point, or box prompts.
          </p>
        </div>
      ) : (
        <div
          ref={contentRef}
          className={feedLayout === 'list' ? 'max-w-4xl mx-auto space-y-5' : 'space-y-5'}
        >
          {/* Canvas Toolbar */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'pos_point', label: '+ Point', icon: Crosshair, color: 'var(--status-success)' },
                  { id: 'neg_point', label: '- Point', icon: Crosshair, color: 'var(--status-error)' },
                  { id: 'box', label: 'Box', icon: SquareDashedMousePointer, color: 'var(--accent-sky)' }
                ] as const
              ).map((item) => {
                const Icon = item.icon
                const active = tool === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTool(item.id)}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      borderColor: active ? 'var(--accent-border)' : 'var(--border-subtle)',
                      color: active ? item.color : 'var(--text-secondary)'
                    }}
                  >
                    <Icon className="w-3.5 h-3.5" style={{ color: item.color }} />
                    {item.label}
                  </button>
                )
              })}
            </div>

            <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
              {parsedOverlays.length > 0 && !isVideoSource && (
                <button
                  type="button"
                  onClick={() => setShowOverlays((v) => !v)}
                  className="flex items-center gap-1 px-2 py-1 rounded border cursor-pointer font-sans"
                  style={{
                    backgroundColor: showOverlays ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: showOverlays ? 'var(--accent-border)' : 'var(--border-subtle)',
                    color: showOverlays ? 'var(--accent-sky)' : 'var(--text-secondary)'
                  }}
                >
                  {showOverlays ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  {showOverlays ? 'Show Overlays' : 'Hide Overlays'} ({parsedOverlays.length})
                </button>
              )}
              <span style={{ color: 'var(--text-muted)' }}>
                {points.length} pts · {boxes.length} boxes
              </span>
              {(points.length > 0 || boxes.length > 0) && (
                <button
                  type="button"
                  onClick={() => updateSegmentParams({ points: [], boxes: [] })}
                  className="flex items-center gap-1 px-2 py-1 rounded border cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)'
                  }}
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Interactive Image / Video Canvas */}
          {!sourceMedia ? (
            <div
              className="rounded-xl border border-dashed p-12 text-center space-y-2"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)'
              }}
            >
              <Scan className="w-9 h-9 mx-auto" style={{ color: 'var(--text-muted)' }} />
              <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                Attach an image or video from References or Outputs to start segmenting
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Hover any image or video in the left sidebar and click <strong>Use as Input (+)</strong>.
              </p>
            </div>
          ) : isVideoSource ? (
            <div
              className="relative rounded-xl border overflow-hidden"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-strong)'
              }}
            >
              <video
                src={sourceMedia.url}
                controls
                className="w-full max-h-[480px] object-contain block mx-auto bg-black"
              />
              <div
                className="px-3 py-1.5 text-[11px] flex items-center justify-between border-t"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)'
                }}
              >
                <span className="truncate font-mono">{sourceMedia.filename}</span>
                <span>Video tracking (SAM 3.1)</span>
              </div>
            </div>
          ) : (
            <div
              className="relative rounded-xl border overflow-hidden select-none"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-strong)',
                cursor: tool === 'box' ? 'crosshair' : 'cell'
              }}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={() => {
                setDragStart(null)
                setDragCurrent(null)
              }}
            >
              <img
                ref={imgRef}
                src={sourceMedia.url}
                alt={sourceMedia.filename}
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight })
                  }
                }}
                className="w-full max-h-[480px] object-contain block mx-auto"
              />

              {/* SAM 3.1 Segmentation Overlays */}
              {showOverlays && parsedOverlays.length > 0 && (
                <>
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  >
                    {parsedOverlays.map((ov) => (
                      <g key={ov.id}>
                        {ov.polygons.map((poly, pi) => (
                          <polygon
                            key={`${ov.id}-poly-${pi}`}
                            points={poly.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                            fill={ov.color}
                            fillOpacity={0.22}
                            stroke={ov.color}
                            strokeWidth={1.5}
                            vectorEffect="non-scaling-stroke"
                          />
                        ))}
                        {ov.box && (
                          <rect
                            x={ov.box.x1 * 100}
                            y={ov.box.y1 * 100}
                            width={(ov.box.x2 - ov.box.x1) * 100}
                            height={(ov.box.y2 - ov.box.y1) * 100}
                            fill={ov.color}
                            fillOpacity={0.12}
                            stroke={ov.color}
                            strokeWidth={2}
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                        {ov.points.map((pt, pi) => (
                          <circle
                            key={`${ov.id}-pt-${pi}`}
                            cx={pt.x * 100}
                            cy={pt.y * 100}
                            r={1.1}
                            fill={ov.color}
                            stroke="#ffffff"
                            strokeWidth={1.5}
                            vectorEffect="non-scaling-stroke"
                          />
                        ))}
                      </g>
                    ))}
                  </svg>
                  {parsedOverlays.map((ov) => {
                    if (!ov.label && ov.score === undefined) return null
                    const anchor = ov.box
                      ? { x: ov.box.x1, y: ov.box.y1 }
                      : ov.polygons[0]?.[0] ?? ov.points[0]
                    if (!anchor) return null
                    const scoreText =
                      ov.score !== undefined
                        ? ov.score <= 1
                          ? `${Math.round(ov.score * 100)}%`
                          : `${Math.round(ov.score)}%`
                        : null
                    return (
                      <div
                        key={`${ov.id}-pill`}
                        className="absolute pointer-events-none px-1.5 py-0.5 rounded text-[10px] font-semibold leading-tight text-white shadow-sm whitespace-nowrap"
                        style={{
                          left: `${Math.min(anchor.x * 100, 92)}%`,
                          top: `${Math.max(anchor.y * 100 - 4, 0.5)}%`,
                          backgroundColor: ov.color
                        }}
                      >
                        {ov.label ?? ov.id}
                        {scoreText ? ` · ${scoreText}` : ''}
                      </div>
                    )
                  })}
                </>
              )}

              {/* Box Prompt Overlays */}
              {boxes.map((box, i) => (
                <div
                  key={`box-${i}`}
                  className="absolute pointer-events-none border-2 rounded-sm"
                  style={{
                    left: `${box.x1 * 100}%`,
                    top: `${box.y1 * 100}%`,
                    width: `${(box.x2 - box.x1) * 100}%`,
                    height: `${(box.y2 - box.y1) * 100}%`,
                    borderColor: 'var(--accent-sky)',
                    backgroundColor: 'rgba(0, 129, 251, 0.14)'
                  }}
                />
              ))}

              {/* Active Drag Box */}
              {dragStart && dragCurrent && (
                <div
                  className="absolute pointer-events-none border-2 border-dashed"
                  style={{
                    left: `${Math.min(dragStart.x, dragCurrent.x) * 100}%`,
                    top: `${Math.min(dragStart.y, dragCurrent.y) * 100}%`,
                    width: `${Math.abs(dragCurrent.x - dragStart.x) * 100}%`,
                    height: `${Math.abs(dragCurrent.y - dragStart.y) * 100}%`,
                    borderColor: 'var(--accent-sky)',
                    backgroundColor: 'rgba(0, 129, 251, 0.1)'
                  }}
                />
              )}

              {/* Point Prompt Overlays */}
              {points.map((pt, i) => (
                <div
                  key={`pt-${i}`}
                  className="absolute pointer-events-none w-3.5 h-3.5 -ml-1.5 -mt-1.5 rounded-full border-2 border-white shadow"
                  style={{
                    left: `${pt.x * 100}%`,
                    top: `${pt.y * 100}%`,
                    backgroundColor: pt.label === 1 ? 'var(--status-success)' : 'var(--status-error)'
                  }}
                />
              ))}
            </div>
          )}

          {/* Recent Segmentation Outputs */}
          {segmentRuns.length > 0 && (
            <div className="space-y-3">
              <h3
                className="text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-secondary)' }}
              >
                Segmentation Outputs ({segmentRuns.length})
              </h3>
              <div
                className={
                  feedLayout === 'list'
                    ? 'flex flex-col gap-3'
                    : feedLayout === 'mosaic'
                      ? 'columns-1 sm:columns-2 gap-4'
                      : 'grid grid-cols-1 sm:grid-cols-2 gap-4'
                }
              >
              {segmentRuns.map((run) => {
                const outAssets = run.outputAssetIds
                  .map((id) => assetMap.get(id))
                  .filter((a): a is AssetRef => Boolean(a))
                return (
                  <div
                    key={run.id}
                    className={`rounded-xl border p-4 space-y-2.5 ${
                      feedLayout === 'mosaic' ? 'break-inside-avoid mb-4' : ''
                    }`}
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)'
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                        {run.prompt || 'Geometric prompt'}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono tabular-nums" style={{ color: 'var(--status-success)' }}>
                          {run.costUsd !== undefined ? `$${run.costUsd.toFixed(4)}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleRunExpanded(run.id)}
                          className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium cursor-pointer"
                          style={{
                            color: expandedRunIds.has(run.id)
                              ? 'var(--accent-sky)'
                              : 'var(--text-secondary)',
                            backgroundColor: expandedRunIds.has(run.id)
                              ? 'var(--accent-soft)'
                              : 'transparent'
                          }}
                        >
                          <span>Details</span>
                          {expandedRunIds.has(run.id) ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>
                    {expandedRunIds.has(run.id) && (
                      <PromptRecoveryBlock {...resolveGenerationPrompts(outAssets[0], run)} compact />
                    )}
                    {expandedRunIds.has(run.id) && run.outputText && (
                      <pre
                        className="text-[11px] font-mono p-2.5 rounded-lg border max-h-48 overflow-auto whitespace-pre-wrap"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)'
                        }}
                      >
                        {run.outputText}
                      </pre>
                    )}
                    {expandedRunIds.has(run.id) && outAssets.length > 0 && (
                      <div className="flex items-center gap-2 flex-wrap">
                        {outAssets.map((out) => (
                          <div key={out.id} className="flex items-center gap-1.5">
                            {renamingId === out.id ? (
                              <input
                                type="text"
                                autoFocus
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    commitRename(out)
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault()
                                    commitRename(out, true)
                                  }
                                }}
                                onBlur={() => commitRename(out)}
                                className="w-40 text-xs font-mono px-1.5 py-0.5 rounded border outline-none"
                                style={{
                                  backgroundColor: 'var(--bg-input)',
                                  borderColor: 'var(--accent-border)',
                                  color: 'var(--text-primary)'
                                }}
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => attachInput(out)}
                                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--accent-soft)',
                                  borderColor: 'var(--accent-border)',
                                  color: 'var(--accent-sky)'
                                }}
                              >
                                <Plus className="w-3 h-3" />
                                Use {out.filename}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                renameHandledRef.current = false
                                setRenamingId(out.id)
                                setRenameDraft(out.filename)
                              }}
                              className="p-1 rounded border cursor-pointer"
                              title="Rename file"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)'
                              }}
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void promoteOutputToReference(out.id)}
                              className="p-1 rounded border cursor-pointer"
                              title="Save to References"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)'
                              }}
                            >
                              <Save className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
