import { useEffect, useState, type ReactNode } from 'react'
import { createListDataSource, List, View, type ListDataSource, type ListRenderers } from 'nitro-ui-renderer'
import type { LayoutStyleProps } from '../ui/types'

export interface StripItem {
  key: string
  /** Changes whenever the rendered cell should change (label, selection). Cells with an equal signature are kept. */
  signature: string
  render: () => ReactNode
}

type Rows = { cell: { render: () => ReactNode; signature: string; gap: number } }

const renderers: ListRenderers<Rows> = {
  cell: ({ item }) => <View layout={{ flex: 1, justifyContent: 'center', paddingRight: item.data.gap }}>{item.data.render()}</View>,
}

function rowsFor(items: StripItem[], gap: number) {
  return items.map((item, index) => ({ type: 'cell' as const, key: item.key, data: { render: item.render, signature: item.signature, gap: index === items.length - 1 ? 0 : gap } }))
}

/**
 * A sideways-scrolling row of chips or cards. NitroUI's ScrollView sizes auto-width content to the
 * viewport, so wide rows never scroll; a horizontal List measures each cell's width instead.
 */
export function HorizontalStrip({ items, height, gap, inset = 0, layout }: { items: StripItem[]; height: number; gap: number; inset?: number; layout?: LayoutStyleProps }) {
  const [source] = useState<ListDataSource<Rows>>(() => {
    const created = createListDataSource<Rows>({ isContentEqualByType: { cell: (a, b) => a.data.signature === b.data.signature && a.data.gap === b.data.gap } })
    created.replaceData(rowsFor(items, gap))
    return created
  })
  const signature = items.map((item) => `${item.key}:${item.signature}`).join('|')
  useEffect(() => {
    source.replaceData(rowsFor(items, gap))
    // `signature` captures every change that matters to the cells.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, signature, gap])
  return <List horizontal dataSource={source} renderers={renderers} showsHorizontalScrollIndicator={false} contentPadding={{ left: inset, right: inset }} layout={{ flex: 0, height, ...layout }} />
}
