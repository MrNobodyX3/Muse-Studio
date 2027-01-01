import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent
} from 'react'
import type { AssetRef } from '@shared/types'
import { parsePromptVideoTokens } from '@shared/videoReferenceTags'
import {
  getCachedVideoThumbnail,
  requestVideoThumbnail
} from '../../utils/videoThumbnailCache'

export interface PromptTokenEditorHandle {
  focus: () => void
  getSelectionRange: () => { start: number; end: number }
  setSelectionRange: (start: number, end?: number) => void
  scrollIntoView: (options?: ScrollIntoViewOptions) => void
}

export interface PromptTokenEditorProps {
  value: string
  tagToAsset: ReadonlyMap<string, AssetRef>
  placeholder?: string
  disabled?: boolean
  className?: string
  onChange: (nextValue: string, cursor: number) => void
  onCursorChange?: (cursor: number) => void
  onRemoveReference: (assetId: string) => void
  onSelectAsset?: (assetId: string) => void
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void
  onFocus?: () => void
  onBlur?: () => void
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function createSvgElement(
  tag: string,
  attrs: Record<string, string>
): SVGElement {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, val)
  }
  return el
}

function createModalityBadgeIcon(modality: AssetRef['modality']): HTMLSpanElement {
  const wrapper = document.createElement('span')
  wrapper.className = 'prompt-ref-pill__icon'
  const svg = createSvgElement('svg', {
    viewBox: '0 0 24 24',
    width: '12',
    height: '12',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round'
  })

  if (modality === 'audio') {
    svg.style.color = 'var(--status-warning)'
    svg.appendChild(createSvgElement('path', { d: 'M9 18V5l12-2v13' }))
    svg.appendChild(createSvgElement('circle', { cx: '6', cy: '18', r: '3' }))
    svg.appendChild(createSvgElement('circle', { cx: '18', cy: '16', r: '3' }))
  } else if (modality === 'video') {
    svg.style.color = 'var(--status-streaming)'
    svg.appendChild(createSvgElement('rect', { x: '2', y: '6', width: '14', height: '12', rx: '2' }))
    svg.appendChild(createSvgElement('path', { d: 'm22 8-6 4 6 4V8Z' }))
  } else {
    svg.style.color = 'var(--text-secondary)'
    svg.appendChild(createSvgElement('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z' }))
    svg.appendChild(createSvgElement('path', { d: 'M14 2v6h6' }))
  }

  wrapper.appendChild(svg)
  return wrapper
}

function buildPillElement(tag: string, asset: AssetRef): HTMLSpanElement {
  const pill = document.createElement('span')
  pill.className = 'prompt-ref-pill'
  pill.setAttribute('contenteditable', 'false')
  pill.setAttribute('data-ref-tag', tag)
  pill.setAttribute('data-asset-id', asset.id)
  pill.title = `${tag} · ${asset.filename}`

  if (asset.modality === 'image') {
    const img = document.createElement('img')
    img.src = asset.url
    img.alt = ''
    img.draggable = false
    img.className = 'prompt-ref-pill__thumb'
    pill.appendChild(img)
  } else if (asset.modality === 'video') {
    const cacheKey = asset.sha256 || asset.url
    const cached = getCachedVideoThumbnail(cacheKey)
    if (typeof cached === 'string' && cached.length > 0) {
      const img = document.createElement('img')
      img.src = cached
      img.alt = ''
      img.draggable = false
      img.className = 'prompt-ref-pill__thumb prompt-ref-pill__thumb--video'
      pill.appendChild(img)
    } else {
      const video = document.createElement('video')
      video.src = `${asset.url}#t=0.1`
      video.muted = true
      video.playsInline = true
      video.preload = 'metadata'
      video.className = 'prompt-ref-pill__thumb prompt-ref-pill__thumb--video'
      video.addEventListener(
        'error',
        () => {
          if (video.isConnected) {
            video.replaceWith(createModalityBadgeIcon('video'))
          }
        },
        { once: true }
      )
      pill.appendChild(video)
      void requestVideoThumbnail(asset.url, cacheKey).then((dataUrl) => {
        if (dataUrl && video.isConnected) {
          const img = document.createElement('img')
          img.src = dataUrl
          img.alt = ''
          img.draggable = false
          img.className = 'prompt-ref-pill__thumb prompt-ref-pill__thumb--video'
          video.pause()
          video.removeAttribute('src')
          video.load()
          video.replaceWith(img)
        }
      })
    }
  } else {
    pill.appendChild(createModalityBadgeIcon(asset.modality))
  }

  const name = document.createElement('span')
  name.className = 'prompt-ref-pill__name'
  name.textContent = asset.filename
  pill.appendChild(name)

  const tagBadge = document.createElement('span')
  tagBadge.className = 'prompt-ref-pill__tag'
  tagBadge.textContent = tag.replace(/^@/, '')
  pill.appendChild(tagBadge)

  const removeBtn = document.createElement('button')
  removeBtn.type = 'button'
  removeBtn.className = 'prompt-ref-pill__remove'
  removeBtn.setAttribute('data-remove-asset-id', asset.id)
  removeBtn.setAttribute('aria-label', `Remove reference ${asset.filename}`)
  removeBtn.title = 'Remove reference'

  const closeSvg = createSvgElement('svg', {
    viewBox: '0 0 24 24',
    width: '12',
    height: '12',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2.25',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round'
  })
  closeSvg.appendChild(createSvgElement('path', { d: 'M18 6 6 18' }))
  closeSvg.appendChild(createSvgElement('path', { d: 'm6 6 12 12' }))
  removeBtn.appendChild(closeSvg)
  pill.appendChild(removeBtn)

  return pill
}

