import { useMemo, useSyncExternalStore } from 'react'
import { useRootContext } from 'nitro-ui-renderer'

/** The current screen's content size in points. Updates on rotation and window resizes. */
export function useScreenSize(): { width: number; height: number } {
  const controller = useRootContext()
  const store = useMemo(() => {
    const view = controller.view
    const initial = view.getFrame()
    let snapshot = { width: initial.width, height: initial.height }
    return {
      getSnapshot: () => {
        const frame = view.getFrame()
        if (frame.width !== snapshot.width || frame.height !== snapshot.height) snapshot = { width: frame.width, height: frame.height }
        return snapshot
      },
      subscribe: (onChange: () => void) => controller.addOnSizeChangedListener(onChange).remove,
    }
  }, [controller])
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}
