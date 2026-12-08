import { useEffect, useState } from 'react'
import { Image, View } from 'nitro-ui-renderer'
import { ImageFactory } from 'nitro-ui-renderer/hybrids'
import { fileExists, resolveStoredPath, shareFile } from '../platform/files'
import { space, usePalette } from '../theme'
import { Icon, Pressable, Surface, Txt } from '../ui/primitives'

type LoadedImage = Awaited<ReturnType<typeof ImageFactory.loadFromFileAsync>>

/** Loads a JPEG from the app sandbox. Undefined while loading; null when the file is gone. */
export function useFileImage(path: string | null | undefined): LoadedImage | null | undefined {
  const [image, setImage] = useState<LoadedImage | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    setImage(undefined)
    if (path === null || path === undefined || !fileExists(path)) {
      setImage(null)
      return
    }
    ImageFactory.loadFromFileAsync(path)
      .then((loaded) => live && setImage(loaded))
      .catch(() => live && setImage(null))
    return () => {
      live = false
    }
  }, [path])
  return image
}

/** The bill attached to a transaction, shown whole. Tapping opens the share sheet to view or save it. */
export function ReceiptImage({ path: stored, height = 240 }: { path: string; height?: number }) {
  const palette = usePalette()
  const path = resolveStoredPath(stored)
  const image = useFileImage(path)
  if (image === null) {
    return (
      <Surface tone="sunken" layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Icon name="circle-alert" size={18} color={palette.textTertiary} />
        <Txt variant="footnote" tone="secondary" layout={{ flex: 1 }}>
          The attached bill image is no longer on this device.
        </Txt>
      </Surface>
    )
  }
  return (
    <Pressable onPress={() => void shareFile(path, 'image/jpeg', 'Bill')} pressedScale={0.98} layout={{ height }} style={{ background: palette.surfaceSunken, cornerRadius: 20, cornerCurve: 'continuous' }}>
      {image !== undefined && <Image image={image} resizeMode="contain" layout={{ flex: 1, margin: space.sm }} />}
      <View layout={{ position: 'absolute', right: space.md, bottom: space.md, flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.sm, paddingVertical: space.xs }} style={{ background: palette.surface, cornerRadius: 10 }}>
        <Icon name="upload" size={13} color={palette.textSecondary} />
        <Txt variant="caption" tone="secondary">
          Share or save
        </Txt>
      </View>
    </Pressable>
  )
}