function serializeEditorDom(root: HTMLElement): string {
  let out = ''
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent ?? ''
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    const tag = el.getAttribute('data-ref-tag')
    if (tag) {
      out += tag
      return
    }
    if (el.tagName === 'BR') {
      if (el.getAttribute('data-sentinel') === 'true') return
      out += '\n'
      return
    }
    if (el.tagName === 'DIV' || el.tagName === 'P') {
      if (out.length > 0 && !out.endsWith('\n')) out += '\n'
    }
    for (const child of Array.from(el.childNodes)) {
      visit(child)
    }
  }
  for (const child of Array.from(root.childNodes)) {
    visit(child)
  }
  return out
}

function getDomPillTags(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll('[data-ref-tag]')).map(
    (el) => el.getAttribute('data-ref-tag') ?? ''
  )
}

function getFlatOffsetFromPoint(root: HTMLElement, targetNode: Node, targetOffset: number): number {
  let offset = 0
  let lastChar = ''
  let found = false

  const emitCount = (count: number, trailing: string) => {
    if (count > 0) {
      offset += count
      lastChar = trailing
    }
  }

  const walk = (node: Node) => {
    if (found) return
    if (node === targetNode) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent ?? ''
        const slice = text.slice(0, targetOffset)
        emitCount(slice.length, slice.length > 0 ? slice[slice.length - 1] : lastChar)
        found = true
        return
      }
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement
        const refTag = el.getAttribute('data-ref-tag')
        if (refTag) {
          if (targetOffset > 0) {
            emitCount(refTag.length, refTag[refTag.length - 1])
          }
          found = true
          return
        }
        if (el !== root && (el.tagName === 'DIV' || el.tagName === 'P')) {
          if (offset > 0 && lastChar !== '\n') {
            emitCount(1, '\n')
          }
        }
        const children = Array.from(el.childNodes)
        for (let i = 0; i < Math.min(targetOffset, children.length); i += 1) {
          walk(children[i])
          if (found) return
        }
        found = true
        return
      }
    }

    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? ''
      emitCount(text.length, text.length > 0 ? text[text.length - 1] : lastChar)
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    const refTag = el.getAttribute('data-ref-tag')
    if (refTag) {
      emitCount(refTag.length, refTag[refTag.length - 1])
      if (el.contains(targetNode)) {
        found = true
      }
      return
    }
    if (el.tagName === 'BR') {
      if (el.getAttribute('data-sentinel') !== 'true') {
        emitCount(1, '\n')
      }
      return
    }
    if (el !== root && (el.tagName === 'DIV' || el.tagName === 'P')) {
      if (offset > 0 && lastChar !== '\n') {
        emitCount(1, '\n')
      }
    }
    for (const child of Array.from(el.childNodes)) {
      walk(child)
      if (found) return
    }
  }

  walk(root)
  return offset
}

function getCaretRange(root: HTMLElement): { start: number; end: number } {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) {
    const len = serializeEditorDom(root).length
    return { start: len, end: len }
  }
  const range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
    const len = serializeEditorDom(root).length
    return { start: len, end: len }
  }
  const a = getFlatOffsetFromPoint(root, range.startContainer, range.startOffset)
  const b = getFlatOffsetFromPoint(root, range.endContainer, range.endOffset)
  return a <= b ? { start: a, end: b } : { start: b, end: a }
}

