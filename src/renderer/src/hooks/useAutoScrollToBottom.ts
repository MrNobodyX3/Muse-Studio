import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface UseAutoScrollOptions {
  /** Dependencies that force-pin and jump to the bottom (mount, project/chat switch, new item, new active job). */
  resetDeps: readonly unknown[]
  /** Dependencies that keep the scroll at the bottom while pinned (streaming text, layout toggle). */
  stickDeps?: readonly unknown[]
  /** Distance from bottom (px) still considered pinned to bottom. Defaults to 64. */
  thresholdPx?: number
}

export function useAutoScrollToBottom({
  resetDeps,
  stickDeps = [],
  thresholdPx = 64
}: UseAutoScrollOptions) {
  const [containerNode, setContainerNode] = useState<HTMLElement | null>(null)
  const [contentNode, setContentNode] = useState<HTMLElement | null>(null)
  const pinnedRef = useRef(true)

  const containerRef = useCallback((node: HTMLElement | null) => {
    setContainerNode(node)
  }, [])

  const contentRef = useCallback((node: HTMLElement | null) => {
    setContentNode(node)
  }, [])

  const scrollToBottom = useCallback(
    (force = false) => {
      if (!containerNode) return
      if (force) pinnedRef.current = true
      if (pinnedRef.current) {
        containerNode.scrollTop = containerNode.scrollHeight
      }
    },
    [containerNode]
  )

  useEffect(() => {
    if (!containerNode) return
    const handleScroll = () => {
      const distanceFromBottom =
        containerNode.scrollHeight - containerNode.scrollTop - containerNode.clientHeight
      pinnedRef.current = distanceFromBottom <= thresholdPx
    }
    containerNode.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      containerNode.removeEventListener('scroll', handleScroll)
    }
  }, [containerNode, thresholdPx])

  useEffect(() => {
    if (!containerNode || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (pinnedRef.current) {
        containerNode.scrollTop = containerNode.scrollHeight
      }
    })
    observer.observe(containerNode)
    if (contentNode) {
      observer.observe(contentNode)
    }
    return () => {
      observer.disconnect()
    }
  }, [containerNode, contentNode, scrollToBottom])

  useLayoutEffect(() => {
    scrollToBottom(true)
    const rafId = requestAnimationFrame(() => scrollToBottom(true))
    return () => cancelAnimationFrame(rafId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerNode, scrollToBottom, ...resetDeps])

  useLayoutEffect(() => {
    if (pinnedRef.current) {
      scrollToBottom(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerNode, scrollToBottom, ...stickDeps])

  return { containerRef, contentRef, scrollToBottom }
}
