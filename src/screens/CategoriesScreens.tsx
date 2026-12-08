import { useMemo, useState } from 'react'
import { Field, FormScreen, HuePicker, IconPicker, TextField } from '../components/Form'
import { DetailScreen } from '../components/Screen'
import { query, useTablesVersion } from '../data/db'
import { createCategory, deleteCategory, getCategory, listCategories, updateCategory } from '../data/entities'
import { forgetCategoryRule, listCategoryRules } from '../data/transactions'
import type { CategoryKind } from '../domain/types'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { space, usePalette, type CategoryHue } from '../theme'
import type { IconName } from '../ui/icons'
import { Badge, Button, EmptyState, HueIcon, Icon, IconButton, Pressable, Row, Segmented, Stack, Surface, Txt } from '../ui/primitives'
import { Sheet } from '../ui/Sheet'
import { showToast } from '../ui/Toast'

export function CategoriesScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const [kind, setKind] = useState<CategoryKind>('expense')
  const version = useTablesVersion(['categories', 'transactions'])
  const data = useMemo(() => {
    const counts = new Map(query<{ id: string; count: number }>('SELECT category_id AS id, COUNT(*) AS count FROM transaction_lines WHERE category_id IS NOT NULL GROUP BY category_id').map((row) => [row.id, row.count]))
    return { categories: listCategories(), counts }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version])
  const visible = data.categories.filter((category) => category.kind === kind)

  return (
    <DetailScreen>
      <Segmented
        value={kind}
        onChange={setKind}
        options={[
          { value: 'expense', label: 'Expenses' },
          { value: 'income', label: 'Income' },
        ]}
      />
      <Surface padding={0} layout={{ overflow: 'hidden' }}>
        {visible.map((category) => (
          <Pressable key={category.id} onPress={() => navigation.navigate('CategoryEdit', { id: category.id })} pressedScale={0.99} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md }}>
            <HueIcon icon={category.icon} hue={category.hue} size={36} />
            <Txt variant="bodyMedium" lines={1} layout={{ flex: 1 }}>
              {category.name}
            </Txt>
            {!category.isSystem && <Badge label="Custom" tone="neutral" />}
            <Txt variant="caption" tone="tertiary" tabular lines={1}>
              {String(data.counts.get(category.id) ?? 0)}
            </Txt>
            <Icon name="chevron-right" size={14} color={palette.textTertiary} />
          </Pressable>
        ))}
      </Surface>
      <Button title={`New ${kind} category`} icon="plus" variant="secondary" onPress={() => navigation.navigate('CategoryEdit', { kind })} />
      <Button title="Learned rules" icon="sparkles" variant="ghost" onPress={() => navigation.navigate('Rules')} />
    </DetailScreen>
  )
}

export function CategoryEditScreen() {
  const navigation = useAppNavigation()
  const params = useParams('CategoryEdit')
  const existing = useMemo(() => (params?.id === undefined ? undefined : getCategory(params.id)), [params?.id])
  const kind = existing?.kind ?? params?.kind ?? 'expense'
  const [name, setName] = useState(existing?.name ?? '')
  const [icon, setIcon] = useState<IconName>(existing?.icon ?? 'tag')
  const [hue, setHue] = useState<CategoryHue>(existing?.hue ?? 'iris')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const save = () => {
    if (name.trim().length === 0) return setError('Name the category.')
    const clash = listCategories().find((category) => category.kind === kind && category.id !== existing?.id && category.name.toLowerCase() === name.trim().toLowerCase())
    if (clash !== undefined) return setError(`${clash.name} already exists.`)
    if (existing === undefined) createCategory({ name, icon, hue, kind })
    else updateCategory(existing.id, { name, icon, hue })
    haptic.success()
    navigation.goBack()
  }

  return (
    <FormScreen
      title={existing === undefined ? 'New category' : 'Edit category'}
      onClose={() => navigation.goBack()}
      onSave={save}
      overlays={
        <Sheet visible={confirmDelete} title={`Delete ${existing?.name ?? 'category'}?`} onClose={() => setConfirmDelete(false)} height={220}>
          <Stack gap={space.lg}>
            <Txt variant="callout" tone="secondary">
              Transactions in this category become uncategorized, and budgets for it are removed.
            </Txt>
            <Row gap={space.sm}>
              <Button title="Cancel" variant="secondary" fill onPress={() => setConfirmDelete(false)} />
              <Button
                title="Delete"
                variant="destructive"
                fill
                onPress={() => {
                  if (existing !== undefined) deleteCategory(existing.id)
                  showToast({ message: 'Category deleted', icon: 'trash-2' })
                  navigation.goBack()
                }}
              />
            </Row>
          </Stack>
        </Sheet>
      }
    >
      <Row layout={{ justifyContent: 'center', paddingVertical: space.sm }}>
        <HueIcon icon={icon} hue={hue} size={64} />
      </Row>
      <Field label="Name">
        <TextField value={name} placeholder="Pet care, Side project…" onChange={setName} />
      </Field>
      <Field label="Colour">
        <HuePicker value={hue} onChange={setHue} />
      </Field>
      <Field label="Icon">
        <IconPicker value={icon} hue={hue} onChange={setIcon} />
      </Field>
      {error !== undefined && (
        <Txt variant="footnote" tone="negative">
          {error}
        </Txt>
      )}
      {existing !== undefined &&
        (existing.isSystem ? (
          <Txt variant="caption" tone="tertiary" align="center">
            Built-in categories can be renamed and restyled but not deleted.
          </Txt>
        ) : (
          <Button title="Delete category" variant="ghost" icon="trash-2" onPress={() => setConfirmDelete(true)} />
        ))}
    </FormScreen>
  )
}

export function RulesScreen() {
  const palette = usePalette()
  const version = useTablesVersion(['rules', 'categories'])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rules = useMemo(() => listCategoryRules(), [version])
  return (
    <DetailScreen>
      <Surface tone="sunken" padding={space.lg}>
        <Txt variant="footnote" tone="secondary">
          When you change a transaction's category, Daybook remembers the merchant and uses that category next time. Rules live only on this device.
        </Txt>
      </Surface>
      {rules.length === 0 ? (
        <EmptyState icon="sparkles" title="No learned rules yet" message="Recategorize a transaction and the merchant shows up here." />
      ) : (
        <Surface padding={0} layout={{ overflow: 'hidden' }}>
          {rules.map((rule) => {
            const category = getCategory(rule.categoryId)
            return (
              <Row key={rule.merchantKey} layout={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
                <HueIcon icon={category?.icon ?? 'tag'} hue={category?.hue ?? 'slate'} size={32} />
                <Stack gap={2} layout={{ flex: 1 }}>
                  <Txt variant="bodyMedium" lines={1}>
                    {rule.merchantKey}
                  </Txt>
                  <Txt variant="caption" tone="tertiary" lines={1}>
                    {`→ ${category?.name ?? 'Deleted category'} · used ${rule.hits} ${rule.hits === 1 ? 'time' : 'times'}`}
                  </Txt>
                </Stack>
                <IconButton
                  name="x"
                  size={30}
                  tone="plain"
                  color={palette.textTertiary}
                  onPress={() => {
                    forgetCategoryRule(rule.merchantKey)
                    showToast({ message: 'Rule forgotten', icon: 'rotate-ccw' })
                  }}
                />
              </Row>
            )
          })}
        </Surface>
      )}
    </DetailScreen>
  )
}