function resolvePointFromFlatOffset(
  root: HTMLElement,
  flatOffset: number
): { node: Node; offset: number } {
  let remaining = Math.max(0, flatOffset)
  const children = Array.from(root.childNodes)

  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    if (child.nodeType === Node.TEXT_NODE) {
      const len = (child.textContent ?? '').length
      if (remaining <= len) {
        return { node: child, offset: remaining }
      }
      remaining -= len
      continue
    }
    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as HTMLElement
      const refTag = el.getAttribute('data-ref-tag')
      if (refTag) {
        if (remaining === 0) return { node: root, offset: i }
        if (remaining <= refTag.length) return { node: root, offset: i + 1 }
        remaining -= refTag.length
        continue
      }
      if (el.tagName === 'BR') {
        if (el.getAttribute('data-sentinel') === 'true') {
          return { node: root, offset: i }
        }
        if (remaining === 0) return { node: root, offset: i }
        remaining -= 1
        continue
      }
    }
  }

  return { node: root, offset: children.length }
}

function setCaretRange(root: HTMLElement, start: number, end: number = start): void {
  const selection = window.getSelection()
  if (!selection) return
  const from = resolvePointFromFlatOffset(root, Math.min(start, end))
  const to = resolvePointFromFlatOffset(root, Math.max(start, end))
  const range = document.createRange()
  range.setStart(from.node, from.offset)
  range.setEnd(to.node, to.offset)
  selection.removeAllRanges()
  selection.addRange(range)
}

