import { useEffect, useState, type ComponentType } from 'react'
import { Platform } from 'nitro-ui-core'
import { createBottomTabNavigator, createStackNavigator, NavigationContainer, type StackNavigationOptions } from 'nitro-ui-navigation'
import { View } from 'nitro-ui-renderer'
import { bootstrap, type BootResult } from './app/bootstrap'
import { LockScreen } from './components/LockScreen'
import { useAppLocked } from './services/appLock'
import { icons } from './ui/icons'
import type { RootParamList, TabParamList } from './navigation/types'
import { routes } from './navigation/routes'
import { HomeScreen } from './screens/HomeScreen'
import { TransactionsScreen } from './screens/TransactionsScreen'
import { InsightsScreen } from './screens/InsightsScreen'
import { AssistantScreen } from './screens/AssistantScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { ThemeProvider, space, usePalette } from './theme'
import { Button, EmptyState, Txt } from './ui/primitives'

const Stack = createStackNavigator<RootParamList>()
const Tab = createBottomTabNavigator<TabParamList>()

function Tabs() {
  return (
    <Tab.Navigator>
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Home', tabBarIcon: Platform.select({ ios: { sfSymbol: 'house.fill' }, android: icons.house }) }} />
      <Tab.Screen name="Transactions" component={TransactionsScreen} options={{ title: 'Activity', tabBarIcon: Platform.select({ ios: { sfSymbol: 'list.bullet.rectangle.portrait' }, android: icons.list }) }} />
      <Tab.Screen name="Insights" component={InsightsScreen} options={{ title: 'Insights', tabBarIcon: Platform.select({ ios: { sfSymbol: 'chart.pie.fill' }, android: icons['chart-pie'] }) }} />
      <Tab.Screen name="Assistant" component={AssistantScreen} options={{ title: 'Assistant', tabBarIcon: Platform.select({ ios: { sfSymbol: 'sparkles' }, android: icons.sparkles }) }} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings', tabBarIcon: Platform.select({ ios: { sfSymbol: 'gearshape.fill' }, android: icons.settings }) }} />
    </Tab.Navigator>
  )
}

function Root() {
  const palette = usePalette()
  const card: StackNavigationOptions = { headerTintColor: palette.accent }
  return (
    <NavigationContainer>
      <Stack.Navigator>
        <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false, title: 'Daybook' }} />
        {routes.map((route) => (
          <Stack.Screen
            key={route.name}
            name={route.name}
            component={route.component as ComponentType<object>}
            options={route.modal ? { presentation: 'modal', headerShown: false, title: route.title, sheetGrabberVisible: true, sheetAllowedDetents: route.detents, sheetInitialDetentIndex: route.detents === undefined ? undefined : 'last' } : { ...card, title: route.title }}
          />
        ))}
      </Stack.Navigator>
    </NavigationContainer>
  )
}

function Boot() {
  const palette = usePalette()
  const [state, setState] = useState<BootResult | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    bootstrap().then((result) => {
      if (alive) setState(result)
    })
    return () => {
      alive = false
    }
  }, [attempt])
  if (state === undefined) {
    return (
      <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.canvas }}>
        <Txt variant="title2">Daybook</Txt>
      </View>
    )
  }
  if (state.error !== undefined) {
    return (
      <View layout={{ flex: 1, justifyContent: 'center', padding: space.xxl }} style={{ background: palette.canvas }}>
        <EmptyState icon="triangle-alert" title="Daybook could not open its database" message={state.error} />
        <Button title="Try again" onPress={() => setAttempt((value) => value + 1)} />
      </View>
    )
  }
  return <Locked />
}

/** While locked, the navigator is unmounted: native sheets would otherwise stay visible on top. */
function Locked() {
  const locked = useAppLocked()
  return locked ? <LockScreen /> : <Root />
}

export function App() {
  return (
    <ThemeProvider>
      <Boot />
    </ThemeProvider>
  )
}