export const PromptTokenEditor = forwardRef<PromptTokenEditorHandle, PromptTokenEditorProps>(
  function PromptTokenEditor(
    {
      value,
      tagToAsset,
      placeholder,
      disabled = false,
      className = '',
      onChange,
      onCursorChange,
      onRemoveReference,
      onSelectAsset,
      onKeyDown,
      onFocus,
      onBlur
    },
    ref
  ) {
    const editorRef = useRef<HTMLDivElement | null>(null)
    const isComposingRef = useRef(false)
    const lastRenderedSignatureRef = useRef<string | null>(null)
    const lastPillSignatureRef = useRef<string | null>(null)
    const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null)

    const pillSignature = useMemo(() => {
      const parts: string[] = []
      tagToAsset.forEach((asset, tag) => {
        parts.push(`${tag}|${asset.id}|${asset.filename}|${asset.url}|${asset.modality}`)
      })
      parts.sort()
      return parts.join(';;')
    }, [tagToAsset])

    const renderKey = `${value}\u0000${pillSignature}`

    const syncDomFromValue = () => {
      const root = editorRef.current
      if (!root) return

      const wasFocused = document.activeElement === root
      const preservedRange =
        pendingSelectionRef.current ?? (wasFocused ? getCaretRange(root) : null)
      pendingSelectionRef.current = null

      const tokens = parsePromptVideoTokens(value, tagToAsset)
      const fragment = document.createDocumentFragment()

      for (const token of tokens) {
        if (token.type === 'reference') {
          fragment.appendChild(buildPillElement(token.tag, token.asset))
        } else {
          const lines = token.text.split('\n')
          lines.forEach((line, idx) => {
            if (idx > 0) fragment.appendChild(document.createElement('br'))
            if (line.length > 0) {
              fragment.appendChild(document.createTextNode(line))
            }
          })
        }
      }

      if (value.endsWith('\n')) {
        const sentinel = document.createElement('br')
        sentinel.setAttribute('data-sentinel', 'true')
        fragment.appendChild(sentinel)
      }

      root.replaceChildren(fragment)
      lastRenderedSignatureRef.current = renderKey
      lastPillSignatureRef.current = pillSignature

      if (wasFocused && preservedRange) {
        const clampedStart = Math.min(preservedRange.start, value.length)
        const clampedEnd = Math.min(preservedRange.end, value.length)
        setCaretRange(root, clampedStart, clampedEnd)
      }
    }

    useLayoutEffect(() => {
      if (isComposingRef.current) return
      if (lastRenderedSignatureRef.current === renderKey) return

      const root = editorRef.current
      if (root && lastPillSignatureRef.current === pillSignature) {
        const currentSerialized = serializeEditorDom(root)
        if (currentSerialized === value) {
          const domTags = getDomPillTags(root)
          const expectedTags = parsePromptVideoTokens(value, tagToAsset)
            .filter((t): t is Extract<typeof t, { type: 'reference' }> => t.type === 'reference')
            .map((t) => t.tag)
          const tagsMatch =
            domTags.length === expectedTags.length &&
            domTags.every((t, idx) => t === expectedTags[idx])
          if (tagsMatch) {
            lastRenderedSignatureRef.current = renderKey
            return
          }
        }
      }

      syncDomFromValue()
    })

    useImperativeHandle(ref, () => ({
      focus: () => {
        editorRef.current?.focus()
      },
      getSelectionRange: () => {
        const root = editorRef.current
        if (!root) return { start: value.length, end: value.length }
        return getCaretRange(root)
      },
      setSelectionRange: (start: number, end: number = start) => {
        pendingSelectionRef.current = { start, end }
        const root = editorRef.current
        if (root && document.activeElement === root) {
          setCaretRange(root, start, end)
        }
      },
      scrollIntoView: (options?: ScrollIntoViewOptions) => {
        editorRef.current?.scrollIntoView(options)
      }
    }))

    const replaceRange = (start: number, end: number, replacement: string) => {
      const nextValue = value.slice(0, start) + replacement + value.slice(end)
      const nextCursor = start + replacement.length
      pendingSelectionRef.current = { start: nextCursor, end: nextCursor }
      onChange(nextValue, nextCursor)
    }

    const handleInput = () => {
      if (isComposingRef.current) return
      const root = editorRef.current
      if (!root) return
      const nextValue = serializeEditorDom(root)
      const caret = getCaretRange(root)
      pendingSelectionRef.current = caret
      onChange(nextValue, caret.end)
    }

    const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
      onKeyDown?.(e)
      if (e.defaultPrevented) return

      const root = editorRef.current
      if (!root || disabled) return

      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        const { start, end } = getCaretRange(root)
        replaceRange(start, end, '\n')
        return
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        const { start, end } = getCaretRange(root)
        if (start === end) {
          const tokens = parsePromptVideoTokens(value, tagToAsset)
          const target =
            e.key === 'Backspace'
              ? tokens.find((t) => t.type === 'reference' && t.end === start)
              : tokens.find((t) => t.type === 'reference' && t.start === start)
          if (target) {
            e.preventDefault()
            replaceRange(target.start, target.end, '')
          }
        }
      }
    }

    const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
      const root = editorRef.current
      if (!root || disabled) return
      e.preventDefault()
      const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
      const { start, end } = getCaretRange(root)
      replaceRange(start, end, text)
    }

    const handleCopy = (e: ClipboardEvent<HTMLDivElement>) => {
      const root = editorRef.current
      if (!root) return
      const { start, end } = getCaretRange(root)
      if (start === end) return
      e.preventDefault()
      e.clipboardData.setData('text/plain', value.slice(start, end))
    }

    const handleCut = (e: ClipboardEvent<HTMLDivElement>) => {
      const root = editorRef.current
      if (!root || disabled) return
      const { start, end } = getCaretRange(root)
      if (start === end) return
      e.preventDefault()
      e.clipboardData.setData('text/plain', value.slice(start, end))
      replaceRange(start, end, '')
    }

    const handleMouseDown = (e: MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('[data-remove-asset-id]')) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    const handleClick = (e: MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null
      const removeEl = target?.closest('[data-remove-asset-id]') as HTMLElement | null
      if (removeEl) {
        e.preventDefault()
        e.stopPropagation()
        const assetId = removeEl.getAttribute('data-remove-asset-id')
        if (assetId) onRemoveReference(assetId)
        return
      }

      const pillEl = target?.closest('[data-ref-tag]') as HTMLElement | null
      if (pillEl) {
        const assetId = pillEl.getAttribute('data-asset-id')
        if (assetId) onSelectAsset?.(assetId)
        return
      }

      const root = editorRef.current
      if (root && onCursorChange) {
        onCursorChange(getCaretRange(root).end)
      }
    }

    return (
      <div className="relative w-full">
        {value.length === 0 && placeholder && (
          <div
            className="pointer-events-none absolute inset-0 px-3.5 pt-2.5 pb-1.5 text-sm leading-[1.6] select-none truncate"
            style={{ color: 'var(--text-muted)' }}
            aria-hidden="true"
          >
            {placeholder}
          </div>
        )}
        <div
          ref={editorRef}
          contentEditable={!disabled}
          role="textbox"
          aria-multiline="true"
          aria-disabled={disabled}
          suppressContentEditableWarning
          spellCheck={true}
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onKeyUp={(e) => {
            if (
              e.key === 'ArrowUp' ||
              e.key === 'ArrowDown' ||
              e.key === 'Enter' ||
              e.key === 'Tab' ||
              e.key === 'Escape'
            ) {
              return
            }
            const root = editorRef.current
            if (root && onCursorChange) onCursorChange(getCaretRange(root).end)
          }}
          onPaste={handlePaste}
          onCopy={handleCopy}
          onCut={handleCut}
          onMouseDown={handleMouseDown}
          onClick={handleClick}
          onCompositionStart={() => {
            isComposingRef.current = true
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false
            handleInput()
          }}
          onFocus={onFocus}
          onBlur={onBlur}
          className={`prompt-token-editor w-full bg-transparent px-3.5 pt-2.5 pb-1.5 text-sm outline-none ${
            disabled ? 'opacity-60 cursor-not-allowed' : ''
          } ${className}`}
          style={{ color: 'var(--text-primary)' }}
        />
      </div>
    )
  }
)
